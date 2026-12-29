jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import express from 'express';
import request from 'supertest';
import { Readable } from 'stream';
import { logger } from '@librechat/data-schemas';
import { TARS_MCP_FILES_ARGUMENT } from 'librechat-data-provider';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { TarsMcpFileInputsSource, TarsMcpFileToolCandidate } from './files';
import type { TarsAttachment, TarsTurnFiles } from '~/tars/files/turn';
import { addTarsMcpFilesContext, attachTarsMcpFileInputs, takeTarsMcpFileRefs } from './files';
import { describeTarsFileFields, takesTarsFile } from './fields';
import { clearTarsMcpEntryNames, recordTarsMcpDirectEntry } from './names';
import { createTarsFileHandler } from '~/tars/files/route';
import { invalidateTarsMcpToolsCache } from './client';
import { normalizeJsonSchema } from '~/mcp/zod';
import { createTarsMcpServer } from './server';

const USER = 'librechat-user-1';
const TARS_USER = '42';
const PDF: TarsAttachment = { id: 'pdf-1', filename: '季報.pdf' };
const PHOTO: TarsAttachment = { id: 'img-1', filename: 'photo.JPG', imageType: 'image/png' };

const fileField = (encoding: 'binary' | 'base64', description = '') => ({
  type: 'string',
  description,
  'x-tars-file': { encoding },
});

/** What pwc_tars stores for a tool; the marker is its own, not a JSON Schema keyword. */
const STORED_SCHEMA = {
  type: 'object',
  properties: {
    file: fileField('binary', 'The report'),
    extras: { type: 'array', items: fileField('binary') },
    message: {
      type: 'object',
      properties: { name: { type: 'string' }, content: fileField('base64') },
    },
    title: { type: 'string', description: 'Title' },
  },
  required: ['file'],
};

/** The schema a loaded tool carries: described by the gateway, then normalized by LibreChat. */
const LOADED_SCHEMA = normalizeJsonSchema(describeTarsFileFields(STORED_SCHEMA));

const turnFiles = (attachments: TarsAttachment[]) => ({ attachments }) as TarsTurnFiles;

function equip(
  source: Partial<TarsMcpFileInputsSource> = {},
  candidate: Partial<TarsMcpFileToolCandidate> = {},
) {
  const called = jest.fn(async (..._args: unknown[]) => ['ok', undefined]);
  const tool: TarsMcpFileToolCandidate = {
    name: 'upload_mcp_tars_docs',
    mcp: true,
    mcpRawServerName: 'tars_docs',
    mcpJsonSchema: LOADED_SCHEMA,
    func: called as unknown as TarsMcpFileToolCandidate['func'],
    ...candidate,
  };
  attachTarsMcpFileInputs([tool], {
    getTurnFiles: () => turnFiles([PDF, PHOTO]),
    userId: USER,
    readFile: async () => {
      throw new Error('The gateway never reads a file itself');
    },
    ...source,
  });
  const call = (args: Record<string, unknown>) =>
    (tool.func as (...args: unknown[]) => Promise<unknown>)(args, undefined, {
      toolCall: { id: 'call_1' },
    });
  const sent = () => called.mock.calls[0]?.[0] as Record<string, unknown>;
  return { call, called, sent };
}

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  process.env.JWT_SECRET = 'mcp-files-secret';
  process.env.TARS_JWT_SECRET = 'spec-secret';
  clearTarsMcpEntryNames();
  invalidateTarsMcpToolsCache();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('describeTarsFileFields', () => {
  it('tells the model what a file field takes, in words that survive schema normalization', () => {
    const { file, extras, message, title } = LOADED_SCHEMA.properties as unknown as {
      file: Record<string, unknown>;
      extras: { items: Record<string, unknown> };
      message: { properties: { content: Record<string, unknown> } };
      title: Record<string, unknown>;
    };

    expect(file).toEqual({
      type: 'string',
      description: expect.stringMatching(/file_id of a file attached.*The report$/),
    });
    expect(takesTarsFile(extras.items)).toBe(true);
    expect(message.properties.content.description).toContain('otherwise pass the value itself');
    expect(title).toEqual({ type: 'string', description: 'Title' });
  });

  it('leaves a tool without file fields as it is', () => {
    const schema = { type: 'object', properties: { title: { type: 'string' } } };

    expect(describeTarsFileFields(schema)).toEqual(schema);
    expect(takesTarsFile(schema)).toBe(false);
  });
});

describe('attachTarsMcpFileInputs', () => {
  it('grants the attachments the file fields name and leaves the arguments as written', async () => {
    const { call, sent } = equip();
    const args = {
      file: 'pdf-1',
      extras: ['季報.pdf'],
      message: { name: 'pdf-1', content: 'img-1' },
      title: 'img-1',
    };

    await call(args);

    const { [TARS_MCP_FILES_ARGUMENT]: grants, ...rest } = sent();
    expect(rest).toEqual(args);
    expect(grants).toEqual([
      expect.objectContaining({ key: 'pdf-1', id: 'pdf-1', filename: '季報.pdf', call: 'call_1' }),
      expect.objectContaining({ key: '季報.pdf', id: 'pdf-1' }),
      expect.objectContaining({ key: 'img-1', id: 'img-1' }),
    ]);
  });

  it('names a converted image by the format it is stored in', async () => {
    const { call, sent } = equip();

    await call({ file: 'photo.JPG' });

    expect(sent()[TARS_MCP_FILES_ARGUMENT]).toEqual([
      expect.objectContaining({ key: 'photo.JPG', filename: 'photo.png' }),
    ]);
  });

  it.each(['https://evil.example/x.pdf', 'other.pdf', 'JVBERi0xLjQK'])(
    'stops a call whose file field names %s, and lists what can be sent',
    async (value) => {
      const { call, called } = equip();

      await expect(call({ file: value })).rejects.toThrow(
        /not a file attached.*\n- pdf-1: 季報\.pdf/,
      );
      expect(called).not.toHaveBeenCalled();
    },
  );

  it('asks for an upload when nothing is attached', async () => {
    const { call } = equip({ getTurnFiles: () => undefined });

    await expect(call({ file: 'pdf-1' })).rejects.toThrow('ask the user to attach it');
  });

  it('passes text through a field that also takes plain values', async () => {
    const { call, sent } = equip();

    await call({ message: { content: 'aGVsbG8=' } });

    expect(sent()).toEqual({ message: { content: 'aGVsbG8=' } });
  });

  it.each([
    ['a file name', '合約 v1.2.docx'],
    ['a file_id', '0c016916-e281-45fd-accb-8815c7cc51ba'],
  ])('stops %s that is not attached, in a field that also takes text', async (_label, content) => {
    const { call, called } = equip();

    const refusal = await call({ message: { content } }).catch((error: Error) => error.message);

    expect(called).not.toHaveBeenCalled();
    expect(refusal).toContain(`"${content}" in "message.content" is not a file attached`);
    expect(refusal).toContain(
      'A file from another conversation, or one you or a tool made, cannot',
    );
    expect(refusal).toContain('- pdf-1: 季報.pdf');
  });

  it.each(['v1.2', 'https://example.com/a.pdf', 'data:image/svg+xml;base64,aGk=', 'plain text.'])(
    'takes "%s" for a plain value',
    async (content) => {
      const { call, sent } = equip();

      await call({ message: { content } });

      expect(sent()).toEqual({ message: { content } });
    },
  );

  it("drops the model's own version of the reserved argument, whatever the tool takes", async () => {
    const forged = { [TARS_MCP_FILES_ARGUMENT]: [{ id: 'someone-elses' }] };
    const plain = equip({}, { mcpJsonSchema: { type: 'object', properties: {} } });
    const taking = equip();

    await plain.call({ title: 'x', ...forged });
    await taking.call({ title: 'x', ...forged });

    expect(plain.sent()).toEqual({ title: 'x' });
    expect(taking.sent()).toEqual({ title: 'x' });
  });

  it.each([
    ['a Workflow', { mcpRawServerName: 'workflow_1a2b3c4d' }],
    ['a tool that is not MCP', { mcp: false }],
  ])('leaves %s alone', async (_label, candidate) => {
    const { call, sent } = equip({}, candidate);

    await call({ file: 'pdf-1' });

    expect(sent()).toEqual({ file: 'pdf-1' });
  });

  it('holds a call to maxFiles, and to nothing at all when turned off', async () => {
    const capped = equip({ config: { maxFiles: 1 } });
    const off = equip({ config: { enabled: false } });

    await expect(capped.call({ file: 'pdf-1', extras: ['img-1'] })).rejects.toThrow('at most 1');
    await expect(off.call({ file: 'pdf-1' })).rejects.toThrow('turned off');
    await expect(off.call({ message: { content: 'pdf-1' } })).rejects.toThrow('turned off');
    expect(capped.called).not.toHaveBeenCalled();
    expect(off.called).not.toHaveBeenCalled();
  });
});

describe('attachTarsMcpFileInputs for a server LibreChat connects to itself', () => {
  const MB = 1024 * 1024;
  const sized = (id: string, bytes: number): TarsAttachment => ({
    id,
    filename: `${id}.pdf`,
    bytes,
  });
  const equipDirect = (source: Partial<TarsMcpFileInputsSource> = {}, server = 'docs') => {
    const readFile = jest.fn(async ({ id }: { id: string }) => ({
      data: Buffer.from(`content of ${id}`),
      type: 'application/pdf',
    }));
    return { ...equip({ readFile, ...source }, { mcpRawServerName: server }), readFile };
  };
  const base64 = (text: string) => Buffer.from(text).toString('base64');

  it.each(['docs', 'tars_oidc'])('puts the content in the arguments of %s', async (server) => {
    recordTarsMcpDirectEntry('tars_oidc', 'srv-oidc');
    const config = { maxBytes: 10 * MB, maxTotalBytes: 30 * MB };
    const { call, sent, readFile } = equipDirect({ config }, server);
    const args = { file: 'pdf-1', extras: ['季報.pdf', 'photo.png'], title: 'pdf-1' };

    await call(args);

    expect(sent()).toEqual({
      file: base64('content of pdf-1'),
      extras: [base64('content of pdf-1'), base64('content of img-1')],
      title: 'pdf-1',
    });
    expect(args.file).toBe('pdf-1');
    expect(readFile.mock.calls).toEqual([
      [{ id: 'pdf-1', filename: '季報.pdf' }, USER, 10 * MB],
      [{ id: 'img-1', filename: 'photo.png' }, USER, 10 * MB],
    ]);
    const logged = JSON.stringify((logger.info as jest.Mock).mock.calls);
    expect(logged).toContain('pdf-1');
    expect(logged).not.toContain(base64('content of pdf-1'));
  });

  it('refuses files over the limits before reading any', async () => {
    const attachments = [sized('a', 9 * MB), sized('b', 9 * MB), sized('c', 11 * MB)];
    const { call, called, readFile } = equipDirect({
      getTurnFiles: () => turnFiles(attachments),
      config: { maxBytes: 10 * MB, maxTotalBytes: 15 * MB },
    });

    await expect(call({ file: 'c' })).rejects.toThrow('"c.pdf" is 11 MB');
    await expect(call({ file: 'a', extras: ['b'] })).rejects.toThrow('18 MB together');
    expect(readFile).not.toHaveBeenCalled();
    await call({ file: 'a' });

    expect(called).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it('counts a file once for each place it is sent to, but as one file', async () => {
    const { call, called, readFile } = equipDirect({
      getTurnFiles: () => turnFiles([sized('a', 6 * MB)]),
      config: { maxBytes: 10 * MB, maxTotalBytes: 15 * MB, maxFiles: 1 },
    });

    await expect(call({ file: 'a', extras: ['a', 'a.pdf'] })).rejects.toThrow('18 MB together');
    expect(readFile).not.toHaveBeenCalled();
    await call({ file: 'a', extras: ['a.pdf'] });

    expect(called).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it('holds the files to the total while reading, whatever size was recorded', async () => {
    const readFile = jest.fn(async () => ({ data: Buffer.alloc(8 * MB), type: 'text/plain' }));
    const { call } = equipDirect({
      readFile,
      config: { maxBytes: 10 * MB, maxTotalBytes: 12 * MB },
    });

    await call({ file: 'pdf-1', extras: ['img-1'] });

    expect(readFile).toHaveBeenLastCalledWith(expect.anything(), USER, 4 * MB);
  });

  it('divides the read cap when one unrecorded-size file is sent to several fields', async () => {
    const readFile = jest.fn(async () => ({ data: Buffer.alloc(4 * MB), type: 'text/plain' }));
    const { call } = equipDirect({
      readFile,
      config: { maxBytes: 10 * MB, maxTotalBytes: 12 * MB },
    });

    await call({ file: 'pdf-1', extras: ['季報.pdf', 'img-1'] });

    expect(readFile).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: 'pdf-1' }),
      USER,
      6 * MB,
    );
    expect(readFile).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 'img-1' }),
      USER,
      4 * MB,
    );
  });

  it('sends nothing when a file cannot be read', async () => {
    const readFile = async () => {
      throw new Error('"季報.pdf" is no longer stored');
    };
    const { call, called } = equipDirect({ readFile });

    await expect(call({ file: 'pdf-1' })).rejects.toThrow('no longer stored');
    expect(called).not.toHaveBeenCalled();
  });
});

describe('takeTarsMcpFileRefs', () => {
  async function granted(): Promise<Record<string, unknown>> {
    const { call, sent } = equip();
    await call({ file: 'pdf-1' });
    return sent();
  }

  it('gives a grant up only to the user it was signed for', async () => {
    const args = await granted();

    expect(takeTarsMcpFileRefs(args, USER).files).toHaveLength(1);
    expect(takeTarsMcpFileRefs(args, 'someone-else')).toEqual({
      toolArguments: { file: 'pdf-1' },
      files: [],
    });
    expect(takeTarsMcpFileRefs(args, null).files).toEqual([]);
  });

  it('refuses a grant moved onto another file, and anything not shaped like one', async () => {
    const [grant] = (await granted())[TARS_MCP_FILES_ARGUMENT] as object[];
    const forged = [{ ...grant, id: 'payroll' }, 'pdf-1', null, { key: 'a', id: 'pdf-1' }];

    expect(takeTarsMcpFileRefs({ [TARS_MCP_FILES_ARGUMENT]: forged }, USER)).toEqual({
      toolArguments: {},
      files: [],
    });
    expect(logger.warn).toHaveBeenCalledTimes(forged.length);
  });

  it('is not itself a link: the download route refuses a grant', async () => {
    const [grant] = (await granted())[TARS_MCP_FILES_ARGUMENT] as Array<{
      expires: number;
      signature: string;
    }>;
    const app = express();
    const findFile = jest.fn();
    app.get('/f/:fileId', createTarsFileHandler({ findFile, openStream: jest.fn() }));

    for (const scope of ['mcp', 'mcp_grant', 'data']) {
      const query = `u=${USER}&exp=${grant.expires}&sig=${grant.signature}&s=${scope}`;
      expect((await request(app).get(`/f/pdf-1?${query}`)).status).toBe(403);
    }
    expect(findFile).not.toHaveBeenCalled();
  });
});

describe('the gateway', () => {
  it('describes an external tool only for a pwc_tars that can send files to it', async () => {
    const row = {
      server_id: 'srv-ext',
      server_name: 'Ext',
      server_code: 'ext',
      server_type: 'external',
      input_schema: {
        type: 'object',
        properties: { doc: { type: 'object', properties: { body: { type: 'string' } } } },
      },
    };
    const fetched = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const isListing = String(input).includes('/api/mcp/available-tools');
      const data = isListing
        ? [
            { ...row, tool_id: 't1', tool_name: 'upload', file_fields: { 'doc.body': 'data_uri' } },
            { ...row, tool_id: 't2', tool_name: 'older' },
          ]
        : { result: 'ok' };
      return new Response(JSON.stringify({ success: true, data }), { status: 200 });
    });
    const server = createTarsMcpServer(TARS_USER, 'srv-ext', USER);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'spec', version: '1.0.0' });
    await client.connect(clientTransport);
    const { tools } = await client.listTools();

    expect(tools.map(({ name, inputSchema }) => [name, takesTarsFile(inputSchema)])).toEqual([
      ['upload', true],
      ['older', false],
    ]);
    const { call } = equip(
      {},
      {
        mcpRawServerName: 'tars_ext',
        mcpJsonSchema: normalizeJsonSchema(tools[0].inputSchema),
        func: (async (args: Record<string, unknown>) =>
          client.callTool({
            name: 'upload',
            arguments: args,
          })) as unknown as TarsMcpFileToolCandidate['func'],
      },
    );
    await call({ doc: { body: 'pdf-1' } });
    await client.close();

    const [, init] = fetched.mock.calls.find(([url]) => String(url).includes('/execute')) ?? [];
    const body = JSON.parse(String(init?.body));
    expect(body.arguments).toEqual({ doc: { body: 'pdf-1' } });
    expect(body.files).toEqual([
      expect.objectContaining({
        key: 'pdf-1',
        fields: [{ path: ['doc', 'body'], encoding: 'data_uri' }],
      }),
    ]);
  });

  it('describes file fields, and sends pwc_tars a link the download route serves', async () => {
    const fetched = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const isListing = String(input).includes('/api/mcp/available-tools');
      const data = isListing
        ? [
            {
              server_id: 'srv-docs',
              server_name: 'Docs',
              server_code: 'docs',
              server_type: 'openapi',
              tool_id: 'tool-upload',
              tool_name: 'upload',
              description: 'Upload a document',
              input_schema: STORED_SCHEMA,
            },
          ]
        : { result: { ok: true } };
      return new Response(JSON.stringify({ success: true, data }), { status: 200 });
    });
    const server = createTarsMcpServer(TARS_USER, 'srv-docs', USER);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'spec', version: '1.0.0' });
    await client.connect(clientTransport);

    const { tools } = await client.listTools();
    const { call } = equip(
      {},
      {
        mcpJsonSchema: normalizeJsonSchema(tools[0].inputSchema),
        func: (async (args: Record<string, unknown>) =>
          client.callTool({
            name: 'upload',
            arguments: args,
          })) as unknown as TarsMcpFileToolCandidate['func'],
      },
    );
    await call({ file: 'pdf-1', title: 'Q3' });
    await client.close();

    const [, init] = fetched.mock.calls.find(([url]) => String(url).includes('/execute')) ?? [];
    const body = JSON.parse(String(init?.body));
    expect(body.arguments).toEqual({ file: 'pdf-1', title: 'Q3' });
    expect(body.files).toEqual([
      {
        key: 'pdf-1',
        id: 'pdf-1',
        filename: '季報.pdf',
        path: expect.stringMatching(/^\/api\/tars\/files\/pdf-1\?.*&s=mcp&c=call_1$/),
      },
    ]);

    const app = express();
    app.get(
      '/api/tars/files/:fileId',
      createTarsFileHandler({
        findFile: async (file_id, user) =>
          user === USER ? { file_id, filename: '季報.pdf' } : null,
        openStream: async () => Readable.from(['%PDF']),
      }),
    );
    const download = await request(app).get(body.files[0].path);
    expect(download.status).toBe(200);
    expect(Buffer.from(download.body).toString()).toBe('%PDF');
  });
});

describe('addTarsMcpFilesContext', () => {
  const uploadTool = { parameters: LOADED_SCHEMA };
  const plainTool = { parameters: { type: 'object', properties: {} } };

  const contextOf = (
    agent: Parameters<typeof addTarsMcpFilesContext>[0],
    ...rest: [TarsAttachment[]?, { enabled: boolean }?]
  ) => {
    addTarsMcpFilesContext(agent, ...rest);
    return agent.dynamicToolContextMap?.tars_mcp_files;
  };

  it('lists the attachments for an agent with a tool that takes a file, deferred or not', () => {
    const deferred = { toolRegistry: new Map([['upload', uploadTool]]) };

    expect(contextOf({ toolDefinitions: [plainTool, uploadTool] }, [PDF])).toContain(
      '- pdf-1: 季報.pdf',
    );
    expect(contextOf(deferred, [PDF])).toContain('- pdf-1: 季報.pdf');
    expect(contextOf({ toolDefinitions: [uploadTool] }, [])).toContain('No file is attached');
  });

  it('adds nothing for other agents or when turned off', () => {
    expect(contextOf({ toolDefinitions: [plainTool] }, [PDF])).toBeUndefined();
    expect(contextOf({ toolDefinitions: [uploadTool] }, [PDF], { enabled: false })).toBeUndefined();
  });
});
