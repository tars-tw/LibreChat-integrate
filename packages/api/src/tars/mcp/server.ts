import { logger } from '@librechat/data-schemas';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  ContentBlockSchema,
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type {
  ContentBlock,
  CallToolResult,
  ListToolsResult,
} from '@modelcontextprotocol/sdk/types.js';
import type { IncomingMessage, ServerResponse } from 'http';
import { TARS_NOT_LINKED, tarsToolFailureText } from '~/tars/failure';
import { listTarsMcpTools, executeTarsMcpTool } from './client';
import { TarsRequestError } from '~/tars/client';
import { takeTarsMcpFileRefs } from './files';

const SERVER_INFO = { name: 'tars-mcp-gateway', version: '1.0.0' };

function formatResult(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  return JSON.stringify(result ?? null);
}

/**
 * The images and files pwc_tars relayed beside its text result. Its `result` already holds
 * the text parts and a placeholder per file, so text parts are not repeated; a text file
 * (CSV, an attachment) arrives as a text resource whose body only this part carries. A part
 * the MCP schema rejects is dropped rather than failing the call.
 */
function relayedFileParts(content: unknown[] | undefined): ContentBlock[] {
  const parts: ContentBlock[] = [];
  for (const item of content ?? []) {
    const parsed = ContentBlockSchema.safeParse(item);
    if (!parsed.success) {
      continue;
    }
    const part = parsed.data;
    if (part.type === 'text') {
      continue;
    }
    parts.push(part);
  }
  return parts;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof TarsRequestError && error.serverMessage) {
    return error.serverMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * An MCP server exposing the pwc_tars tools visible to one pwc_tars user,
 * scoped to a single pwc_tars server when `serverId` is given (per-server
 * gateway entries) or aggregated across all servers (legacy single entry).
 * Listing and execution both proxy to the pwc_tars `/api/mcp` REST API, so
 * pwc_tars stays the source of truth for tool definitions and user/group
 * permissions. A `null` user (LibreChat account not linked to pwc_tars) fails
 * closed to an empty tool list. A server that runs on the user's own OAuth sign-in
 * is executed by pwc_tars on the sign-in it holds for that user. `userId` is the same
 * person's LibreChat id, which owns the attachments a call may send. `conversationId`
 * is the chat the request came from, when the entry forwards it; it is passed on to
 * every tool call.
 */
export function createTarsMcpServer(
  tarsUserId: string | null,
  serverId?: string,
  userId?: string | null,
  conversationId?: string,
): Server {
  const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async (): Promise<ListToolsResult> => {
    if (!tarsUserId) {
      return { tools: [] };
    }
    const entries = await listTarsMcpTools(tarsUserId, serverId);
    return {
      tools: entries.map((entry) => ({
        name: entry.name,
        description: entry.description,
        inputSchema: entry.inputSchema as ListToolsResult['tools'][number]['inputSchema'],
      })),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const { name } = request.params;
    const { toolArguments, files } = takeTarsMcpFileRefs(request.params.arguments, userId);
    if (!tarsUserId) {
      return {
        content: [{ type: 'text', text: `${TARS_NOT_LINKED}.` }],
        isError: true,
      };
    }
    try {
      const { result, content } = await executeTarsMcpTool(
        tarsUserId,
        name,
        toolArguments,
        serverId,
        files,
        { conversationId },
      );
      return {
        content: [{ type: 'text', text: formatResult(result) }, ...relayedFileParts(content)],
      };
    } catch (error) {
      logger.warn(
        `[tars-mcp] Tool "${name}" failed for pwc_tars user ${tarsUserId}: ${toErrorMessage(error)}`,
      );
      return {
        content: [
          { type: 'text', text: tarsToolFailureText('TARS tool call', toErrorMessage(error)) },
        ],
        isError: true,
      };
    }
  });

  return server;
}

/**
 * Handles one stateless streamable-http MCP request (initialize / tools/list /
 * tools/call arrive as independent POSTs). A fresh Server + transport pair per
 * request keeps the gateway session-free, matching how LibreChat's own MCP
 * client consumes stateless streamable-http servers.
 */
export async function handleTarsMcpRequest(args: {
  req: IncomingMessage;
  res: ServerResponse;
  body?: unknown;
  tarsUserId: string | null;
  serverId?: string;
  /** The LibreChat user the call is for. */
  userId?: string | null;
  conversationId?: string;
}): Promise<void> {
  const server = createTarsMcpServer(
    args.tarsUserId,
    args.serverId,
    args.userId,
    args.conversationId,
  );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  args.res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(args.req, args.res, args.body);
}
