import { Readable } from 'stream';
import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { TarsSourcePermit, TarsSourceViewer } from './permit';
import type { ListTarsDocuments } from './files';
import type { TarsSourceFileRef } from './link';
import {
  tarsSourceRefKey,
  parseTarsSourceFileUrl,
  hasValidTarsSourceSignature,
  TARS_SOURCE_SIGNATURE_PARAM,
} from './link';
import { listTarsSourceDocuments, tarsSourceStaticSegments } from './files';
import { getTarsBaseUrl, isTarsConfigured } from '~/tars/client';
import { sendTarsFileStream } from '~/tars/files/route';

/** One file read on pwc_tars's `/static`; a stall this long means pwc_tars is down, not busy. */
const FETCH_TIMEOUT_MS = 30_000;
/** How many links one answer's check may name. */
const MAX_ACCESS_LINKS = 200;

export interface TarsSourceFileParams {
  scope: string;
  knowledgeBaseId: string;
  documentId: string;
}

export interface TarsSourceRouteDeps {
  permit: TarsSourcePermit;
  listDocuments?: ListTarsDocuments;
}

type ViewerRequest<P = Record<string, string>> = Request<P> & { user?: TarsSourceViewer };

/**
 * `GET /api/tars/kb-files/:scope/:knowledgeBaseId/:documentId` — relays one knowledge-base
 * original a knowledge search cited, to a signed-in user who may download it now. The
 * signature names the file and where it was cited; {@link TarsSourcePermit} decides the
 * user's right on every request, so a forwarded link opens nothing for someone without it,
 * and a setting changed later (or the agent's switch, or the agent itself) applies to past
 * answers too. The file is the one pwc_tars records for that document, and only from
 * inside its own knowledge base's upload folder.
 */
export function createTarsSourceFileHandler(deps: TarsSourceRouteDeps) {
  return async function sendTarsSourceFile(
    req: ViewerRequest<TarsSourceFileParams>,
    res: Response,
  ): Promise<void> {
    const { scope, knowledgeBaseId, documentId } = req.params;
    const ref: TarsSourceFileRef = { scope, knowledgeBaseId, documentId };
    const rawSignature = req.query[TARS_SOURCE_SIGNATURE_PARAM];
    const signature = typeof rawSignature === 'string' ? rawSignature : undefined;
    if (!isTarsConfigured()) {
      res.status(404).end();
      return;
    }
    if (!hasValidTarsSourceSignature(ref, signature)) {
      res.status(403).end();
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const allowed = await deps.permit(req.user, [ref]);
      if (!allowed.has(tarsSourceRefKey(ref))) {
        res.status(403).end();
        return;
      }
      const documents = await listTarsSourceDocuments(knowledgeBaseId, deps.listDocuments);
      const document = documents.find((item) => item.id === documentId);
      const segments = tarsSourceStaticSegments(document?.file_path, knowledgeBaseId);
      if (!document || !segments) {
        res.status(404).end();
        return;
      }
      const path = segments.map((segment) => encodeURIComponent(segment)).join('/');
      const upstream = await fetch(`${getTarsBaseUrl()}/static/${path}`, {
        signal: controller.signal,
      });
      if (!upstream.ok || !upstream.body) {
        if (upstream.status !== 404) {
          logger.warn(
            `[tars-sources] pwc_tars returned ${upstream.status} for document ${documentId}`,
          );
        }
        res.status(upstream.status === 404 ? 404 : 502).end();
        return;
      }
      clearTimeout(timeout);
      const stream = Readable.fromWeb(
        upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0],
      );
      sendTarsFileStream(res, stream, document.filename, '[tars-sources]');
    } catch (error) {
      logger.error(`[tars-sources] Failed to relay document ${documentId}`, error);
      if (!res.headersSent) {
        res.status(502).end();
      }
    } finally {
      clearTimeout(timeout);
    }
  };
}

/**
 * `POST /api/tars/kb-files/access` `{ links }` — which of an answer's cited-file links the
 * signed-in user may download now: `{ allowed: [...links] }`. The chat links only these.
 * A link whose signature does not hold is left out, never an error.
 */
export function createTarsSourceAccessHandler(deps: Pick<TarsSourceRouteDeps, 'permit'>) {
  return async function listTarsSourceAccess(req: ViewerRequest, res: Response): Promise<void> {
    const links: unknown = (req.body as { links?: unknown } | undefined)?.links;
    if (!Array.isArray(links) || links.length > MAX_ACCESS_LINKS) {
      res.status(400).json({ message: `links must be an array of at most ${MAX_ACCESS_LINKS}` });
      return;
    }
    if (!isTarsConfigured()) {
      res.json({ allowed: [] });
      return;
    }
    const parsed = links
      .map((link) => ({ link, ref: parseTarsSourceFileUrl(link) }))
      .filter((item): item is { link: string; ref: TarsSourceFileRef } => item.ref != null);
    const allowed = await deps.permit(
      req.user,
      parsed.map((item) => item.ref),
    );
    res.json({
      allowed: parsed.filter((item) => allowed.has(tarsSourceRefKey(item.ref))).map((i) => i.link),
    });
  };
}
