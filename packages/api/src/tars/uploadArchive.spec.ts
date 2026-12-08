jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('./sysconfig', () => ({
  getTarsSysConfigValue: jest.fn(async () => undefined),
  isTarsSysConfigLoaded: jest.fn(() => true),
}));

import { createHash } from 'crypto';
import { mkdtempSync, promises as fs, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { resolveUploadErrorMessage } from '~/utils/files';
import { getTarsSysConfigValue, isTarsSysConfigLoaded } from './sysconfig';
import {
  UPLOAD_ARCHIVE_FAILED_MESSAGE,
  UPLOAD_ARCHIVE_INDEX_FILE,
  UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE,
  UPLOAD_ARCHIVE_SETTINGS_UNAVAILABLE_MESSAGE,
  UploadArchiveError,
  archiveAgentChatUpload,
  archiveAgentTurnAttachments,
  getStagingMaxAgeMs,
  getStagingSweepIntervalMs,
  parseUploadArchiveRules,
  stageUpload,
  startUploadArchiveStagingSweep,
  sweepUploadArchiveStaging,
  toSafeSegment,
} from './uploadArchive';

const AGENT = 'agent_6KunsC8hH2sZm3QDAi8S2';
/** 16:30:12 UTC is 00:30:12 the next day in Taipei, so the file name must follow Taipei. */
const NOW = new Date('2026-11-24T16:30:12Z');
const FILE_1 = 'f1e2d3c4-0000-4000-8000-000000000001';
const FILE_2 = 'a9b8c7d6-0000-4000-8000-000000000002';
const CONV = '4661d0be-7bb8-5297-bd74-2b6fa155778f';
const USER = { id: 'lc-1', username: 'e12345', tarsId: '42' };

let workDir: string;
let root: string;
let source: string;

beforeEach(() => {
  workDir = mkdtempSync(path.join(os.tmpdir(), 'upload-archive-'));
  root = path.join(workDir, 'archive');
  source = path.join(workDir, 'upload.tmp');
  writeFileSync(source, 'attached file');
  jest.mocked(getTarsSysConfigValue).mockReset();
  jest.mocked(isTarsSysConfigLoaded).mockReset().mockReturnValue(true);
  delete process.env.UPLOAD_ARCHIVE_TIME_ZONE;
  delete process.env.UPLOAD_ARCHIVE_STAGING_MAX_AGE_DAYS;
  delete process.env.UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS;
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const readLines = async (file: string) =>
  (await fs.readFile(file, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

const listRules = () => jest.mocked(getTarsSysConfigValue).mockResolvedValue(`${AGENT}=${root}`);

const stage = (fileId = FILE_1, overrides: Partial<Parameters<typeof stageUpload>[0]> = {}) =>
  stageUpload({
    root,
    sourcePath: source,
    originalName: '報告.pdf',
    userFolder: 'e12345',
    fileId,
    agentId: AGENT,
    conversationId: null,
    librechatUserId: 'lc-1',
    tarsUserId: '42',
    mimeType: 'application/pdf',
    now: NOW,
    ...overrides,
  });

const sendTurn = (files: Array<{ file_id: string; filename?: string }>, extra = {}) =>
  archiveAgentTurnAttachments({
    user: USER,
    agentId: AGENT,
    conversationId: CONV,
    messageId: 'msg-1',
    files,
    now: new Date('2026-11-25T02:00:00Z'),
    ...extra,
  });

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

describe('stageUpload', () => {
  it('keeps the original bytes and a sidecar in the hidden staging folder', async () => {
    await fs.mkdir(root);
    const staged = await stage();

    expect(staged.stagedPath).toBe(path.join(await fs.realpath(root), '.staging', FILE_1));
    expect(await fs.readFile(staged.stagedPath, 'utf8')).toBe('attached file');
    expect(await fs.readFile(source, 'utf8')).toBe('attached file');
    const sidecar = JSON.parse(await fs.readFile(`${staged.stagedPath}.json`, 'utf8'));
    expect(sidecar).toMatchObject({
      staged_at: NOW.toISOString(),
      original_name: '報告.pdf',
      size: 13,
      sha256: sha256('attached file'),
      agent_id: AGENT,
      file_id: FILE_1,
      tars_login: 'e12345',
      librechat_user_id: 'lc-1',
    });
  });

  it('refuses a missing root instead of creating it', async () => {
    await expect(stage()).rejects.toThrow('does not exist');
    await expect(fs.stat(root)).rejects.toThrow();
  });

  it('refuses a staging folder that a symlink points outside the root', async () => {
    const outside = path.join(workDir, 'outside');
    await fs.mkdir(root);
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(root, '.staging'));
    await expect(stage()).rejects.toThrow('outside');
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it('refuses a file id that could climb out of staging', async () => {
    await fs.mkdir(root);
    await expect(stage('../escape')).rejects.toThrow('file id');
  });

  it('never replaces an earlier staged upload with the same id', async () => {
    await fs.mkdir(root);
    await stage();
    await expect(stage()).rejects.toThrow();
  });
});

describe('archiveAgentChatUpload', () => {
  const req = (user: { id: string; username?: string; tarsId?: string | null } = USER) => ({
    user,
    file: { path: source, originalname: '報告.pdf', mimetype: 'application/pdf' },
    file_id: FILE_1,
  });
  const chatAttachment = { agent_id: AGENT, message_file: 'true', conversationId: null };

  it('ignores uploads that are not chat attachments without reading the rules', async () => {
    const result = await archiveAgentChatUpload({
      req: req(),
      metadata: { agent_id: AGENT, message_file: false },
    });
    expect(result).toBeNull();
    expect(getTarsSysConfigValue).not.toHaveBeenCalled();
  });

  it('ignores agents that are not listed', async () => {
    jest.mocked(getTarsSysConfigValue).mockResolvedValue('agent_other=/mnt/x');
    expect(await archiveAgentChatUpload({ req: req(), metadata: chatAttachment })).toBeNull();
  });

  it("stages a listed agent's attachment", async () => {
    await fs.mkdir(root);
    listRules();
    const staged = await archiveAgentChatUpload({ req: req(), metadata: chatAttachment });
    expect(staged?.sha256).toBe(sha256('attached file'));
    expect(await fs.readdir(path.join(root, '.staging'))).toEqual(
      [FILE_1, `${FILE_1}.json`].sort(),
    );
  });

  it('records an account without a TARS login under its LibreChat id', async () => {
    await fs.mkdir(root);
    listRules();
    await archiveAgentChatUpload({
      req: req({ id: 'lc-9', username: 'x' }),
      metadata: chatAttachment,
    });
    const sidecar = JSON.parse(
      await fs.readFile(path.join(root, '.staging', `${FILE_1}.json`), 'utf8'),
    );
    expect(sidecar.tars_login).toBe('librechat-lc-9');
  });

  it('stops the upload with a message the route shows even when redacting', async () => {
    listRules(); // root not created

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

  it('refuses the upload while the settings have never been readable', async () => {
    jest.mocked(isTarsSysConfigLoaded).mockReturnValue(false);
    const failure = archiveAgentChatUpload({ req: req(), metadata: chatAttachment });
    const error = (await failure.catch((e: unknown) => e)) as UploadArchiveError;
    expect(error).toBeInstanceOf(UploadArchiveError);
    expect(error.message).toBe(UPLOAD_ARCHIVE_SETTINGS_UNAVAILABLE_MESSAGE);
    expect(error.status).toBe(503);
    expect(resolveUploadErrorMessage(error, 'Error processing file', true)).toBe(
      '暫時無法讀取附件歸檔設定，請稍後再試。',
    );
  });
});

describe('archiveAgentTurnAttachments', () => {
  beforeEach(async () => {
    await fs.mkdir(root);
    listRules();
  });

  it('moves a first-turn upload into the conversation folder under its upload time', async () => {
    await stage();
    expect(await sendTurn([{ file_id: FILE_1, filename: '報告.pdf' }])).toBe(1);

    const stored = path.join(root, CONV, '20261125_003012_報告.pdf');
    expect(await fs.readFile(stored, 'utf8')).toBe('attached file');
    // Moved, not linked: the local-folder node skips files with several links
    expect((await fs.stat(stored)).nlink).toBe(1);
    expect(await fs.readdir(path.join(root, '.staging'))).toEqual([]);

    const [entry] = await readLines(path.join(root, CONV, UPLOAD_ARCHIVE_INDEX_FILE));
    expect(entry).toMatchObject({
      event: 'archived',
      path: `${CONV}/20261125_003012_報告.pdf`,
      original_name: '報告.pdf',
      size: 13,
      sha256: sha256('attached file'),
      agent_id: AGENT,
      conversation_id: CONV,
      message_id: 'msg-1',
      file_id: FILE_1,
      tars_login: 'e12345',
      tars_user_id: '42',
      librechat_user_id: 'lc-1',
      uploaded_at: NOW.toISOString(),
      archived_at: '2026-11-25T02:00:00.000Z',
    });
    const [listed] = await readLines(path.join(root, '.by_login', 'e12345.jsonl'));
    expect(listed).toMatchObject({
      conversation_id: CONV,
      file_ids: [FILE_1],
      tars_login: 'e12345',
    });
  });

  it('archives several files of one turn and never overwrites a same-named one', async () => {
    await stage(FILE_1);
    await stage(FILE_2); // same name and second
    expect(await sendTurn([{ file_id: FILE_1 }, { file_id: FILE_2 }])).toBe(2);
    expect((await fs.readdir(path.join(root, CONV))).sort()).toEqual(
      ['.index.jsonl', '20261125_003012_a9b8c7d6_報告.pdf', '20261125_003012_報告.pdf'].sort(),
    );
  });

  it('skips files already archived in the conversation (a message sent again)', async () => {
    await stage();
    await sendTurn([{ file_id: FILE_1 }]);
    expect(await sendTurn([{ file_id: FILE_1 }])).toBe(0);
    expect(await readLines(path.join(root, CONV, UPLOAD_ARCHIVE_INDEX_FILE))).toHaveLength(1);
  });

  it('refuses a turn with a file that was not uploaded in a listed chat, moving nothing', async () => {
    await stage(FILE_1);
    const failure = sendTurn([
      { file_id: FILE_1, filename: '報告.pdf' },
      { file_id: FILE_2, filename: '舊發票.png' },
    ]);
    const error = (await failure.catch((e: unknown) => e)) as UploadArchiveError;
    expect(error).toBeInstanceOf(UploadArchiveError);
    expect(error.status).toBe(400);
    expect(error.code).toBe(UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE);
    expect(error.message).toContain('舊發票.png');
    expect(error.message).not.toContain('報告.pdf');
    await expect(fs.stat(path.join(root, CONV))).rejects.toThrow();
    expect(await fs.readdir(path.join(root, '.staging'))).toContain(FILE_1);
  });

  it("refuses another user's staged file", async () => {
    await stage(FILE_1, { librechatUserId: 'lc-other' });
    const error = (await sendTurn([{ file_id: FILE_1 }]).catch(
      (e: unknown) => e,
    )) as UploadArchiveError;
    expect(error.code).toBe(UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE);
  });

  it('refuses a file a second conversation reuses once it was archived in the first', async () => {
    await stage();
    await sendTurn([{ file_id: FILE_1 }]);
    const error = (await sendTurn([{ file_id: FILE_1 }], {
      conversationId: '9a2c0000-0000-4000-8000-000000000009',
    }).catch((e: unknown) => e)) as UploadArchiveError;
    expect(error.code).toBe(UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE);
  });

  it('refuses a staged file that changed after upload, leaving staging intact', async () => {
    const staged = await stage();
    await fs.writeFile(staged.stagedPath, 'tampered');
    const error = (await sendTurn([{ file_id: FILE_1 }]).catch((e: unknown) => e)) as Error;
    expect(error.message).toBe(UPLOAD_ARCHIVE_FAILED_MESSAGE);
    expect(await fs.readdir(path.join(root, CONV))).toEqual([]);
    expect(await fs.readdir(path.join(root, '.staging'))).toContain(FILE_1);
  });

  it('refuses a conversation index replaced by a symlink and removes what it placed', async () => {
    await stage();
    await fs.mkdir(path.join(root, CONV));
    await fs.symlink(
      path.join(workDir, 'elsewhere'),
      path.join(root, CONV, UPLOAD_ARCHIVE_INDEX_FILE),
    );
    const error = (await sendTurn([{ file_id: FILE_1 }]).catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(UploadArchiveError);
    expect(await fs.readdir(path.join(root, CONV))).toEqual([UPLOAD_ARCHIVE_INDEX_FILE]);
    expect(await fs.readdir(path.join(root, '.staging'))).toContain(FILE_1);
  });

  it('refuses a conversation id that cannot name a folder', async () => {
    await stage();
    const error = (await sendTurn([{ file_id: FILE_1 }], { conversationId: '../x' }).catch(
      (e: unknown) => e,
    )) as Error;
    expect(error.message).toBe(UPLOAD_ARCHIVE_FAILED_MESSAGE);
  });

  it('does nothing for an unlisted agent or a turn without files', async () => {
    expect(await sendTurn([{ file_id: FILE_1 }], { agentId: 'agent_other' })).toBe(0);
    expect(await sendTurn([])).toBe(0);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it('refuses the turn while the settings have never been readable', async () => {
    jest.mocked(isTarsSysConfigLoaded).mockReturnValue(false);
    const error = (await sendTurn([{ file_id: FILE_1 }]).catch(
      (e: unknown) => e,
    )) as UploadArchiveError;
    expect(error.status).toBe(503);
  });
});

describe('sweepUploadArchiveStaging', () => {
  const old = new Date('2026-11-01T00:00:00Z');
  const sweepNow = new Date('2026-11-25T00:00:00Z');

  beforeEach(async () => {
    await fs.mkdir(root);
    listRules();
  });

  const touch = (file: string, when: Date) => fs.utimes(file, when, when);

  it('removes unsent uploads older than the maximum age and keeps recent ones', async () => {
    const oldOne = await stage(FILE_1);
    await touch(oldOne.stagedPath, old);
    await touch(`${oldOne.stagedPath}.json`, old);
    await stage(FILE_2);

    expect(await sweepUploadArchiveStaging({ now: sweepNow })).toBe(1);
    expect((await fs.readdir(path.join(root, '.staging'))).sort()).toEqual(
      [FILE_2, `${FILE_2}.json`].sort(),
    );
  });

  it('leaves links, folders and foreign names alone', async () => {
    const staging = path.join(root, '.staging');
    await fs.mkdir(staging);
    const outside = path.join(workDir, 'keep.txt');
    writeFileSync(outside, 'keep');
    await fs.symlink(outside, path.join(staging, 'abc'));
    await fs.mkdir(path.join(staging, 'folder'));
    writeFileSync(path.join(staging, 'notes.txt'), 'x');
    await touch(path.join(staging, 'notes.txt'), old);

    expect(await sweepUploadArchiveStaging({ now: sweepNow })).toBe(0);
    expect((await fs.readdir(staging)).sort()).toEqual(['abc', 'folder', 'notes.txt']);
    expect(await fs.readFile(outside, 'utf8')).toBe('keep');
  });

  it('never touches archived conversations', async () => {
    await stage();
    await sendTurn([{ file_id: FILE_1 }]);
    const stored = path.join(root, CONV, '20261125_003012_報告.pdf');
    await touch(stored, old);
    await sweepUploadArchiveStaging({ now: sweepNow });
    expect(await fs.readFile(stored, 'utf8')).toBe('attached file');
  });

  it('skips the run while the settings have never been readable', async () => {
    const staged = await stage();
    await touch(staged.stagedPath, old);
    jest.mocked(isTarsSysConfigLoaded).mockReturnValue(false);
    expect(await sweepUploadArchiveStaging({ now: sweepNow })).toBe(0);
    expect(await fs.readdir(path.join(root, '.staging'))).toContain(FILE_1);
  });

  it('reads the maximum age and interval from the environment', () => {
    expect(getStagingMaxAgeMs()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(getStagingSweepIntervalMs()).toBe(6 * 60 * 60 * 1000);
    process.env.UPLOAD_ARCHIVE_STAGING_MAX_AGE_DAYS = '30';
    process.env.UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS = '0';
    expect(getStagingMaxAgeMs()).toBe(30 * 24 * 60 * 60 * 1000);
    expect(getStagingSweepIntervalMs()).toBe(0);
    process.env.UPLOAD_ARCHIVE_STAGING_MAX_AGE_DAYS = '0';
    expect(getStagingMaxAgeMs()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('is not started when the interval is 0, and only the leader sweeps', async () => {
    process.env.UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS = '0';
    expect(startUploadArchiveStagingSweep()).toBeNull();

    delete process.env.UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS;
    const isLeader = jest.fn(async () => false);
    const timer = startUploadArchiveStagingSweep({ isLeader });
    clearInterval(timer as NodeJS.Timeout);
    await new Promise((resolve) => setImmediate(resolve));
    expect(isLeader).toHaveBeenCalled();
    expect(getTarsSysConfigValue).not.toHaveBeenCalled();
  });
});
