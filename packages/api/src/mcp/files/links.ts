import path from 'node:path';
import { logger } from '@librechat/data-schemas';
import { Agent, fetch as undiciFetch } from 'undici';
import type { TTarsMcpFilesConfig } from 'librechat-data-provider';
import type { BodyResponse, MCPFileDownloadError } from './read';
import { isActionDomainAllowed, isOAuthUrlAllowed } from '~/auth/domain';
import { combineSignals, readResponseWithLimit } from './read';
import { createSSRFSafeUndiciConnect } from '~/auth/agent';
import { baseMimeType, mcpFileName } from './artifact';

export type MCPLinkSettings = TTarsMcpFilesConfig['links'];

const LOG_TAG = '[mcp/files/links]';
/** Redirect hops followed for one link; each hop is held to the allowlist again. */
const MAX_REDIRECTS = 3;
const FALLBACK_MIME_TYPE = 'application/octet-stream';
/** What a server answers when the link is a page or an API reply rather than a file. */
const PAGE_TYPES = new Set(['text/html', 'application/xhtml+xml', 'application/json']);

/** An http(s) URL as it appears in prose, markdown or JSON; trailing punctuation is trimmed after. */
const URL_PATTERN = /https?:\/\/[^\s"'<>`\\{}|^[\]]+/gi;
const TRAILING = /[.,;:!?)]+$/;

const FILENAME_STAR = /filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)/;
const FILENAME = /filename\s*=\s*"?([^";]+)"?/i;

export interface MCPLinkedFile {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export type MCPLinkFetchResult =
  | { ok: true; file: MCPLinkedFile }
  | { ok: false; error: MCPFileDownloadError };

/** Fetches one link from a tool's output as a file, within the caps the caller passes. */
export type MCPLinkFetcher = (
  url: string,
  options: { maxBytes: number; timeoutMs: number; call?: string; signal?: AbortSignal },
) => Promise<MCPLinkFetchResult>;

/** The response a fetcher reads; status and redirects are read off it besides the body. */
interface LinkResponse extends BodyResponse {
  status: number;
}

export type MCPLinkFetch = (
  url: string,
  init: {
    redirect: 'manual';
    signal: AbortSignal;
    dispatcher: Agent;
    headers: Record<string, string>;
  },
) => Promise<LinkResponse>;

const isEnabled = (settings: MCPLinkSettings | undefined): settings is MCPLinkSettings =>
  settings != null && settings.enabled !== false;

const isHttpUrl = (url: string): boolean => {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

/** Whether a link's host may be fetched: any http(s) host, unless `allowedDomains` narrows it. */
function matchesHost(url: string, allowedDomains: readonly string[]): boolean {
  return allowedDomains.length === 0 ? isHttpUrl(url) : isOAuthUrlAllowed(url, [...allowedDomains]);
}

/**
 * The links in a tool's output that may be fetched, in order, each once, at most `maxLinks`.
 * Only the host is matched here; the fetch checks the address it resolves to.
 */
export function findMCPFileLinks(
  texts: readonly string[],
  settings: MCPLinkSettings | undefined,
): string[] {
  if (!isEnabled(settings)) {
    return [];
  }
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(URL_PATTERN)) {
      const url = match[0].replace(TRAILING, '');
      if (found.has(url) || !matchesHost(url, settings.allowedDomains)) {
        continue;
      }
      found.add(url);
      if (found.size >= settings.maxLinks) {
        return [...found];
      }
    }
  }
  return [...found];
}

function decodeName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The file name a response gives itself (`Content-Disposition`), else the URL's last segment. */
function responseFileName(disposition: string, url: string, mimeType: string): string {
  const star = FILENAME_STAR.exec(disposition)?.[1]?.trim();
  const plain = FILENAME.exec(disposition)?.[1]?.trim();
  const named = path.posix.basename((star ? decodeName(star) : (plain ?? '')).replace(/\\/g, '/'));
  return named ? mcpFileName(undefined, mimeType, named) : mcpFileName(url, mimeType, 'download');
}

/** The host a log line names; never the path or query, which may carry a token. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '(invalid url)';
  }
}

/**
 * A link to a web page, an API reply or a picture the reply can show inline is left alone;
 * anything else, or anything sent as an attachment, is a file.
 */
function isFileResponse(mimeType: string, disposition: string): boolean {
  if (/\battachment\b/i.test(disposition)) {
    return true;
  }
  return !PAGE_TYPES.has(mimeType) && !mimeType.startsWith('image/');
}

const defaultFetch: MCPLinkFetch = (url, init) =>
  undiciFetch(url, init) as unknown as Promise<LinkResponse>;

/**
 * A fetcher for links in MCP tool output. Every hop must match `allowedDomains` when it lists
 * any host, and must resolve to a public address or one `allowedAddresses` exempts, checked before the request and again at
 * connect time, so neither a redirect nor DNS rebinding reaches anything else. No cookie,
 * token or header of the user's is sent.
 */
export function createMCPLinkFetcher(
  settings: MCPLinkSettings,
  fetchImpl: MCPLinkFetch = defaultFetch,
): MCPLinkFetcher {
  return async (link, { maxBytes, timeoutMs, call, signal }) => {
    const head = `${LOG_TAG} call=${call ?? '-'}`;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const requestSignal = combineSignals(timeoutSignal, signal);
    let url = link;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const allowed =
        matchesHost(url, settings.allowedDomains) &&
        (await isActionDomainAllowed(url, settings.allowedDomains, settings.allowedAddresses));
      if (!allowed) {
        logger.warn(`${head} refused ${hostOf(url)}: not an allowed host or address`);
        return { ok: false, error: { code: 'not_allowed' } };
      }
      const dispatcher = new Agent({
        connect: createSSRFSafeUndiciConnect(settings.allowedAddresses),
      });
      try {
        const response = await fetchImpl(url, {
          redirect: 'manual',
          signal: requestSignal,
          dispatcher,
          headers: { accept: '*/*' },
        });
        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          await response.body?.cancel().catch(() => undefined);
          url = new URL(location, url).toString();
          continue;
        }
        if (response.status < 200 || response.status >= 300) {
          await response.body?.cancel().catch(() => undefined);
          logger.warn(`${head} ${hostOf(url)} answered HTTP ${response.status}`);
          return { ok: false, error: { code: 'http_error', status: response.status } };
        }
        const mimeType =
          baseMimeType(response.headers.get('content-type') ?? '') || FALLBACK_MIME_TYPE;
        const disposition = response.headers.get('content-disposition') ?? '';
        if (!isFileResponse(mimeType, disposition)) {
          await response.body?.cancel().catch(() => undefined);
          logger.info(`${head} ${hostOf(url)} answered ${mimeType}, not a file; left as a link`);
          return { ok: false, error: { code: 'not_a_file' } };
        }
        const body = await readResponseWithLimit(response, maxBytes);
        if (!body.ok) {
          return body;
        }
        const filename = responseFileName(disposition, url, mimeType);
        logger.info(
          `${head} downloaded ${filename} (${mimeType}, ${body.buffer.byteLength} bytes) from ${hostOf(url)}`,
        );
        return { ok: true, file: { filename, mimeType, buffer: body.buffer } };
      } catch (error) {
        if (timeoutSignal.aborted) {
          return { ok: false, error: { code: 'timeout' } };
        }
        if (signal?.aborted) {
          return { ok: false, error: { code: 'aborted' } };
        }
        logger.warn(`${head} ${hostOf(url)} failed: ${(error as Error)?.message}`);
        return { ok: false, error: { code: 'network' } };
      } finally {
        await dispatcher.close().catch(() => undefined);
      }
    }
    logger.warn(`${head} refused: more than ${MAX_REDIRECTS} redirects`);
    return { ok: false, error: { code: 'redirect' } };
  };
}
