import { createHmac, timingSafeEqual } from 'crypto';
import {
  TARS_SOURCE_ROUTE,
  TARS_SOURCE_SCOPE_CHAT,
  isTarsSourceAgentScope,
  TARS_SOURCE_SCOPE_GENERAL,
} from 'librechat-data-provider';

export {
  TARS_SOURCE_ROUTE,
  TARS_SOURCE_SCOPE_CHAT,
  isTarsSourceAgentScope,
  TARS_SOURCE_SCOPE_GENERAL,
};

export const TARS_SOURCE_SIGNATURE_PARAM = 'sig';

const SIGNATURE_CONTEXT = 'librechat-tars-source-file';
const SIGNATURE_LENGTH = 22;

/**
 * One cited file, named by where it was cited: the saved agent's id, or
 * {@link TARS_SOURCE_SCOPE_GENERAL} / {@link TARS_SOURCE_SCOPE_CHAT} for a chat without one.
 * The scope decides what a file with no download setting of its own falls back to.
 */
export interface TarsSourceFileRef {
  scope: string;
  knowledgeBaseId: string;
  documentId: string;
}

/** The key one file is known by across the relay's checks. */
export const tarsSourceRefKey = (ref: TarsSourceFileRef): string =>
  `${ref.scope}/${ref.knowledgeBaseId}/${ref.documentId}`;

const isSafeId = (value: string): boolean => /^[\w-]{1,128}$/.test(value);

/**
 * HMAC over the whole reference, so a link names exactly one file of one knowledge base
 * cited in one scope: the ids are otherwise easy to collect. It proves where the file was
 * cited, not who may fetch it; the relay asks that of the signed-in user on every request.
 */
function signTarsSourceFile(ref: TarsSourceFileRef): string | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return null;
  }
  return createHmac('sha256', secret)
    .update(`${SIGNATURE_CONTEXT}:${ref.scope}/${ref.knowledgeBaseId}/${ref.documentId}`)
    .digest('base64url')
    .slice(0, SIGNATURE_LENGTH);
}

/** Whether every id is plain enough to sit in a path segment unencoded. */
export function isTarsSourceFileRef(ref: TarsSourceFileRef): boolean {
  return isSafeId(ref.scope) && isSafeId(ref.knowledgeBaseId) && isSafeId(ref.documentId);
}

export function hasValidTarsSourceSignature(
  ref: TarsSourceFileRef,
  signature: string | undefined,
): boolean {
  const expected = isTarsSourceFileRef(ref) ? signTarsSourceFile(ref) : null;
  if (!expected || !signature) {
    return false;
  }
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** The signed relay link for one cited file; undefined when it cannot be signed. */
export function tarsSourceFileUrl(ref: TarsSourceFileRef): string | undefined {
  const signature = isTarsSourceFileRef(ref) ? signTarsSourceFile(ref) : null;
  if (!signature) {
    return undefined;
  }
  return (
    `${TARS_SOURCE_ROUTE}/${ref.scope}/${ref.knowledgeBaseId}/${ref.documentId}` +
    `?${TARS_SOURCE_SIGNATURE_PARAM}=${signature}`
  );
}

/**
 * The file a relay link names, when its signature holds; null for anything else. Links
 * from before the scopes keep working: an agent id sat where the scope sits now.
 */
export function parseTarsSourceFileUrl(url: unknown): TarsSourceFileRef | null {
  if (typeof url !== 'string' || !url.startsWith(`${TARS_SOURCE_ROUTE}/`)) {
    return null;
  }
  const parsed = new URL(url, 'http://relay');
  const segments = parsed.pathname.slice(TARS_SOURCE_ROUTE.length + 1).split('/');
  if (segments.length !== 3) {
    return null;
  }
  const [scope, knowledgeBaseId, documentId] = segments;
  const ref = { scope, knowledgeBaseId, documentId };
  const signature = parsed.searchParams.get(TARS_SOURCE_SIGNATURE_PARAM) ?? undefined;
  return hasValidTarsSourceSignature(ref, signature) ? ref : null;
}
