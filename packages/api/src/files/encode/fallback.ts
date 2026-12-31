import { logger } from '@librechat/data-schemas';
import {
  FileSources,
  mergeFileConfig,
  hasPlainTextContent,
  getEndpointFileConfig,
  isNativelyReadableText,
  resolveSupportsFileParts,
} from 'librechat-data-provider';
import type { TurnDeliveryFile } from 'librechat-data-provider';
import type { Providers } from '@librechat/agents';
import type { DocumentResult, StrategyFunctions, OpenAITextDocumentBlock } from '~/types';
import type { MissingAttachmentHandler, SentAttachmentHandler } from './utils';
import type { TextCaller } from '~/files/context';
import type { DocumentInputFile } from './input';
import type { TurnCaller } from '~/agents/scope';
import {
  presliceForTokens,
  isPagedReadEnabled,
  logPagedRead,
  wholeCharacters,
  formatTruncationRange,
  formatTruncationNotice,
  resolveFileTextBudget,
} from '~/files/budget';
import { getFileStream, skipMissingAttachment, getConfiguredFileSizeLimit } from './utils';
import { extractInspectableFileText, getFileExtractionLogDetails } from '~/files/extract';
import { parseDocumentBuffer, canParseDocumentMimeType } from '~/files/documents/crud';
import { assertModelBoundContent } from '~/middleware/modelBoundContent';
import { UninspectableFileError } from '~/protection/files';
import { configuredRequestBudget } from '~/utils/timeouts';
import { processTextWithTokenLimit } from '~/utils/text';
import { resolveFileTokenLimit } from '~/files/context';
import { tarsPdfReaderOf } from '~/tars/files/parse';
import { DocumentValidationError } from './input';
import { pageableFileIdsOf } from '~/files/paged';
import { runGuardedEncode } from './memoryGuard';
import { countTokens } from '~/utils/tokenizer';

interface DocumentParams {
  provider: Providers;
  endpoint?: string;
  /** The agent's context window, which sizes the documents' shared budget under `longFiles`. */
  contextTokens?: number | null;
}

/** What the native document path takes per call and this one honors alike. */
interface FallbackParams extends DocumentParams {
  onMissingFile?: MissingAttachmentHandler;
  onSentFile?: SentAttachmentHandler;
  inlineContent?: ReadonlyMap<DocumentInputFile, string>;
  requireAll?: boolean;
  signal?: AbortSignal;
}

/** A document that may carry the text extracted from it at upload. */
type FallbackDocument = DocumentInputFile & Pick<TurnDeliveryFile, 'text' | 'textFormat'>;

/** Whether the endpoint refuses OpenAI `file` / `input_file` parts (`supportsFileParts: false`,
 *  e.g. vLLM), so its documents have to be sent as extracted text. */
export function usesDocumentTextFallback(
  req: TurnCaller | null | undefined,
  { provider, endpoint }: DocumentParams,
): boolean {
  if (!req?.config?.fileConfig) {
    return false;
  }
  const fileConfig = mergeFileConfig(req.config.fileConfig);
  const endpointConfig = getEndpointFileConfig({ fileConfig, endpoint: endpoint ?? provider });
  return (
    resolveSupportsFileParts({
      endpoint: endpoint ?? provider,
      endpointProvider: provider,
      endpointConfig,
      fileConfig,
    }) === false
  );
}

/** A file as the text fallback judges it. */
export type TextFallbackFile = Pick<TurnDeliveryFile, 'type' | 'text' | 'textFormat'> & {
  source?: string | null;
};

const MEDIA_TYPE = /^(image|video|audio)\//;

/** Whether the text fallback has a way to turn `file` into text. */
function isTextFallbackReadable(file: TextFallbackFile): boolean {
  const type = file.type ?? '';
  return (
    hasPlainTextContent(file) || isNativelyReadableText(type) || canParseDocumentMimeType(type)
  );
}

/**
 * Whether `processAttachments` could hand `file` to the text fallback as a document: it is not
 * delivered as text, it is not media, and the fallback can read it. Errs toward yes, since the
 * answer only decides whether a turn's attachment budget is shared with documents.
 */
export function isTextFallbackCandidate(
  file: TextFallbackFile,
  deliveryPath: string | null | undefined,
): boolean {
  if (deliveryPath === 'text' || deliveryPath === 'none') {
    return false;
  }
  if ((file.source ?? FileSources.local) === FileSources.text || MEDIA_TYPE.test(file.type ?? '')) {
    return false;
  }
  return isTextFallbackReadable(file);
}

function fileLabelOf(req: TextCaller, file: FallbackDocument, error?: unknown) {
  return getFileExtractionLogDetails({
    filters: req.config?.filters,
    filename: file.filename ?? 'document',
    fileId: file.file_id ?? '',
    error,
  });
}

/** Text from a stored document's bytes, or undefined when it has none; content-protection
 *  failures propagate, since an uninspectable file must not reach the model either way. */
async function extractStoredText(
  req: TextCaller,
  file: FallbackDocument,
  buffer: Buffer,
): Promise<string | undefined> {
  const mimetype = file.type ?? '';
  try {
    const extracted = await extractInspectableFileText({
      filters: req.config?.filters,
      extract: async () =>
        isNativelyReadableText(mimetype)
          ? { text: buffer.toString('utf8') }
          : parseDocumentBuffer({
              buffer,
              mimetype,
              originalname: file.filename ?? 'document',
              readPdf: tarsPdfReaderOf(req),
            }),
    });
    return extracted?.text ?? undefined;
  } catch (error) {
    if (error instanceof UninspectableFileError) {
      throw error;
    }
    const { fileLabel, errorMetadata } = fileLabelOf(req, file, error);
    logger.warn(
      `[encodeAndFormatDocuments] Text fallback could not read ${fileLabel}`,
      errorMetadata,
    );
    return undefined;
  }
}

/** Each document's equal share of the message's budget, so the documents together fit the
 *  model when `fileConfig.longFiles` is on; undefined keeps the per-file `fileTokenLimit`. */
function shareOfBudget(
  req: TextCaller,
  contextTokens: number | null | undefined,
  fileCount: number,
): number | undefined {
  const fileConfig = mergeFileConfig(req.config?.fileConfig);
  const budget = resolveFileTextBudget({
    fileConfig,
    tokenLimit: resolveFileTokenLimit(req.body?.fileTokenLimit, fileConfig.fileTokenLimit),
    contextTokens,
  });
  if (!budget || fileCount <= 0) {
    return undefined;
  }
  return Math.max(1, Math.min(budget.perFileTokens, Math.floor(budget.totalTokens / fileCount)));
}

/** The start of `text` that could fit before tokenizing: the document's budget share under
 *  `fileConfig.longFiles` (as `fitTextsToBudget` cuts), else the turn's character cap, which no
 *  admitted turn exceeds without `longFiles`. */
function presliceDocumentText(
  text: string,
  budgetTokens: number | undefined,
  charLimit: number | undefined,
): string {
  if (budgetTokens != null) {
    return presliceForTokens(text, budgetTokens);
  }
  return charLimit != null && charLimit > 0 ? text.slice(0, charLimit) : text;
}

/** Applies content protection, then the token limit: the document's share of the budget under
 *  `fileConfig.longFiles`, else the per-file `fileTokenLimit` the text path applies
 *  (`extractFileContext`). The text is cut first (`presliceDocumentText`), so a multi-MB extract
 *  is not tokenized only to be sliced. */
async function toTextBlock(
  req: TextCaller,
  file: FallbackDocument,
  text: string,
  budgetTokens?: number,
): Promise<OpenAITextDocumentBlock | null> {
  const { fileLabel } = fileLabelOf(req, file);
  if (!text.trim()) {
    logger.warn(`[encodeAndFormatDocuments] Text fallback found no text in ${fileLabel}`);
    return null;
  }
  const filters = req.config?.filters;
  if (filters != null) {
    assertModelBoundContent({ filters, files: [{ ...file, text }] });
  }

  const fileConfig = mergeFileConfig(req.config?.fileConfig);
  let limited = presliceDocumentText(text, budgetTokens, fileConfig.fileContextCharLimit);
  const configuredTokenLimit = resolveFileTokenLimit(
    req.body?.fileTokenLimit,
    fileConfig.fileTokenLimit,
  );
  const tokenLimit = budgetTokens ?? configuredTokenLimit;
  if (tokenLimit != null && tokenLimit > 0) {
    const tokenLimited = await processTextWithTokenLimit({
      text: limited,
      tokenLimit,
      tokenCountFn: countTokens,
    });
    limited = tokenLimited.text;
  }
  const keptChars = wholeCharacters(text, limited.length);
  limited = limited.slice(0, keptChars);
  const truncated = keptChars < text.length;
  const pagedFileId =
    text === file.text && pageableFileIdsOf(req, fileConfig)?.has(file.file_id)
      ? file.file_id
      : undefined;
  if (budgetTokens != null && truncated) {
    limited += formatTruncationNotice(
      file.filename ?? 'document',
      keptChars,
      text.length,
      pagedFileId,
    );
  }

  logger.info(
    `[encodeAndFormatDocuments] Sent ${fileLabel} as text (${keptChars}/${text.length} chars): endpoint does not accept file parts`,
  );
  if (truncated) {
    logger.info(
      `[encodeAndFormatDocuments] Truncated ${fileLabel}: ${formatTruncationRange(keptChars, text.length)}; token limit ${tokenLimit ?? 'none'}`,
    );
    if (budgetTokens != null && isPagedReadEnabled(fileConfig)) {
      logPagedRead({
        fileId: file.file_id,
        keptChars,
        totalChars: text.length,
        readable: pagedFileId != null,
      });
    }
  }
  return { type: 'text', text: `File: "${file.filename ?? 'document'}"\n\n${limited}` };
}

/**
 * Encodes documents as `text` parts for an endpoint with `supportsFileParts: false`, never as a
 * `file` part it would reject. Text extracted at upload is reused; other files are streamed from
 * storage and parsed in memory. A document with no extractable text is left out.
 */
export async function encodeDocumentsWithTextFallback(
  req: TextCaller,
  files: FallbackDocument[],
  params: FallbackParams,
  getStrategyFunctions: (source: string) => StrategyFunctions,
): Promise<DocumentResult> {
  const { provider, endpoint, contextTokens, inlineContent, requireAll, signal } = params;
  const result: DocumentResult = { documents: [], files: [] };
  /* Checked before any download: a type with no extractor cannot become text. */
  const readable = files.filter((file) => {
    if (isTextFallbackReadable(file)) {
      return true;
    }
    logger.warn(
      `[encodeAndFormatDocuments] Text fallback skipped ${fileLabelOf(req, file).fileLabel} (${file.type ?? ''}): no text extractor`,
    );
    return false;
  });
  if (requireAll && readable.length !== files.length) {
    throw new DocumentValidationError('One of the documents has no text that can be read.');
  }
  if (!readable.length) {
    return result;
  }

  const encodingMethods: Record<string, StrategyFunctions> = {};
  const sizeLimit = getConfiguredFileSizeLimit(req, { provider, endpoint });
  const budgetTokens = shareOfBudget(req, contextTokens, readable.length);
  const loaded = await Promise.allSettled(
    readable.map(async (file) => {
      if (hasPlainTextContent(file)) {
        return undefined;
      }
      const inline = inlineContent?.get(file);
      if (inline !== undefined) {
        return inline;
      }
      const stored = await runGuardedEncode(file.bytes ?? 0, () =>
        getFileStream(
          req,
          file,
          encodingMethods,
          getStrategyFunctions,
          configuredRequestBudget(req.config, 'fileFetchMs', signal),
        ),
      );
      return stored?.content;
    }),
  );

  for (const [index, settled] of loaded.entries()) {
    const file = readable[index];
    if (settled.status === 'rejected') {
      if (skipMissingAttachment(settled.reason, file, params.onMissingFile)) {
        continue;
      }
      if (requireAll) {
        throw settled.reason;
      }
      const { fileLabel, errorMetadata } = fileLabelOf(req, file, settled.reason);
      logger.error(`[encodeAndFormatDocuments] Could not load ${fileLabel}`, errorMetadata);
      continue;
    }

    let text = hasPlainTextContent(file) ? file.text : undefined;
    const content = settled.value;
    if (text == null && content) {
      const buffer = Buffer.from(content, 'base64');
      /* Only the configured limit applies: the provider's own file-part limits (`validatePdf`)
       * govern bytes it receives, and this endpoint receives text, bounded by the parser's cap. */
      if (sizeLimit && buffer.length > sizeLimit) {
        throw new DocumentValidationError(
          `File size (~${(buffer.length / 1024 / 1024).toFixed(1)}MB) exceeds the configured limit for ${provider}`,
        );
      }
      text = await extractStoredText(req, file, buffer);
    }

    const block = text == null ? null : await toTextBlock(req, file, text, budgetTokens);
    if (!block && requireAll) {
      throw new DocumentValidationError('One of the documents has no text that can be read.');
    }
    if (block) {
      result.documents.push(block);
      params.onSentFile?.(file);
      result.files.push({
        file_id: file.file_id,
        temp_file_id: file.temp_file_id,
        filepath: file.filepath,
        source: file.source,
        filename: file.filename,
        type: file.type,
      });
    }
  }

  return result;
}
