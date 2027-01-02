jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createTarsMcpServer } from './server';
import { invalidateTarsMcpToolsCache } from './client';

const BASE_URL = 'http://tars.test';
const USER_ID = '42';

const envelope = (data: unknown) => ({ success: true, message: '成功', data });

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const createIssueRow = {
  server_id: 'srv-custom-1',
  server_name: 'Issue Tracker',
  server_code: 'issues',
  server_type: 'custom_api',
  tool_id: 'tool-create',
  tool_name: 'create_issue',
  description: 'Create an issue',
  input_schema: {
    type: 'object',
    properties: { title: { type: 'string' } },
    required: ['title'],
  },
};

const mockTarsBackend = (execute: { status: number; body: unknown }) =>
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/api/mcp/available-tools')) {
      return buildResponse(200, envelope([createIssueRow]));
    }
    if (url.includes('/api/mcp/execute')) {
      return buildResponse(execute.status, execute.body);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

async function connectClient(
  tarsUserId: string | null,
  serverId?: string,
  conversationId?: string,
): Promise<Client> {
  const server = createTarsMcpServer(tarsUserId, serverId, undefined, conversationId);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'spec-client', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

beforeEach(() => {
  process.env.TARS_AUTH_URL = BASE_URL;
  process.env.TARS_JWT_SECRET = 'spec-secret';
  invalidateTarsMcpToolsCache();
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TARS_AUTH_URL;
  delete process.env.TARS_JWT_SECRET;
});

describe('createTarsMcpServer', () => {
  it('lists the pwc_tars tools with their JSON Schema over a real MCP session', async () => {
    mockTarsBackend({ status: 200, body: envelope({ result: null, duration_ms: 1 }) });
    const client = await connectClient(USER_ID);

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({
      name: 'issues__create_issue',
      description: 'Create an issue',
      inputSchema: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      },
    });
    await client.close();
  });

  it('executes a tool via pwc_tars and returns the JSON result as text', async () => {
    const fetchMock = mockTarsBackend({
      status: 200,
      body: envelope({ result: { id: 7, title: 'bug' }, duration_ms: 12 }),
    });
    const client = await connectClient(USER_ID);

    const result = (await client.callTool({
      name: 'issues__create_issue',
      arguments: { title: 'bug' },
    })) as CallToolResult;

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify({ id: 7, title: 'bug' }) },
    ]);

    const executeCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/api/mcp/execute'),
    );
    expect(JSON.parse(executeCall?.[1]?.body as string)).toEqual({
      server_id: 'srv-custom-1',
      tool_name: 'create_issue',
      arguments: { title: 'bug' },
      user_id: USER_ID,
      relay_files: true,
    });
    await client.close();
  });

  it('passes the conversation id the entry forwarded on to pwc_tars', async () => {
    const fetchMock = mockTarsBackend({
      status: 200,
      body: envelope({ result: 'ok', duration_ms: 3 }),
    });
    const client = await connectClient(USER_ID, undefined, 'conv-123');

    await client.callTool({ name: 'issues__create_issue', arguments: { title: 'bug' } });

    const executeCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/api/mcp/execute'),
    );
    expect(JSON.parse(executeCall?.[1]?.body as string)).toMatchObject({
      user_id: USER_ID,
      conversation_id: 'conv-123',
    });
    await client.close();
  });

  it('relays the images, files and text files pwc_tars returned beside the text result', async () => {
    const pdf = {
      type: 'resource',
      resource: { uri: 'file:///report.pdf', mimeType: 'application/pdf', blob: 'JVBERi0=' },
    };
    const image = { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' };
    const csv = {
      type: 'resource',
      resource: { uri: 'file:///a.csv', mimeType: 'text/csv', text: 'a,b\n1,2\n' },
    };
    mockTarsBackend({
      status: 200,
      body: envelope({
        result: { result: 'done\n[檔案: report.pdf (application/pdf, 5 bytes)]' },
        duration_ms: 3,
        content: [
          { type: 'text', text: 'done' },
          pdf,
          csv,
          image,
          { type: 'image', mimeType: 'image/png' },
          { type: 'mystery' },
        ],
      }),
    });
    const client = await connectClient(USER_ID);

    const result = (await client.callTool({
      name: 'issues__create_issue',
      arguments: { title: 'bug' },
    })) as CallToolResult;

    expect(result.content).toEqual([
      {
        type: 'text',
        text: JSON.stringify({ result: 'done\n[檔案: report.pdf (application/pdf, 5 bytes)]' }),
      },
      pdf,
      csv,
      image,
    ]);
    await client.close();
  });

  it('surfaces pwc_tars execution failures as isError content with the backend message', async () => {
    mockTarsBackend({ status: 500, body: { success: false, message: '外部 API 逾時' } });
    const client = await connectClient(USER_ID);

    const result = (await client.callTool({
      name: 'issues__create_issue',
      arguments: { title: 'bug' },
    })) as CallToolResult;

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: 'text', text: 'TARS tool call failed: 外部 API 逾時' },
    ]);
    await client.close();
  });

  it('scopes tools/list and tools/call to one server with unprefixed names', async () => {
    const fetchMock = mockTarsBackend({
      status: 200,
      body: envelope({ result: 'ok', duration_ms: 3 }),
    });
    const client = await connectClient(USER_ID, 'srv-custom-1');

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(1);
    expect(tools[0].name).toBe('create_issue');

    const result = (await client.callTool({
      name: 'create_issue',
      arguments: { title: 'bug' },
    })) as CallToolResult;
    expect(result.isError).toBeFalsy();
    const executeCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/api/mcp/execute'),
    );
    expect(JSON.parse(executeCall?.[1]?.body as string)).toMatchObject({
      server_id: 'srv-custom-1',
      tool_name: 'create_issue',
    });
    await client.close();
  });

  it('exposes no tools for a server the user cannot see', async () => {
    mockTarsBackend({ status: 200, body: envelope({ result: null, duration_ms: 1 }) });
    const client = await connectClient(USER_ID, 'srv-unknown');

    const { tools } = await client.listTools();
    expect(tools).toEqual([]);

    const result = (await client.callTool({
      name: 'create_issue',
      arguments: { title: 'bug' },
    })) as CallToolResult;
    expect(result.isError).toBe(true);
    await client.close();
  });

  it('fails closed for accounts not linked to pwc_tars', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    const client = await connectClient(null);

    const { tools } = await client.listTools();
    expect(tools).toEqual([]);

    const result = (await client.callTool({
      name: 'issues__create_issue',
      arguments: {},
    })) as CallToolResult;
    expect(result.isError).toBe(true);

    expect(fetchMock).not.toHaveBeenCalled();
    await client.close();
  });
});

describe("servers that run on the user's own sign-in", () => {
  it('signs the execute call as the user and never carries a token of its own', async () => {
    const fetchMock = mockTarsBackend({
      status: 200,
      body: envelope({ result: { ok: true }, duration_ms: 3 }),
    });
    const client = await connectClient(USER_ID);

    await client.callTool({ name: 'issues__create_issue', arguments: { title: 'bug' } });

    const executeCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/api/mcp/execute'),
    );
    const headers = executeCall?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Bearer /);
    const body = JSON.parse(executeCall?.[1]?.body as string);
    expect(body).toMatchObject({ server_id: 'srv-custom-1', user_id: USER_ID });
    expect(body).not.toHaveProperty('user_access_token');
    await client.close();
  });
});
