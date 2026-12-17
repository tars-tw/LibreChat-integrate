const { Readable } = require('stream');
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createModels } = require('@librechat/data-schemas');
const { createTarsReplayHandlers } = require('@librechat/api');
const { createImportBatchBuilder } = require('~/server/utils/import/importBatchBuilder');
const {
  getConvo,
  getMessages,
  bulkSaveMessages,
  getFiles,
  createFile,
  findFileById,
} = require('~/models');

const userId = new mongoose.Types.ObjectId().toString();
const named = (...ids) => ids.map((file_id) => ({ file_id, filename: `${file_id}.csv` }));
const traceOf = (upload_files = [], documents = []) => ({
  trace: [{ payload: { payload: { upload_files } } }, { payload: { documents } }],
});
const readTrace = jest.fn(async () => traceOf());
const bytes = { theirs: 'a,b', question: 'c,d', broken: null };
const saveBuffer = jest.fn(async ({ userId, fileName, basePath }) =>
  basePath === 'images' ? `/images/${userId}/${fileName}` : `/uploads/${userId}/${fileName}`,
);
const replay = createTarsReplayHandlers({
  createBuilder: () => createImportBatchBuilder(userId, undefined, undefined, undefined),
  getMessages,
  readTrace,
  files: {
    findFiles: (ids) => getFiles({ file_id: { $in: ids } }),
    readText: async (id) => (await getFiles({ file_id: id }, null, { text: 1 }))?.[0]?.text,
    getStorage: () => ({
      getDownloadStream: async (_req, filepath) => {
        const content = bytes[filepath.split('/').pop()];
        if (content == null) {
          throw new Error('gone from disk');
        }
        return Readable.from([Buffer.from(content)]);
      },
      saveBuffer,
    }),
    chooseSource: () => 'local',
    findFileById,
    createFile,
    getRetentionExpiry: async () => ({}),
  },
});
let messageReplay;
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: userId };
  req.config = {
    config: { tars: { messageReplay, replayFiles: { retentionDays: 7, maxTotalBytes: 100 } } },
  };
  next();
});
app.get('/:messageId/replay', replay.describe);
app.post('/replay', replay.create);

let server;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  createModels(mongoose);
  await mongoose.connect(server.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});

const messages = [
  { role: 'user', text: 'First' },
  { role: 'assistant', text: 'Reply' },
  { role: 'user', text: 'Second' },
];

describe('POST /api/tars/audit/messages/replay', () => {
  it('saves one thread of the earlier messages under the caller, not linked to pwc_tars', async () => {
    const settings = { endpoint: 'agents', agent_id: 'agent_1', user: 'someone-else' };
    const response = await request(app)
      .post('/replay')
      .send({ title: 'Replay', replayOf: 'm-0', settings, messages });

    expect(response.status).toBe(201);
    const { conversationId } = response.body;
    const convo = await getConvo(userId, conversationId);
    expect(convo).toMatchObject({
      title: 'Replay',
      endpoint: 'agents',
      agent_id: 'agent_1',
      tarsReplayOf: 'm-0',
    });
    expect(convo.user).toBe(userId);
    expect(convo.tarsConversationId).toBeUndefined();

    const saved = await getMessages({ conversationId, user: userId });
    const byParent = new Map(saved.map((message) => [message.parentMessageId, message]));
    let parent = '00000000-0000-0000-0000-000000000000';
    const thread = [];
    while (byParent.has(parent)) {
      const message = byParent.get(parent);
      thread.push([message.isCreatedByUser, message.text]);
      parent = message.messageId;
    }
    expect(thread).toEqual([
      [true, 'First'],
      [false, 'Reply'],
      [true, 'Second'],
    ]);
  });

  it.each([
    ['no messages', { replayOf: 'm-0', settings: { endpoint: 'vLLM' }, messages: [] }],
    ['no endpoint', { replayOf: 'm-0', settings: {}, messages }],
    ['no replayed message', { settings: { endpoint: 'vLLM' }, messages }],
    [
      'another role',
      {
        replayOf: 'm-0',
        settings: { endpoint: 'vLLM' },
        messages: [{ role: 'system', text: 'x' }],
      },
    ],
  ])('refuses a request with %s', async (_, body) => {
    expect((await request(app).post('/replay').send(body)).status).toBe(400);
  });
});

it("keeps each endpoint's own reasoning level on the copied conversation", async () => {
  const levels = { vLLM: 'reasoning_effort', anthropic: 'effort', google: 'thinkingLevel' };
  for (const [endpoint, key] of Object.entries(levels)) {
    const settings = { endpoint, model: 'a-model', [key]: 'high' };
    const { body } = await request(app)
      .post('/replay')
      .send({ replayOf: 'm-0', settings, messages });
    expect(await getConvo(userId, body.conversationId)).toMatchObject({ endpoint, [key]: 'high' });
  }
});

describe("the earlier turns' tool results", () => {
  const owner = new mongoose.Types.ObjectId().toString();
  const settings = { endpoint: 'vLLM', model: 'qwen' };
  const body = { title: 'Replay', replayOf: 'a-2', settings, messages, tools: true };
  const toolCall = {
    type: 'tool_call',
    tool_call: {
      id: 'call-1',
      name: 'web_search',
      args: '{"query":"x"}',
      output: 'Found it',
      auth: 'https://sign-in.example',
    },
  };
  const threadOf = async (conversationId) =>
    (await getMessages({ conversationId, user: userId })).sort((a, b) =>
      a.parentMessageId === b.messageId ? 1 : -1,
    );

  beforeAll(async () => {
    const row = (messageId, parentMessageId, isCreatedByUser, rest) => ({
      messageId,
      parentMessageId,
      isCreatedByUser,
      conversationId: 'c-theirs',
      user: owner,
      endpoint: 'vLLM',
      sender: isCreatedByUser ? 'User' : 'AI',
      ...rest,
    });
    await bulkSaveMessages([
      row('q-1', '00000000-0000-0000-0000-000000000000', true, {
        text: 'Search it',
        files: [{ file_id: 'theirs' }],
        quotes: ['An earlier excerpt'],
        reasoningOverride: { key: 'reasoning_effort', value: 'high' },
      }),
      row('a-1', 'q-1', false, {
        text: '',
        content: [
          { type: 'think', think: 'private thought' },
          toolCall,
          { type: 'text', text: 'Here it is' },
        ],
      }),
      row('a-1b', 'q-1', false, { text: 'Another branch' }),
      row('q-stopped', 'a-1', true, { text: 'Stopped early' }),
      row('a-stopped', 'q-stopped', false, {
        text: 'private thought',
        content: [{ type: 'think', think: 'private thought' }],
      }),
      row('q-2', 'a-stopped', true, {
        text: 'And again',
        files: [{ file_id: 'question' }],
        quotes: ['An excerpt'],
        manualSkills: ['summarize'],
      }),
      row('a-2', 'q-2', false, { text: 'Done' }),
    ]);
  });
  beforeEach(() => readTrace.mockReset().mockResolvedValue(traceOf()));

  it('counts what can be copied', async () => {
    const { body: source } = await request(app).get('/a-2/replay');
    expect(source).toMatchObject({ available: true, messages: 3, textMessages: 3, toolCalls: 1 });
    expect(source.picks).toEqual({
      quotes: ['An excerpt'],
      manualSkills: ['summarize'],
      reasoning: { key: 'reasoning_effort', value: 'high' },
    });
    const { body: gone } = await request(app).get('/unknown/replay');
    expect(gone).toMatchObject({ available: false, messages: 0, toolCalls: 0, picks: null });
  });

  it("copies the branch with its tool calls, and nothing else of the original's", async () => {
    const { body: created } = await request(app).post('/replay').send(body);
    expect(created).toMatchObject({ messages: 3, toolCalls: 1 });
    const [question, answer] = await threadOf(created.conversationId);
    expect(question.text).toBe('Search it');
    expect(question.quotes).toEqual(['An earlier excerpt']);
    expect(question.files ?? []).toEqual([]);
    expect(answer.text).toBe('Here it is');
    expect(answer.content).toEqual([
      {
        type: 'tool_call',
        tool_call: {
          id: 'call-1',
          name: 'web_search',
          args: '{"query":"x"}',
          output: 'Found it',
          type: 'tool_call',
          progress: 1,
        },
      },
      { type: 'text', text: 'Here it is' },
    ]);
    expect(await getMessages({ conversationId: 'c-theirs', user: owner })).toHaveLength(7);
  });

  it.each([
    ['nobody asked for the tools', { ...body, tools: false }],
    ['the conversation is gone', { ...body, replayOf: 'unknown' }],
  ])('copies only the text when %s', async (_, input) => {
    const { body: created } = await request(app).post('/replay').send(input);
    expect(created).toMatchObject({ messages: 3, toolCalls: 0 });
  });

  it('answers 404 once librechat.yaml turns the replay off', async () => {
    messageReplay = { enabled: false };
    readTrace.mockClear();
    expect((await request(app).get('/a-2/replay')).status).toBe(404);
    expect((await request(app).post('/replay').send(body)).status).toBe(404);
    expect(readTrace).not.toHaveBeenCalled();
    messageReplay = undefined;
  });

  it('reads nothing for someone who may not audit the message', async () => {
    readTrace.mockRejectedValue(new Error('refused'));
    const before = await mongoose.models.Conversation.countDocuments();
    expect((await request(app).get('/a-2/replay')).status).toBeGreaterThanOrEqual(400);
    expect((await request(app).post('/replay').send(body)).status).toBeGreaterThanOrEqual(400);
    expect(await mongoose.models.Conversation.countDocuments()).toBe(before);
  });

  describe('and their attachments', () => {
    const traced = traceOf(named('question'), named('question', 'theirs', 'deleted'));
    const stored = (file_id, rest) => ({
      file_id,
      user: owner,
      filename: `${file_id}.csv`,
      filepath: `/uploads/${owner}/${file_id}`,
      type: 'text/csv',
      bytes: 3,
      source: 'local',
      context: 'message_attachment',
      ...rest,
    });
    const withFiles = { ...body, files: true };
    const copiesOf = (filter = {}) => getFiles({ user: userId, ...filter });

    beforeAll(async () => {
      await createFile(stored('theirs', { text: 'kept text', embedded: true }), true);
      await createFile(stored('question', { llmDeliveryPath: 'none' }), true);
      await createFile(stored('broken'), true);
      await createFile(stored('huge', { bytes: 1000 }), true);
      await createFile(stored('stranger', { user: new mongoose.Types.ObjectId() }), true);
    });
    beforeEach(async () => {
      readTrace.mockResolvedValue(traced);
      saveBuffer.mockClear();
      await mongoose.models.File.deleteMany({ user: userId });
    });

    it('counts them, and names those that are gone', async () => {
      const { body: source } = await request(app).get('/a-2/replay');
      expect(source.files).toEqual({
        question: 1,
        earlier: 1,
        missing: { question: [], earlier: ['deleted.csv'] },
      });
    });

    it('copies each to the caller, back on the message it came with', async () => {
      const { body: created } = await request(app).post('/replay').send(withFiles);
      expect(created).toMatchObject({
        fileCount: 2,
        missingFiles: [],
        files: [{ filename: 'question.csv', llmDeliveryPath: 'none' }],
      });
      const [first] = await threadOf(created.conversationId);
      expect(first.files).toHaveLength(1);
      const [copy] = await getFiles({ file_id: first.files[0].file_id }, null, {});
      expect(copy).toMatchObject({ filename: 'theirs.csv', text: 'kept text', embedded: false });
      expect(String(copy.user)).toBe(userId);
      expect(saveBuffer.mock.calls.map(([{ buffer }]) => buffer.toString())).toEqual([
        'c,d',
        'a,b',
      ]);
      expect((await getFiles({ file_id: 'theirs' }))[0].filepath).toContain(owner);
    });

    it('keeps the deadline of a copy a saved conversation names', async () => {
      await request(app).post('/replay').send(withFiles);
      const copies = await copiesOf();
      expect(copies).toHaveLength(2);
      for (const { expiredAt, expiresAt } of copies) {
        const days = (expiredAt - Date.now()) / 86_400_000;
        expect(days).toBeGreaterThan(6.9);
        expect(days).toBeLessThanOrEqual(7);
        expect(expiresAt).toBeUndefined();
      }
    });

    it("copies only the question's when the conversation stays behind", async () => {
      const response = await request(app)
        .post('/replay')
        .send({ ...withFiles, messages: [], tools: false });
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ conversationId: null, fileCount: 1 });
      expect(await copiesOf()).toHaveLength(1);
    });

    it('copies none unless asked to', async () => {
      await request(app).post('/replay').send(body);
      expect(await copiesOf()).toHaveLength(0);
    });

    it('never copies a file the trace does not name', async () => {
      readTrace.mockResolvedValue(traceOf());
      const { body: created } = await request(app).post('/replay').send(withFiles);
      expect(created).toMatchObject({ fileCount: 0, files: [] });
    });

    it("leaves out another user's file and one past the size limit", async () => {
      readTrace.mockResolvedValue(traceOf(named('stranger', 'huge', 'question')));
      const { body: source } = await request(app).get('/a-2/replay');
      expect(source.files).toMatchObject({
        question: 1,
        missing: { question: ['stranger.csv', 'huge.csv'] },
      });
    });

    it('names a file whose bytes are gone, and copies the rest', async () => {
      readTrace.mockResolvedValue(traceOf(named('broken', 'question')));
      const { body: created } = await request(app).post('/replay').send(withFiles);
      expect(created).toMatchObject({ fileCount: 1, missingFiles: ['broken.csv'] });
    });

    it("gives an image's copy a path without the user's file name", async () => {
      await createFile(
        stored('picture', { type: 'image/png', filepath: '/images/x/question', width: 4 }),
        true,
      );
      readTrace.mockResolvedValue(traceOf(named('picture')));
      const { body: created } = await request(app).post('/replay').send(withFiles);
      expect(created.files[0]).toMatchObject({ type: 'image/png', width: 4 });
      expect(created.files[0].filepath).toMatch(/^\/images\/[^/]+\/[0-9a-f-]{36}$/);
    });
  });

  it('creates no empty conversation when dropping tool calls leaves no earlier messages', async () => {
    const emptyConvo = 'convo-tool-only';
    await bulkSaveMessages([
      {
        conversationId: emptyConvo,
        messageId: 't-only-1',
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        user: owner,
        sender: 'AI',
        isCreatedByUser: false,
        text: '',
        content: [{ type: 'tool_call', tool_call: { id: 'c1', name: 'search', output: 'ok' } }],
      },
      {
        conversationId: emptyConvo,
        messageId: 't-only-q',
        parentMessageId: 't-only-1',
        user: owner,
        sender: 'User',
        isCreatedByUser: true,
        text: 'Now?',
      },
      {
        conversationId: emptyConvo,
        messageId: 't-only-a',
        parentMessageId: 't-only-q',
        user: owner,
        sender: 'AI',
        isCreatedByUser: false,
        text: 'Done',
      },
    ]);
    const response = await request(app)
      .post('/replay')
      .send({
        ...body,
        replayOf: 't-only-a',
        tools: false,
        messages: [{ role: 'assistant', text: 'fallback' }],
      });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ conversationId: null, messages: 0, toolCalls: 0 });
  });

  it('counts a file-only earlier user message in both describe and create', async () => {
    const fileConvo = 'convo-file-only';
    await createFile({
      file_id: 'file-only-1',
      user: owner,
      filename: 'only.csv',
      filepath: '/uploads/owner/theirs',
      type: 'text/csv',
      bytes: 3,
      source: 'local',
    });
    await bulkSaveMessages([
      {
        conversationId: fileConvo,
        messageId: 'fo-1',
        parentMessageId: '00000000-0000-0000-0000-000000000000',
        user: owner,
        sender: 'User',
        isCreatedByUser: true,
        text: '',
        files: [
          {
            file_id: 'file-only-1',
            filename: 'only.csv',
            type: 'text/csv',
            filepath: '/uploads/owner/theirs',
          },
        ],
      },
      {
        conversationId: fileConvo,
        messageId: 'fo-q',
        parentMessageId: 'fo-1',
        user: owner,
        sender: 'User',
        isCreatedByUser: true,
        text: 'Summarize it',
      },
      {
        conversationId: fileConvo,
        messageId: 'fo-a',
        parentMessageId: 'fo-q',
        user: owner,
        sender: 'AI',
        isCreatedByUser: false,
        text: 'Summary',
      },
    ]);
    readTrace.mockResolvedValueOnce(
      traceOf([], [{ file_id: 'file-only-1', filename: 'only.csv' }]),
    );
    const preview = await request(app).get('/fo-a/replay');
    expect(preview.status).toBe(200);
    expect(preview.body.messages).toBe(1);

    readTrace.mockResolvedValueOnce(
      traceOf([], [{ file_id: 'file-only-1', filename: 'only.csv' }]),
    );
    const created = await request(app)
      .post('/replay')
      .send({
        ...body,
        replayOf: 'fo-a',
        files: true,
        messages: [{ role: 'user', text: 'fallback' }],
      });
    expect(created.status).toBe(201);
    expect(created.body.messages).toBe(1);
    expect(created.body.fileCount).toBe(1);
  });
});
