import { isWorkflowMcpServerName } from 'librechat-data-provider';
import type { Response } from 'express';
import type { DesignerToolServer } from './types';

/** What `GET /api/mcp/tools` answers with, as far as the designer reads it. */
export interface DesignerMcpListing {
  servers?: Record<
    string,
    { tools?: { name: string; pluginKey: string; description?: string; title?: string }[] }
  >;
  message?: string;
}

export interface CapturedJson<Body> {
  /** Hand this to the handler in place of the client's response. */
  res: Response;
  /** Settles with what the handler sent. */
  sent: Promise<{ status: number; body: Body }>;
}

const noop = (): void => undefined;

/**
 * A response that keeps what a JSON handler sends instead of writing it, so a listing an HTTP
 * route already builds, with every access rule it applies, can be read in process.
 */
export function captureJson<Body>(): CapturedJson<Body> {
  let status = 200;
  let settle: (value: { status: number; body: Body }) => void = noop;
  const sent = new Promise<{ status: number; body: Body }>((resolve) => {
    settle = resolve;
  });
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    locals: {},
    status: (code: number) => {
      status = code;
      return res;
    },
    json: (body: Body) => {
      settle({ status, body });
      return res;
    },
    set: () => res,
    setHeader: () => res,
    getHeader: noop,
    cookie: () => res,
    clearCookie: () => res,
    on: () => res,
    once: () => res,
    off: () => res,
    removeListener: () => res,
  };
  return { res: res as unknown as Response, sent };
}

export interface DesignerToolListerDeps<Req> {
  /** The tools listing the agent builder reads, for this request's user. */
  listMcpTools(req: Req): Promise<{ status: number; body: DesignerMcpListing }>;
  /** Display titles of the user's servers, by server name. */
  listServerTitles(req: Req): Promise<Record<string, string | undefined>>;
}

/**
 * The existing tools a user could bind to an agent: exactly what the agent builder offers them,
 * so the designer never proposes a tool the builder would not let them pick.
 */
export function createDesignerToolLister<Req>(
  deps: DesignerToolListerDeps<Req>,
): (req: Req) => Promise<DesignerToolServer[]> {
  return async (req) => {
    const [listing, titles] = await Promise.all([
      deps.listMcpTools(req),
      deps.listServerTitles(req).catch((): Record<string, string | undefined> => ({})),
    ]);
    if (listing.status !== 200) {
      throw new Error(listing.body.message ?? `tools listing answered ${listing.status}`);
    }
    return Object.entries(listing.body.servers ?? {}).map(([name, server]) => ({
      name,
      title: titles[name] ?? name,
      workflow: isWorkflowMcpServerName(name),
      tools: (server.tools ?? []).map((entry) => ({
        key: entry.pluginKey,
        name: entry.title ?? entry.name,
        description: entry.description ?? '',
      })),
    }));
  };
}
