import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { EToolResources, FileContext, FileSources } from 'librechat-data-provider';
import { createFileMethods } from './file';
import { createModels } from '~/models';

jest.setTimeout(60_000);

let server: MongoMemoryServer;
let instance: mongoose.Mongoose;
let fileMethods: ReturnType<typeof createFileMethods>;
let File: mongoose.Model<unknown>;
let Agent: mongoose.Model<unknown>;
let Conversation: mongoose.Model<unknown>;

const user = new mongoose.Types.ObjectId();
const userId = user.toString();
const stranger = new mongoose.Types.ObjectId().toString();

let clock = Date.parse('2026-12-01T00:00:00.000Z');
const file = (file_id: string, filename: string, extra: Record<string, unknown> = {}) => {
  clock += 1000;
  return {
    user,
    file_id,
    filename,
    filepath: `/uploads/${file_id}`,
    bytes: 10,
    type: 'application/octet-stream',
    source: FileSources.local,
    object: 'file',
    usage: 0,
    embedded: false,
    tenantId: null,
    trashedAt: null,
    updatedAt: new Date(clock),
    createdAt: new Date(clock),
    ...extra,
  };
};

const ids = (files: Array<{ file_id: string }>) => files.map((f) => f.file_id).sort();

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  instance = new mongoose.Mongoose();
  await instance.connect(server.getUri());
  const models = createModels(instance as unknown as typeof mongoose);
  Object.assign(instance.models, models);
  File = instance.models.File as mongoose.Model<unknown>;
  Agent = instance.models.Agent as mongoose.Model<unknown>;
  Conversation = instance.models.Conversation as mongoose.Model<unknown>;
  fileMethods = createFileMethods(instance as unknown as typeof mongoose);
});

afterAll(async () => {
  await instance?.disconnect();
  await server?.stop();
});

beforeEach(async () => {
  await Promise.all([
    File.collection.deleteMany({}),
    Agent.collection.deleteMany({}),
    Conversation.collection.deleteMany({}),
  ]);
  await File.collection.insertMany([
    file('upload-xlsx', 'sap.xlsx', { context: FileContext.message_attachment }),
    file('upload-py', 'mine.py', { context: FileContext.message_attachment }),
    file('agent-pdf', 'manual.pdf', { context: FileContext.agents, type: 'application/pdf' }),
    file('legacy', 'old.docx'),
    file('deck', 'deck.pptx', { context: FileContext.execute_code }),
    file('script', 'build_deck.py', { context: FileContext.execute_code }),
    file('dump', 'insights.JSON', { context: FileContext.execute_code }),
    file('page', 'dashboard.html', { context: FileContext.execute_code, type: 'text/html' }),
    file('image', 'chart', { context: FileContext.image_generation, type: 'image/png' }),
  ]);
});

describe('listFilesPage library filters', () => {
  const page = (options: Record<string, unknown> = {}) =>
    fileMethods.listFilesPage({ userId, limit: 50, ...options });

  it('splits uploads from generated files, unknown contexts counting as uploads', async () => {
    const uploaded = await page({ origin: 'uploaded' });
    expect(ids(uploaded.files)).toEqual(['agent-pdf', 'legacy', 'upload-py', 'upload-xlsx']);
    const generated = await page({ origin: 'generated' });
    expect(ids(generated.files)).toEqual(['deck', 'dump', 'image', 'page', 'script']);
    expect(generated.total).toBe(5);
  });

  it('hides generated intermediates only, counting what it hid on the first page', async () => {
    const result = await page({ hideIntermediate: true });
    expect(ids(result.files)).toEqual(
      ['agent-pdf', 'deck', 'image', 'legacy', 'page', 'upload-py', 'upload-xlsx'].sort(),
    );
    expect(result.hiddenIntermediate).toBe(2);
    expect(result.total).toBe(7);

    const next = await page({ hideIntermediate: true, cursor: undefined, includeTotal: false });
    expect(next.hiddenIntermediate).toBeUndefined();
  });

  it('honors a configured extension list and the other filters in the hidden count', async () => {
    const result = await page({
      origin: 'generated',
      hideIntermediate: true,
      intermediateExtensions: ['.HTML'],
    });
    expect(ids(result.files)).toEqual(['deck', 'dump', 'image', 'script']);
    expect(result.hiddenIntermediate).toBe(1);

    const searched = await page({ hideIntermediate: true, search: 'deck' });
    expect(ids(searched.files)).toEqual(['deck']);
    expect(searched.hiddenIntermediate).toBe(1);
  });

  it('filters by type group from the extension or the mime type', async () => {
    expect(ids((await page({ type: 'presentation' })).files)).toEqual(['deck']);
    expect(ids((await page({ type: 'spreadsheet' })).files)).toEqual(['upload-xlsx']);
    expect(ids((await page({ type: 'image' })).files)).toEqual(['image']);
    expect(ids((await page({ type: 'document' })).files)).toEqual(['agent-pdf', 'legacy', 'page']);
  });

  it('applies the filters on the file name sort path as well', async () => {
    const result = await page({ origin: 'generated', hideIntermediate: true, sortBy: 'filename' });
    expect(result.files.map((f) => f.file_id)).toEqual(['deck', 'page', 'image']);
  });
});

describe('listCatalogFiles library views', () => {
  const catalog = (options: Record<string, unknown>) =>
    fileMethods.listCatalogFiles({ userId, limit: 50, search: '', view: 'all', ...options });

  it('serves uploaded and generated views and hides intermediates on request', async () => {
    expect(ids((await catalog({ view: 'uploaded' })).files)).toEqual([
      'agent-pdf',
      'legacy',
      'upload-py',
      'upload-xlsx',
    ]);
    const generated = await catalog({ view: 'generated', hideIntermediate: true });
    expect(ids(generated.files)).toEqual(['deck', 'image', 'page']);
    expect(generated.hiddenIntermediate).toBe(2);
  });

  it('counts hidden files on the first page only and keeps paging', async () => {
    const first = await catalog({ view: 'generated', hideIntermediate: true, limit: 2 });
    expect(first.files.map((f) => f.file_id)).toEqual(['image', 'page']);
    expect(first.hiddenIntermediate).toBe(2);
    const [time, id] = (first.nextCursor ?? '').split('.');
    const second = await catalog({
      view: 'generated',
      hideIntermediate: true,
      limit: 2,
      before: { time: Number(time), id },
    });
    expect(second.files.map((f) => f.file_id)).toEqual(['deck']);
    expect(second.hiddenIntermediate).toBeUndefined();
  });
});

describe('getFileAgents', () => {
  beforeEach(async () => {
    await Agent.collection.insertMany([
      { id: 'agent_recorded', name: '報表助理' },
      { id: 'agent_convo', name: '戰情室助理' },
      {
        id: 'agent_holder',
        name: '手冊助理',
        tool_resources: { [EToolResources.file_search]: { file_ids: ['agent-pdf'] } },
      },
    ]);
    await Conversation.collection.insertMany([
      { conversationId: 'c-agent', user: userId, agent_id: 'agent_convo' },
      { conversationId: 'c-general', user: userId, agent_id: 'ephemeral' },
      { conversationId: 'c-foreign', user: stranger, agent_id: 'agent_recorded' },
    ]);
  });

  it('names the recorded, conversation and resource-holding agents', async () => {
    const agents = await fileMethods.getFileAgents({
      userId,
      files: [
        { file_id: 'upload-xlsx', context: 'message_attachment', agent_id: 'agent_recorded' },
        { file_id: 'deck', context: 'execute_code', conversationId: 'c-agent' },
        { file_id: 'agent-pdf', context: 'agents' },
      ],
    });
    expect(agents).toEqual({
      'upload-xlsx': { id: 'agent_recorded', name: '報表助理' },
      deck: { id: 'agent_convo', name: '戰情室助理' },
      'agent-pdf': { id: 'agent_holder', name: '手冊助理' },
    });
  });

  it('names nothing for ephemeral chats, other users, deleted agents or plain uploads', async () => {
    const agents = await fileMethods.getFileAgents({
      userId,
      files: [
        { file_id: 'a', context: 'execute_code', conversationId: 'c-general' },
        { file_id: 'b', context: 'execute_code', conversationId: 'c-foreign' },
        { file_id: 'c', context: 'message_attachment', agent_id: 'agent_deleted' },
        { file_id: 'd', context: 'message_attachment', agent_id: 'ephemeral' },
        { file_id: 'e', context: 'message_attachment' },
      ],
    });
    expect(agents).toEqual({});
  });
});
