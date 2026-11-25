jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('./sysconfig', () => ({ getTarsSysConfigValue: jest.fn(async () => undefined) }));

import { createHash } from 'crypto';
import { mkdtempSync, promises as fs, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { resolveUploadErrorMessage } from '~/utils/files';
import { getTarsSysConfigValue } from './sysconfig';
import {
  UPLOAD_ARCHIVE_FAILED_MESSAGE,
  UPLOAD_ARCHIVE_INDEX_FILE,
  UploadArchiveError,
  archiveAgentChatUpload,
  archiveUpload,
  linkAgentChatAttachments,
  parseUploadArchiveRules,
  toSafeSegment,
} from './uploadArchive';

const AGENT = 'agent_6KunsC8hH2sZm3QDAi8S2';
/** 16:30:12 UTC is 00:30:12 the next day in Taipei, so the folder date must follow Taipei. */
const NOW = new Date('2026-11-24T16:30:12Z');

let workDir: string;
let root: string;
let source: string;

beforeEach(() => {
  workDir = mkdtempSync(path.join(os.tmpdir(), 'upload-archive-'));
  root = path.join(workDir, 'archive');
  source = path.join(workDir, 'upload.tmp');
  writeFileSync(source, 'attached file');
  jest.mocked(getTarsSysConfigValue).mockReset();
  delete process.env.UPLOAD_ARCHIVE_TIME_ZONE;
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const readIndex = async (userFolder: string) =>
  (await fs.readFile(path.join(root, userFolder, UPLOAD_ARCHIVE_INDEX_FILE), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

describe('parseUploadArchiveRules', () => {
  it('reads agent=path lines and reports the ones it cannot use', () => {
    const { folders, problems } = parseUploadArchiveRules(
      [
        '# audit',
        `${AGENT}=/mnt/archive/one/`,
        'agent_b＝/mnt/archive/two',
        '',
        'no separator here',
        'agent_c=relative/path',
        'agent_d=/etc/passwd-dir',
        'bad id!=/mnt/x',
        `${AGENT}=/mnt/second`,
      ].join('\n'),
    );
    expect(Object.fromEntries(folders)).toEqual({
      [AGENT]: '/mnt/archive/one',
      agent_b: '/mnt/archive/two',
    });
    expect(problems).toHaveLength(5);
  });

  it.each([undefined, '', '  ', 'DEFAULT', 'default'])('archives nothing for %p', (value) => {
    expect(parseUploadArchiveRules(value).folders.size).toBe(0);
  });
});

describe('toSafeSegment', () => {
  it.each([
    ['../../etc', '_.._etc'],
    ['.env', 'env'],
    ['a/b\\c:d', 'a_b_c_d'],
    ['..', 'fallback'],
    ['', 'fallback'],
    ['報告 2026-11.pdf', '報告 2026-11.pdf'],
  ])('%p becomes %p', (input, expected) => {
    expect(toSafeSegment(input, 'fallback')).toBe(expected);
  });

  it('keeps the extension when it shortens a long name', () => {
    const result = toSafeSegment(`${'發'.repeat(120)}.pdf`, 'fallback');
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(200);
    expect(result.endsWith('.pdf')).toBe(true);
  });
});

describe('archiveUpload', () => {
  const input = () => ({
    root,
    sourcePath: source,
    originalName: '報告.pdf',
    userFolder: 'e12345',
    fileId: 'f1e2d3c4-0000-4000-8000-000000000000',
    agentId: AGENT,
    conversationId: 'conv-1',
    librechatUserId: 'lc-1',
    tarsUserId: '42',
    mimeType: 'application/pdf',
    now: NOW,
  });

  it('copies the file under user/date and records it in the hidden index', async () => {
    await fs.mkdir(root);
    const archived = await archiveUpload(input());

    expect(archived.relativePath).toBe('e12345/2026-11-25/003012_報告.pdf');
    expect(await fs.readFile(archived.storedPath, 'utf8')).toBe('attached file');
    // A copy, not a link: the local-folder node skips multi-link files
    expect((await fs.stat(archived.storedPath)).nlink).toBe(1);
    expect(await fs.readFile(source, 'utf8')).toBe('attached file');

    const [entry] = await readIndex('e12345');
    expect(entry).toMatchObject({
      path: 'e12345/2026-11-25/003012_報告.pdf',
      original_name: '報告.pdf',
      size: 13,
      sha256: sha256('attached file'),
      agent_id: AGENT,
      conversation_id: 'conv-1',
      tars_login: 'e12345',
      tars_user_id: '42',
      librechat_user_id: 'lc-1',
      archived_at: NOW.toISOString(),
    });
  });

  it('never overwrites a same-named upload in the same second', async () => {
    await fs.mkdir(root);
    const first = await archiveUpload(input());
    writeFileSync(source, 'second version');
    const second = await archiveUpload({ ...input(), fileId: 'abcdef12-9999' });

    expect(second.relativePath).toBe('e12345/2026-11-25/003012_abcdef12_報告.pdf');
    expect(await fs.readFile(first.storedPath, 'utf8')).toBe('attached file');
    expect(await readIndex('e12345')).toHaveLength(2);
  });

  it('refuses a missing root instead of creating it', async () => {
    await expect(archiveUpload(input())).rejects.toThrow(/does not exist/);
    await expect(fs.stat(root)).rejects.toThrow();
  });

  it('refuses a user folder that a symlink points outside the root', async () => {
    await fs.mkdir(root);
    const outside = path.join(workDir, 'outside');
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(root, 'e12345'));

    await expect(archiveUpload(input())).rejects.toThrow(/outside/);
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it('refuses an index that was replaced by a symlink and removes the copy', async () => {
    await fs.mkdir(path.join(root, 'e12345'), { recursive: true });
    const outside = path.join(workDir, 'elsewhere.jsonl');
    writeFileSync(outside, '');
    await fs.symlink(outside, path.join(root, 'e12345', UPLOAD_ARCHIVE_INDEX_FILE));

    await expect(archiveUpload(input())).rejects.toThrow();
    expect(await fs.readFile(outside, 'utf8')).toBe('');
    expect(await fs.readdir(path.join(root, 'e12345', '2026-11-25'))).toEqual([]);
  });

  it('keeps hostile names inside the root', async () => {
    await fs.mkdir(root);
    const archived = await archiveUpload({
      ...input(),
      userFolder: '../escape',
      originalName: '../../.bashrc',
    });
    expect(archived.storedPath.startsWith(`${await fs.realpath(root)}${path.sep}`)).toBe(true);
    expect(archived.relativePath).toBe('_escape/2026-11-25/003012__.._.bashrc');
  });
});

describe('archiveAgentChatUpload', () => {
  const req = (user: Record<string, unknown> = {}) => ({
    user: { id: 'lc-1', username: 'e12345', tarsId: '42', ...user },
    file: { path: source, originalname: 'receipt.jpg', mimetype: 'image/jpeg' },
    file_id: 'file-1',
  });
  const chatAttachment = { agent_id: AGENT, message_file: 'true', conversationId: 'conv-9' };

  it('ignores uploads that are not chat attachments without reading the rules', async () => {
    const result = await archiveAgentChatUpload({
      req: req(),
      metadata: { agent_id: AGENT, message_file: 'false' },
    });
    expect(result).toBeNull();
    expect(getTarsSysConfigValue).not.toHaveBeenCalled();
  });

  it('ignores agents that are not listed', async () => {
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`agent_other=${root}`);
    expect(await archiveAgentChatUpload({ req: req(), metadata: chatAttachment })).toBeNull();
  });

  it("archives a listed agent's attachment under the TARS login", async () => {
    await fs.mkdir(root);
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);

    const archived = await archiveAgentChatUpload({ req: req(), metadata: chatAttachment });

    expect(archived?.relativePath).toMatch(/^e12345\/\d{4}-\d{2}-\d{2}\/\d{6}_receipt\.jpg$/);
    const [entry] = await readIndex('e12345');
    expect(entry).toMatchObject({ conversation_id: 'conv-9', file_id: 'file-1' });
  });

  it('files an account without a TARS login under its LibreChat id', async () => {
    await fs.mkdir(root);
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);

    const archived = await archiveAgentChatUpload({
      req: req({ tarsId: undefined }),
      metadata: chatAttachment,
    });
    expect(archived?.relativePath.startsWith('librechat-lc-1/')).toBe(true);
  });

  it('stops the upload with a message the route shows even when redacting', async () => {
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`); // root not created

    const failure = archiveAgentChatUpload({ req: req(), metadata: chatAttachment });
    await expect(failure).rejects.toBeInstanceOf(UploadArchiveError);
    const error = (await failure.catch((e: unknown) => e)) as Error;
    expect(error.message).toBe(UPLOAD_ARCHIVE_FAILED_MESSAGE);
    expect(resolveUploadErrorMessage(error, 'Error processing file', true)).toBe(
      '這個助手的附件必須歸檔，但歸檔失敗，請聯絡管理員。',
    );
    expect(resolveUploadErrorMessage(error, 'Error processing file', false)).toBe(
      UPLOAD_ARCHIVE_FAILED_MESSAGE,
    );
  });
});

describe('linkAgentChatAttachments', () => {
  const user = { id: 'lc-1', username: 'e12345', tarsId: '42' };
  const turn = {
    user,
    agentId: AGENT,
    conversationId: 'conv-new-1',
    messageId: 'msg-1',
    files: [
      { file_id: 'file-1' },
      { file_id: 'file-1' },
      { file_id: 'file-2' },
      { file_id: '../x' },
      null,
    ],
    now: NOW,
  };

  it('gives a first-turn upload its conversation, joined on file_id', async () => {
    await fs.mkdir(root);
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);
    await archiveUpload({
      root,
      sourcePath: source,
      originalName: 'receipt.jpg',
      userFolder: 'e12345',
      fileId: 'file-1',
      agentId: AGENT,
      conversationId: null,
      librechatUserId: 'lc-1',
      now: NOW,
    });

    expect(await linkAgentChatAttachments(turn)).toBe(2);

    const lines = await readIndex('e12345');
    expect(lines.map((line) => line.event)).toEqual(['archived', 'sent', 'sent']);
    expect(lines[0].conversation_id).toBeNull();
    expect(lines.slice(1)).toEqual([
      {
        event: 'sent',
        linked_at: NOW.toISOString(),
        file_id: 'file-1',
        conversation_id: 'conv-new-1',
        message_id: 'msg-1',
        agent_id: AGENT,
      },
      expect.objectContaining({ file_id: 'file-2', conversation_id: 'conv-new-1' }),
    ]);
  });

  it('writes nothing for an unlisted agent, a bad conversation id or no files', async () => {
    await fs.mkdir(path.join(root, 'e12345'), { recursive: true });
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`agent_other=${root}`);
    expect(await linkAgentChatAttachments(turn)).toBe(0);

    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);
    expect(await linkAgentChatAttachments({ ...turn, conversationId: '../conv' })).toBe(0);
    expect(await linkAgentChatAttachments({ ...turn, files: [] })).toBe(0);
    expect(await linkAgentChatAttachments({ ...turn, agentId: null })).toBe(0);
    await expect(fs.readdir(path.join(root, 'e12345'))).resolves.toEqual([]);
  });

  it('creates nothing for a user with no archived files', async () => {
    await fs.mkdir(root);
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);
    expect(await linkAgentChatAttachments(turn)).toBe(0);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('never throws, and leaves a symlinked index target alone', async () => {
    await fs.mkdir(path.join(root, 'e12345'), { recursive: true });
    const outside = path.join(workDir, 'elsewhere.jsonl');
    writeFileSync(outside, '');
    await fs.symlink(outside, path.join(root, 'e12345', UPLOAD_ARCHIVE_INDEX_FILE));
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);

    await expect(linkAgentChatAttachments(turn)).resolves.toBe(0);
    expect(await fs.readFile(outside, 'utf8')).toBe('');
  });

  it('never throws when the archive root is gone', async () => {
    jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);
    await expect(linkAgentChatAttachments(turn)).resolves.toBe(0);
  });
});
