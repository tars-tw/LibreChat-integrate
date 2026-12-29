jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('./outbox', () => ({ deferTarsWrite: jest.fn(async () => true) }));

import { logger } from '@librechat/data-schemas';
import {
  withTarsMessageDeletion,
  deliverTarsMessageDeletion,
  markTarsConversationsDeleted,
} from './deletion';
import { deferTarsWrite } from './outbox';
import type { DeletedMessageScope } from './deletion';

const buildResponse = (status: number, body: unknown = {}): Response =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

const flush = () => new Promise((resolve) => setImmediate(resolve));

const scope = { user: 'lc-user', conversationId: 'lc-c1', messageId: 'q-1' };
const question = { messageId: 'q-1', isCreatedByUser: true };
const answer = { messageId: 'a-1', isCreatedByUser: false };

const env = { ...process.env };
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

const deps = {
  getConvo: jest.fn(async () => ({ tarsConversationId: 'tars-c1' }) as object | null),
  getMessages: jest.fn(async () => [question, answer]),
};
const remove = jest.fn<Promise<string | undefined>, [DeletedMessageScope, (() => Promise<void>)?]>(
  async () => undefined,
);

const sentPaths = () => fetchMock.mock.calls.map(([url]) => new URL(url).pathname);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.TARS_AUTH_URL = 'http://tars.test';
  process.env.TARS_JWT_SECRET = 'secret';
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockResolvedValue(buildResponse(200));
});

afterAll(() => {
  process.env = env;
});

describe('withTarsMessageDeletion', () => {
  it('marks a deleted answer under its own id, as the user who owns it', async () => {
    deps.getMessages.mockResolvedValueOnce([answer]);

    await withTarsMessageDeletion(deps, '42', remove)({ ...scope, messageId: 'a-1' });
    await flush();

    expect(sentPaths()).toEqual(['/api/message/delete_message/a-1']);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('DELETE');
    expect(init.headers).toMatchObject({ Authorization: expect.stringMatching(/^Bearer /) });
  });

  it('marks every answer of a deleted question, regenerated ones included', async () => {
    deps.getMessages.mockResolvedValueOnce([
      question,
      answer,
      { messageId: 'a-2', isCreatedByUser: false },
    ]);

    await withTarsMessageDeletion(deps, '42', remove)(scope);
    await flush();

    expect(sentPaths()).toEqual([
      '/api/message/delete_message/a-1',
      '/api/message/delete_message/a-2',
    ]);
  });

  it('leaves what follows a deleted answer alone', async () => {
    deps.getMessages.mockResolvedValueOnce([
      answer,
      { messageId: 'q-2', isCreatedByUser: true },
      { messageId: 'a-3', isCreatedByUser: false },
    ]);

    await withTarsMessageDeletion(deps, '42', remove)({ ...scope, messageId: 'a-1' });
    await flush();

    expect(sentPaths()).toEqual(['/api/message/delete_message/a-1']);
  });

  it('looks the answers up before the deletion moves them', async () => {
    const order: string[] = [];
    deps.getMessages.mockImplementationOnce(async () => {
      order.push('find');
      return [question, answer];
    });
    remove.mockImplementationOnce(async () => {
      order.push('remove');
      return undefined;
    });
    const fence = async () => undefined;

    await withTarsMessageDeletion(deps, '42', remove)(scope, fence);

    expect(order).toEqual(['find', 'remove']);
    expect(remove).toHaveBeenCalledWith(scope, fence);
  });

  it('marks nothing when the deletion is refused or fails', async () => {
    remove.mockResolvedValueOnce('conversation_busy');
    await expect(withTarsMessageDeletion(deps, '42', remove)(scope)).resolves.toBe(
      'conversation_busy',
    );
    remove.mockRejectedValueOnce(new Error('db'));
    await expect(withTarsMessageDeletion(deps, '42', remove)(scope)).rejects.toThrow('db');
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips a conversation pwc_tars never got', async () => {
    deps.getConvo.mockResolvedValueOnce({ tarsConversationId: null });

    await withTarsMessageDeletion(deps, '42', remove)(scope);
    await flush();

    expect(remove).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still deletes when the pwc_tars rows cannot be looked up', async () => {
    deps.getConvo.mockRejectedValueOnce(new Error('db'));

    await expect(withTarsMessageDeletion(deps, '42', remove)(scope)).resolves.toBeUndefined();

    expect(remove).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('does not make the user wait for pwc_tars', async () => {
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));

    await expect(withTarsMessageDeletion(deps, '42', remove)(scope)).resolves.toBeUndefined();
  });

  it('keeps a failed mark for a retry, and logs one that cannot be kept', async () => {
    fetchMock.mockResolvedValue(buildResponse(503));

    await withTarsMessageDeletion(deps, '42', remove)(scope);
    await flush();
    expect(deferTarsWrite).toHaveBeenCalledWith(
      'message_deletion',
      { tarsId: '42', messageId: 'a-1' },
      expect.objectContaining({ status: 503 }),
    );

    jest.mocked(logger.error).mockClear();
    jest.mocked(deferTarsWrite).mockResolvedValueOnce(false);
    await withTarsMessageDeletion(deps, '42', remove)(scope);
    await flush();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('[tarsDeletion]'),
      expect.anything(),
    );
  });

  it.each([
    ['an account without a pwc_tars id', undefined, 'http://tars.test'],
    ['a server without pwc_tars', '42', ''],
  ])('deletes as before for %s', (_name, tarsId, url) => {
    process.env.TARS_AUTH_URL = url;

    expect(withTarsMessageDeletion(deps, tarsId, remove)).toBe(remove);
  });
});

describe('deliverTarsMessageDeletion', () => {
  const deletion = { tarsId: '42', messageId: 'a/1' };

  it('is done when pwc_tars has no such row left', async () => {
    fetchMock.mockResolvedValueOnce(buildResponse(404));

    await expect(deliverTarsMessageDeletion(deletion)).resolves.toBeUndefined();
    expect(sentPaths()).toEqual(['/api/message/delete_message/a%2F1']);
  });

  it('throws on anything else, so it is tried again', async () => {
    fetchMock.mockResolvedValueOnce(buildResponse(500));

    await expect(deliverTarsMessageDeletion(deletion)).rejects.toMatchObject({ status: 500 });
  });
});

describe('markTarsConversationsDeleted', () => {
  it('marks them in one call', async () => {
    await markTarsConversationsDeleted('42', ['tc-1', 'tc-2']);

    expect(sentPaths()).toEqual(['/api/conversation/delete_conversations']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
      user_id: '42',
      conversation_ids: ['tc-1', 'tc-2'],
    });
    expect(deferTarsWrite).not.toHaveBeenCalled();
  });

  it('keeps a failed mark for a retry, and logs one that cannot be kept', async () => {
    fetchMock.mockResolvedValue(buildResponse(503));

    await markTarsConversationsDeleted('42', ['tc-1']);
    expect(deferTarsWrite).toHaveBeenCalledWith(
      'conversation_deletion',
      { tarsId: '42', conversationIds: ['tc-1'] },
      expect.objectContaining({ status: 503 }),
    );

    jest.mocked(logger.error).mockClear();
    jest.mocked(deferTarsWrite).mockResolvedValueOnce(false);
    await markTarsConversationsDeleted('42', ['tc-1']);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('[tarsDeletion]'),
      expect.anything(),
    );
  });
});
