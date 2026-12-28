import { isUtf8 } from 'node:buffer';
import { stat, readFile } from 'node:fs/promises';
import { getExtensionRule, getCustomFileExtension } from 'librechat-data-provider';
import type { TFileExtensionRules } from 'librechat-data-provider';
import { MAX_STORED_EXTRACTED_TEXT_BYTES } from './extract';

/** UTF-16 is the widest encoding read here: past twice the stored limit nothing could be kept. */
const MAX_SNIFF_BYTES = MAX_STORED_EXTRACTED_TEXT_BYTES * 2;

const MAX_CONTROL_RATIO = 0.01;
const CONSECUTIVE_HAN = /\p{Script=Han}{2}/u;
const REPLACEMENT_CHARACTER = '\uFFFD';

/** Thrown where a file can be kept only as its text and there is none; `message` reaches the user. */
export class UnreadableFileTextError extends Error {
  readonly code = 'UNREADABLE_FILE_TEXT';

  constructor(filename: string, reason: string) {
    super(
      `Unable to extract text from "${filename}". ${reason}; attach it to a message so that code execution can read it.`,
    );
    this.name = 'UnreadableFileTextError';
  }
}

function decodeStrict(buffer: Buffer, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

function decodeUtf16(buffer: Buffer): string | null {
  if (buffer.length < 2) {
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return decodeStrict(buffer, 'utf-16le');
  }
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    return decodeStrict(buffer, 'utf-16be');
  }
  return null;
}

/**
 * Western and Big5 text overlap byte for byte: `25°C` in Windows-1252 is also a valid Big5
 * character. Chinese writing runs characters together and a stray symbol does not, so Big5 is
 * believed only with two in a row.
 */
function decodeLegacy(buffer: Buffer): string | null {
  const big5 = decodeStrict(buffer, 'big5');
  if (big5 != null && CONSECUTIVE_HAN.test(big5)) {
    return big5;
  }
  return decodeStrict(buffer, 'windows-1252');
}

/** Whether decoded characters read as writing rather than as bytes that happened to decode. */
function readsAsText(text: string): boolean {
  let controls = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isWhitespace = code >= 0x09 && code <= 0x0d;
    if ((code < 0x20 && !isWhitespace) || (code >= 0x7f && code <= 0x9f)) {
      controls++;
    }
  }
  return controls <= text.length * MAX_CONTROL_RATIO && !text.includes(REPLACEMENT_CHARACTER);
}

/** The text a file of unknown format holds, or `null` when it is not text (or is blank). */
export function sniffText(buffer: Buffer): string | null {
  const wide = decodeUtf16(buffer);
  if (wide == null && buffer.includes(0)) {
    return null;
  }
  const text = wide ?? (isUtf8(buffer) ? decodeStrict(buffer, 'utf-8') : decodeLegacy(buffer));
  if (text == null || text.trim().length === 0 || !readsAsText(text)) {
    return null;
  }
  return text;
}

type StoredUpload = Pick<Express.Multer.File, 'path' | 'size'>;

async function isTooLargeToSniff(file: StoredUpload): Promise<boolean> {
  return (file.size ?? (await stat(file.path)).size) > MAX_SNIFF_BYTES;
}

/** {@link sniffText} for an upload on disk; `null` as well for one too large to keep as text. */
export async function readSniffedText(file: StoredUpload): Promise<{ text: string | null }> {
  if (await isTooLargeToSniff(file)) {
    return { text: null };
  }
  return { text: sniffText(await readFile(file.path)) };
}

/** For a destination that holds nothing but text, where a file that is not read is an error:
 *  the format's rule has reading off, or the file is too large or is not text. */
export async function requireSniffedText(
  file: StoredUpload & Pick<Express.Multer.File, 'originalname' | 'mimetype'>,
  rules: TFileExtensionRules | undefined,
): Promise<{ text: string }> {
  const extension = getCustomFileExtension(file.mimetype);
  if (getExtensionRule(rules, extension)?.parse !== true) {
    throw new UnreadableFileTextError(
      file.originalname,
      `Reading .${extension} files as text is turned off`,
    );
  }
  if (await isTooLargeToSniff(file)) {
    throw new UnreadableFileTextError(file.originalname, 'It is too large to keep as text');
  }
  const { text } = await readSniffedText(file);
  if (text == null) {
    throw new UnreadableFileTextError(file.originalname, 'It is not a text file');
  }
  return { text };
}
