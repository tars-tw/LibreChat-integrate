/**
 * A server LibreChat connects to itself, end to end: a real MCP server over HTTP, the real
 * connection and both catalog builders. Guards `describeDirectToolFiles` in
 * `MCPConnection.fetchToolsSnapshot`: without it these tools never say that a field takes a file.
 */
jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import express from 'express';
import { createHash } from 'crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { MCPOptions } from 'librechat-data-provider';
import type { AddressInfo } from 'net';
import type { Server as HttpServer } from 'http';
import type { TarsMcpFileToolCandidate } from './files';
import type { TarsTurnFiles } from '~/tars/files/turn';
import { MCPServerInspector } from '~/mcp/registry/MCPServerInspector';
import { formatMCPServerTools } from '~/mcp/tools';
import { attachTarsMcpFileInputs } from './files';
import { MCPConnection } from '~/mcp/connection';
import { takesTarsFile } from './fields';

const CONTENT = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255, 13, 10]);
const TOOLS = [
  {
    name: 'upload_document',
    description: 'Store a document',
    inputSchema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string' },
        content: { type: 'string', description: 'The document' },
        cover_base64: { type: 'string', maxLength: 20_000_000 },
      },
      required: ['name', 'content'],
    },
  },
];

describe('files for a server LibreChat connects to itself', () => {
  const originalEnv = { ...process.env };
  let http: HttpServer;
  let received: Record<string, unknown> | undefined;
  let connection: MCPConnection | undefined;

  beforeAll(async () => {
    const app = express().use(express.json({ limit: '5mb' }));
    app.post('/mcp', async (req, res) => {
      const server = new Server({ name: 'docs', version: '1' }, { capabilities: { tools: {} } });
      server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
      server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
        received = params.arguments;
        return { content: [{ type: 'text', text: 'stored' }] };
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    });
    http = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
  });

  afterAll(() => http.close());

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    received = undefined;
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    await connection?.disconnect();
  });

  async function connect(serverName: string, extra: Partial<MCPOptions> = {}) {
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
    connection = new MCPConnection({
      serverName,
      serverConfig: { type: 'streamable-http', url, ...extra } as MCPOptions,
      useSSRFProtection: false,
    });
    await connection.connect();
    return connection;
  }

  it('describes the fields in every catalog, and sends the content the call names', async () => {
    const live = await connect('docs', {
      tarsFileFields: { upload_document: { content: 'data_uri' } },
    });
    const { tools } = await MCPServerInspector.getToolCatalog('docs', live);
    const definition = tools.upload_document_mcp_docs.function;
    expect(formatMCPServerTools('docs', await live.fetchTools())).toEqual(tools);

    const tool: TarsMcpFileToolCandidate = {
      name: 'upload_document_mcp_docs',
      mcp: true,
      mcpRawServerName: 'docs',
      mcpJsonSchema: definition.parameters,
      func: (async (args: Record<string, unknown>) =>
        live['client'].callTool({
          name: 'upload_document',
          arguments: args,
        })) as unknown as TarsMcpFileToolCandidate['func'],
    };
    const readFile = jest.fn(async () => ({ data: CONTENT, type: 'application/pdf' }));
    attachTarsMcpFileInputs([tool], {
      getTurnFiles: () =>
        ({ attachments: [{ id: 'pdf-1', filename: 'report.pdf' }] }) as unknown as TarsTurnFiles,
      userId: 'user-1',
      readFile,
    });
    await (tool.func as (args: object) => Promise<unknown>)({
      name: 'pdf-1',
      content: 'pdf-1',
      cover_base64: 'report.pdf',
    });

    const base64 = CONTENT.toString('base64');
    expect(received).toEqual({
      name: 'pdf-1',
      content: `data:application/pdf;base64,${base64}`,
      cover_base64: base64,
    });
    const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
    expect(sha(Buffer.from(String(received?.cover_base64), 'base64'))).toBe(sha(CONTENT));
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a pwc_tars gateway entry', 'tars_docs', true],
    ['a Workflow project', 'workflow_1a2b3c4d', true],
    ['any server without pwc_tars', 'docs', false],
  ])('leaves the tools of %s as the server lists them', async (_what, name, isConfigured) => {
    if (!isConfigured) {
      delete process.env.TARS_AUTH_URL;
    }
    const [tool] = await (await connect(name)).fetchTools();

    expect(takesTarsFile(tool.inputSchema)).toBe(false);
    expect(tool.inputSchema).toEqual(TOOLS[0].inputSchema);
  });
});
