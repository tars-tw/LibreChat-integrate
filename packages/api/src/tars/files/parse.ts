import { createHash } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { tarsConfigSchema } from 'librechat-data-provider';
import type { TTarsDocumentParsingConfig } from 'librechat-data-provider';
import type { RequestBody, ServerRequest } from '~/types';
import type { PdfReader } from '~/files/documents/crud';
import type { TurnCaller } from '~/agents/scope';
import type { TarsTraceUsage } from '../trace';
import { langflowServiceFetch, resolveLangflowModelName } from '../langflow/client';
import { parseDocument } from '~/files/documents/crud';
import { reportTarsUsage } from '../usageReport';
import { isTarsConfigured } from '../client';

const PARSE_PATH = '/api/langflow-service/documents/parse';
const DEFAULTS: TTarsDocumentParsingConfig = tarsConfigSchema.parse({}).documentParsing;

/** The body of pwc_tars `POST /api/langflow-service/documents/parse`. */
export interface TarsDocumentParseBody {
  file_base64: string;
  filename: string;
  model_name?: string;
  max_vision_pages?: number;
}

/** What pwc_tars answers: the text, each page's route and the tokens the reading spent. */
export interface TarsDocumentParseData {
  text?: string;
  pages?: Array<{ page?: number; route?: string; chars?: number }>;
  model_name?: string;
  tokens?: { prompt?: number; completion?: number };
}

/** A document's reading, kept for reuse until `expiresAt`. */
interface CachedReading {
  text: string;
  expiresAt: number;
}

/** Bounds the reuse cache; the oldest reading goes first. */
const CACHE_MAX_ENTRIES = 200;
const cache = new Map<string, CachedReading>();

function readCache(key: string): string | undefined {
  const entry = cache.get(key);
  if (!entry) {
    return undefined;
  }
  if (entry.expiresAt > Date.now()) {
    return entry.text;
  }
  cache.delete(key);
  return undefined;
}

function writeCache(key: string, text: string, ttlMs: number): void {
  if (ttlMs <= 0) {
    return;
  }
  cache.delete(key);
  cache.set(key, { text, expiresAt: Date.now() + ttlMs });
  if (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
}

/** Empties the reuse cache. */
export function clearTarsDocumentParseCache(): void {
  cache.clear();
}

export interface TarsPdfReaderDeps {
  config: TTarsDocumentParsingConfig;
  /** The pwc_tars model that reads figures and scans; undefined leaves it to pwc_tars. */
  resolveModel: () => Promise<string | undefined>;
  /** Sends one document to pwc_tars; throws as `tarsFetch` does. */
  parse: (body: TarsDocumentParseBody) => Promise<TarsDocumentParseData | undefined>;
  /** Called with the tokens a reading spent, which pwc_tars leaves to its caller to record. */
  onUsage?: (model: string | undefined, usage: TarsTraceUsage) => void;
}

/**
 * A {@link PdfReader} that has pwc_tars read the PDF the way its knowledge bases do. Anything
 * short of text — pwc_tars down, slow, refusing or finding none — answers undefined, so the
 * caller reads the text layer itself; nothing here throws into document parsing.
 */
export function createTarsPdfReader(deps: TarsPdfReaderDeps): PdfReader {
  const { config } = deps;
  return async (buffer, filename) => {
    try {
      const model = await deps.resolveModel();
      const key = createHash('sha256')
        .update(buffer)
        .update(`\0${model ?? ''}\0${config.maxVisionPages}`)
        .digest('hex');
      const cached = readCache(key);
      if (cached !== undefined) {
        return cached;
      }
      const started = Date.now();
      const data = await deps.parse({
        file_base64: buffer.toString('base64'),
        filename,
        ...(model ? { model_name: model } : {}),
        ...(config.maxVisionPages > 0 ? { max_vision_pages: config.maxVisionPages } : {}),
      });
      const prompt = data?.tokens?.prompt ?? 0;
      const completion = data?.tokens?.completion ?? 0;
      if (prompt > 0 || completion > 0) {
        deps.onUsage?.(data?.model_name ?? model, {
          input_tokens: prompt,
          output_tokens: completion,
        });
      }
      const routes = (data?.pages ?? []).reduce<Record<string, number>>((counts, page) => {
        const route = page.route ?? 'unknown';
        counts[route] = (counts[route] ?? 0) + 1;
        return counts;
      }, {});
      logger.info(
        `[tars-document-parse] pages=${data?.pages?.length ?? 0} routes=${JSON.stringify(routes)} model=${data?.model_name ?? model ?? 'default'} input_tokens=${prompt} output_tokens=${completion} ms=${Date.now() - started}`,
      );
      const text = data?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return undefined;
      }
      writeCache(key, text, config.cacheTtlMs);
      return text;
    } catch (error) {
      logger.warn(
        '[tars-document-parse] pwc_tars could not read the PDF; reading its text layer here',
        error,
      );
      return undefined;
    }
  };
}

/**
 * The PDF reader `tars.documentParsing` configures for this request, or undefined when it is
 * off or pwc_tars is not configured. The reading acts as the request's user, runs its model
 * calls through the gateway, and is reported to pwc_tars as that user's `attachment` usage.
 */
export function tarsPdfReaderOf(
  req: (TurnCaller & { body?: Pick<RequestBody, 'model' | 'fileTokenLimit'> }) | undefined,
): PdfReader | undefined {
  const configured = req?.config?.config?.tars?.documentParsing;
  if (!req || !configured?.enabled || !isTarsConfigured()) {
    return undefined;
  }
  const config: TTarsDocumentParsingConfig = { ...DEFAULTS, ...configured };
  const tarsId = req.user?.tarsId;
  const chatModel = typeof req.body?.model === 'string' ? req.body.model : undefined;
  return createTarsPdfReader({
    config,
    resolveModel: async () =>
      config.model ?? (await resolveLangflowModelName(chatModel, 'tars-document-parse')),
    parse: (body) =>
      langflowServiceFetch<TarsDocumentParseData>(PARSE_PATH, {
        body: { ...body },
        timeoutMs: config.timeoutMs,
        librechatUserId: req.user?.id,
        tarsUserId: tarsId,
      }),
    /* No message or pwc_tars conversation names an upload yet, so the usage is the user's alone. */
    onUsage: (model, usage) =>
      void reportTarsUsage(tarsId, { refType: 'attachment', model, usage: [usage] }),
  });
}

/** The document parser strategy's upload handler: {@link parseDocument}, PDFs read by pwc_tars
 *  when `tars.documentParsing` is on. */
export function parseDocumentWithTars(params: {
  file: Express.Multer.File;
  req?: ServerRequest;
}): ReturnType<typeof parseDocument> {
  return parseDocument({ ...params, readPdf: tarsPdfReaderOf(params.req) });
}
