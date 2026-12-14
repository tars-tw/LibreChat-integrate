import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  ErrorCode,
  McpError,
  CallToolResultSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { toolCallRequestOptions } from './progress';

const TICK_MS = 20;

/**
 * A tool that runs `ticks` × {@link TICK_MS}, reporting progress each tick when given a token,
 * until `silentAfter` ticks have passed.
 */
async function connect(
  ticks: number,
  silentAfter = ticks,
): Promise<{ client: Client; close: () => Promise<void> }> {
  const server = new Server({ name: 'flow', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const progressToken = request.params._meta?.progressToken;
    for (let i = 0; i < ticks; i++) {
      await new Promise((resolve) => setTimeout(resolve, TICK_MS));
      if (progressToken === undefined || i >= silentAfter) {
        continue;
      }
      await extra.sendNotification({
        method: 'notifications/progress',
        params: { progressToken, progress: i + 1, total: ticks },
      });
    }
    return { content: [{ type: 'text', text: 'done' }] };
  });
  const client = new Client({ name: 'librechat', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const callFlow = (client: Client, options: Parameters<typeof toolCallRequestOptions>[1]) =>
  client.request(
    { method: 'tools/call', params: { name: 'flow', arguments: {} } },
    CallToolResultSchema,
    options,
  );

describe('toolCallRequestOptions', () => {
  it('keeps a call alive past its timeout while the server reports progress', async () => {
    const { client, close } = await connect(10);
    try {
      const result = await callFlow(client, toolCallRequestOptions({ timeout: TICK_MS * 4 }));
      expect(result.content).toEqual([{ type: 'text', text: 'done' }]);
    } finally {
      await close();
    }
  });

  it('times out the same call when no progress is requested', async () => {
    const { client, close } = await connect(10);
    try {
      await expect(
        callFlow(client, { timeout: TICK_MS * 4, resetTimeoutOnProgress: true }),
      ).rejects.toMatchObject({ code: ErrorCode.RequestTimeout });
    } finally {
      await close();
    }
  });

  it('stops a call that keeps reporting progress at maxTotalTimeout', async () => {
    const { client, close } = await connect(20);
    try {
      const call = callFlow(
        client,
        toolCallRequestOptions({ timeout: TICK_MS * 4, maxTotalTimeout: TICK_MS * 8 }),
      );
      await expect(call).rejects.toBeInstanceOf(McpError);
      await expect(call).rejects.toMatchObject({ code: ErrorCode.RequestTimeout });
    } finally {
      await close();
    }
  });

  it('times out a call whose server stops reporting progress partway through', async () => {
    const { client, close } = await connect(20, 3);
    try {
      await expect(
        callFlow(client, toolCallRequestOptions({ timeout: TICK_MS * 4 })),
      ).rejects.toMatchObject({ code: ErrorCode.RequestTimeout });
    } finally {
      await close();
    }
  });

  it('aborts a call at once while the server is still reporting progress', async () => {
    const { client, close } = await connect(50);
    const controller = new AbortController();
    try {
      const started = Date.now();
      const call = callFlow(
        client,
        toolCallRequestOptions({ timeout: TICK_MS * 4 }, { signal: controller.signal }),
      );
      setTimeout(() => controller.abort(new Error('stopped by user')), TICK_MS * 3);
      await expect(call).rejects.toThrow('stopped by user');
      expect(Date.now() - started).toBeLessThan(TICK_MS * 25);
    } finally {
      await close();
    }
  });

  it('keeps the connection timeouts when the caller passes them as undefined', () => {
    expect(
      toolCallRequestOptions(
        { timeout: 60_000, maxTotalTimeout: 600_000 },
        { timeout: undefined, maxTotalTimeout: undefined },
      ),
    ).toMatchObject({ timeout: 60_000, maxTotalTimeout: 600_000 });
  });

  it('lets the caller override the connection timeout and progress handler', async () => {
    const onprogress = jest.fn();
    const signal = new AbortController().signal;
    expect(
      toolCallRequestOptions(
        { timeout: 60_000, maxTotalTimeout: 600_000 },
        {
          timeout: 5_000,
          onprogress,
          signal,
        },
      ),
    ).toEqual({
      timeout: 5_000,
      maxTotalTimeout: 600_000,
      onprogress,
      signal,
      resetTimeoutOnProgress: true,
    });
  });
});
