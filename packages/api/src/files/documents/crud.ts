import * as fs from 'fs';
import yauzl from 'yauzl';
import { logger } from '@librechat/data-schemas';
import {
  megabyte,
  FileSources,
  excelMimeTypes,
  presentationMimeTypes,
} from 'librechat-data-provider';
import type { SpreadsheetParsing } from 'librechat-data-provider';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { MistralOCRUploadResult } from '~/types';
import type { TurnCaller } from '~/agents/scope';
import { spreadsheetToText } from './spreadsheet';
import { assertSafeZipSize } from './zipSafety';
import { wordBinaryToText } from './doc';
import { pptxToText } from './html';

/** The fields of an upload that parsing needs. */
export type DocumentFile = Pick<Express.Multer.File, 'path' | 'mimetype' | 'originalname'> &
  Partial<Pick<Express.Multer.File, 'size'>>;

const DOCUMENT_PARSER_MAX_FILE_SIZE = 15 * megabyte;
const ODF_MAX_DECOMPRESSED_SIZE = 50 * megabyte;
const ODP_MIME_TYPE = 'application/vnd.oasis.opendocument.presentation';

/**
 * Parses an uploaded document and extracts its text content and metadata.
 * Handled types must stay in sync with `documentParserMimeTypes` from data-provider.
 *
 * @throws {Error} if `file.mimetype` is not handled, file exceeds size limit, or no text is found.
 */
export async function parseDocument({
  file,
  req,
}: {
  file: DocumentFile;
  req?: Pick<TurnCaller, 'config'>;
}): Promise<MistralOCRUploadResult> {
  const parseFn = getParserForMimeType(file.mimetype, req?.config?.spreadsheetParsing);
  if (!parseFn) {
    throw new Error(`Unsupported file type in document parser: ${file.mimetype}`);
  }

  /* A deck's size is its media, which its parser never reads; its own caps bound the slide XML. */
  const fileSize = file.size ?? (file.path != null ? (await fs.promises.stat(file.path)).size : 0);
  if (!presentationMimeTypes.test(file.mimetype) && fileSize > DOCUMENT_PARSER_MAX_FILE_SIZE) {
    const limitMB = DOCUMENT_PARSER_MAX_FILE_SIZE / megabyte;
    const sizeMB = Math.ceil(fileSize / megabyte);
    throw new Error(
      `File "${file.originalname}" exceeds the ${limitMB}MB document parser limit (${sizeMB}MB).`,
    );
  }

  const text = await parseFn(file);

  if (!text?.trim()) {
    throw new Error('No text found in document');
  }

  return {
    filename: file.originalname,
    bytes: Buffer.byteLength(text, 'utf8'),
    filepath: FileSources.document_parser,
    text,
    images: [],
  };
}

/** {@link parseDocument} for bytes already in memory, such as a stored file streamed back for a
 *  turn: the same parsers and limits apply, and nothing is written to disk. */
export function parseDocumentBuffer({
  buffer,
  mimetype,
  originalname,
}: {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
}): Promise<MistralOCRUploadResult> {
  const file = { buffer, mimetype, originalname, size: buffer.length } as Express.Multer.File;
  return parseDocument({ file });
}

/** Whether {@link parseDocument} has a parser for this MIME type. */
export function canParseDocumentMimeType(mimetype: string): boolean {
  return getParserForMimeType(mimetype) !== undefined;
}

/** The upload's bytes: in memory when given to {@link parseDocumentBuffer}, else read from disk. */
function readUpload(file: Express.Multer.File): Promise<Buffer> {
  return file.buffer ? Promise.resolve(file.buffer) : fs.promises.readFile(file.path);
}

/** Maps a MIME type to its document parser function, or `undefined` if unsupported. */
function getParserForMimeType(
  mimetype: string,
  configured?: Partial<SpreadsheetParsing>,
): FileParseFn | undefined {
  const normalized = mimetype.split(';', 1)[0].trim().toLowerCase();
  if (normalized === 'application/pdf') {
    return pdfToText;
  }
  if (normalized === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return wordDocToText;
  }
  if (
    excelMimeTypes.test(normalized) ||
    normalized === 'application/vnd.oasis.opendocument.spreadsheet'
  ) {
    return (file) => (file.buffer ? excelSheetToText(file) : spreadsheetToText(file, configured));
  }
  if (normalized === 'application/vnd.oasis.opendocument.text') {
    return odtToText;
  }
  if (mimetype === 'application/msword') {
    return async (file) => wordBinaryToText(await readUpload(file));
  }
  if (mimetype === ODP_MIME_TYPE) {
    return odpToText;
  }
  if (presentationMimeTypes.test(mimetype)) {
    return (file) => pptxToText(file.buffer ?? file.path);
  }
  return undefined;
}

/** Parses PDF, returns the text of each page. */
export async function readPdfPages(filePath: string): Promise<string[]> {
  // Imported inline so that Jest can test other routes without failing due to loading ESM
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const data = new Uint8Array(await readUpload(file));
  const loadingTask = getDocument({ data });
  try {
    const pdf = await loadingTask.promise;

    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .filter((item): item is TextItem => !('type' in item))
        .map((item) => item.str)
        .join(' ');
      fullText += pageText + '\n';
    }

    return fullText;
  } finally {
    /* Frees the document and its in-process worker, loaded or not, which a turn's text
     * fallback would otherwise leave behind on every request; teardown never masks the result. */
    await loadingTask.destroy().catch((error: unknown) => {
      logger.debug('[parseDocument] PDF teardown failed', error);
    });
  }
}

/** Parses Word document, returns text inside, with each table as CSV rows. */
async function wordDocToText(file: Express.Multer.File): Promise<string> {
  const buffer = await readUpload(file);
  /* Reject zip-bomb DOCX before mammoth's internal extractor runs.
   * mammoth has no decompressed-size cap of its own; without this, a
   * sub-1MB compressed bomb (~200x ratio) would block the event loop
   * and spike RSS to ~1GB. See SEC review on PR #12934. */
  await assertSafeZipSize(buffer, { name: file.originalname ?? 'docx' });
  return docxToText(buffer);
}

/** Parses a spreadsheet already in memory; uploads on disk go through {@link spreadsheetToText}. */
async function excelSheetToText(file: Express.Multer.File): Promise<string> {
  // xlsx CDN build (0.20.x) does not bind fs internally when dynamically imported;
  // readFile() fails with "Cannot access file". read() takes a pre-loaded Buffer instead.
  const { read, utils } = await import('xlsx');
  const data = await readUpload(file);
  /* Reject zip-bomb XLSX/ODS before SheetJS's internal extractor runs.
   * `.xls` (BIFF/CFB) is not a ZIP — magic-byte check skips the
   * validator for it (yauzl would reject it as malformed anyway). */
  if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b) {
    await assertSafeZipSize(data, { name: file.originalname ?? 'spreadsheet' });
  }
  const workbook = read(data, { type: 'buffer' });

  let text = '';
  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const worksheetAsCsvString = utils.sheet_to_csv(worksheet);
    text += `${sheetName}:\n${worksheetAsCsvString}\n`;
  }

  return text;
}

/**
 * Parses OpenDocument Text (.odt) by extracting the body text from content.xml.
 * Uses regex-based XML extraction scoped to <office:body>: paragraph/heading
 * boundaries become newlines, tab and spacing elements are preserved, and the
 * five standard XML entities are decoded. Complex elements such as frames,
 * text boxes, and annotations are stripped without replacement.
 */
async function odtToText(file: Express.Multer.File): Promise<string> {
  const xml = await extractOdfContentXml(file.buffer ?? file.path);
  const bodyMatch = xml.match(/<office:body[^>]*>([\s\S]*?)<\/office:body>/);
  if (!bodyMatch) {
    return '';
  }
  return odfMarkupToText(bodyMatch[1]);
}

/** Parses PowerPoint presentation, returns the text on each slide. */
async function slidesToText(file: DocumentFile): Promise<string> {
  const buffer = await fs.promises.readFile(file.path);
  await assertSafeZipSize(buffer, { name: file.originalname ?? 'pptx' });
  return pptxToText(buffer);
}

/**
 * Parses OpenDocument Presentation (.odp), one block per `<draw:page>` in deck order, matching
 * the `.pptx` output: speaker notes and shape alt text are left out, as are slides without text.
 */
async function odpToText(file: Express.Multer.File): Promise<string> {
  const xml = await extractOdfContentXml(file.buffer ?? file.path);
  const pages = xml.matchAll(/<draw:page(?:\s[^>]*[^/])?>([\s\S]*?)<\/draw:page>/g);
  const slides: string[] = [];
  let number = 0;
  for (const [, page] of pages) {
    number += 1;
    const text = odfMarkupToText(
      page
        .replace(/<presentation:notes\b[\s\S]*?<\/presentation:notes>/g, '')
        .replace(/<svg:(title|desc)\b[^>]*>[\s\S]*?<\/svg:\1>/g, ''),
    );
    if (text) {
      slides.push(`Slide ${number}:\n${text}`);
    }
  }
  return slides.join('\n\n');
}

function odfMarkupToText(markup: string): string {
  return markup
    .replace(/<\/text:p>/g, '\n')
    .replace(/<\/text:h>/g, '\n')
    .replace(/<text:line-break\/>/g, '\n')
    .replace(/<text:tab\/>/g, '\t')
    .replace(/<text:s[^>]*\/>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Opens a ZIP from its path on disk, or from memory for {@link parseDocumentBuffer}. */
function openZip(
  source: string | Buffer,
  callback: (err: Error | null, zipfile?: yauzl.ZipFile) => void,
): void {
  if (typeof source === 'string') {
    yauzl.open(source, { lazyEntries: true }, callback);
    return;
  }
  yauzl.fromBuffer(source, { lazyEntries: true }, callback);
}

/**
 * Streams content.xml out of an OpenDocument ZIP archive using yauzl, counting real
 * decompressed bytes and aborting mid-inflate if the cap is exceeded.
 * Unlike JSZip metadata checks, this cannot be bypassed by falsifying
 * the ZIP central directory's uncompressedSize fields.
 *
 * The zipfile is closed on all exit paths (success, size cap, missing entry,
 * error) to prevent file descriptor leaks.
 */
function extractOdfContentXml(source: string | Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    openZip(source, (err, zipfile) => {
      if (err) {
        return reject(err);
      }
      if (!zipfile) {
        return reject(new Error('Failed to open OpenDocument file'));
      }

      let settled = false;
      const finish = (error: Error | null, result?: string) => {
        if (settled) {
          return;
        }
        settled = true;
        zipfile.close();
        if (error) {
          reject(error);
        } else {
          resolve(result as string);
        }
      };

      let found = false;
      zipfile.readEntry();

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== 'content.xml') {
          zipfile.readEntry();
          return;
        }
        found = true;
        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr) {
            return finish(streamErr);
          }
          if (!readStream) {
            return finish(new Error('Failed to open content.xml stream'));
          }

          let totalBytes = 0;
          const chunks: Buffer[] = [];

          readStream.on('data', (chunk: Buffer) => {
            totalBytes += chunk.byteLength;
            if (totalBytes > ODF_MAX_DECOMPRESSED_SIZE) {
              readStream.destroy(
                new Error(
                  `OpenDocument content.xml exceeds the ${ODF_MAX_DECOMPRESSED_SIZE / megabyte}MB decompressed limit`,
                ),
              );
              return;
            }
            chunks.push(chunk);
          });

          readStream.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')));
          readStream.on('error', (readErr: Error) => finish(readErr));
        });
      });

      zipfile.on('end', () => {
        if (!found) {
          finish(new Error('OpenDocument file is missing content.xml'));
        }
      });

      zipfile.on('error', (zipErr: Error) => finish(zipErr));
    });
  });
}
