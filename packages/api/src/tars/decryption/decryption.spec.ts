import os from 'os';
import path from 'path';
import fs from 'fs/promises';
import type { TarsDecryptionPolicy } from './policy';
import {
  maxProbeBytes,
  matchesDecryptionPolicy,
  getTarsDecryptionPolicy,
  decryptTarsBufferIfNeeded,
  decryptTarsFileInPlaceIfNeeded,
  invalidateTarsDecryptionPolicyCache,
  saveTarsFileDecryptionConfig,
  testTarsFileDecryptionUpload,
  TarsFileDecryptionError,
  isTarsFileDecryptionError,
  callTarsDecryptGateway,
  decryptTarsSkillUpload,
  createTarsMCPFileDecryptor,
} from './index';

jest.mock('../sysconfig', () => ({
  getTarsSysConfigValue: jest.fn(async () => 'test-service-key'),
  hasReadTarsSysConfig: jest.fn(() => true),
}));

jest.mock('../client', () => {
  const actual = jest.requireActual('../client');
  return {
    ...actual,
    isTarsConfigured: jest.fn(() => true),
    getTarsBaseUrl: jest.fn(() => 'http://tars.local:5000'),
    tarsFetch: jest.fn(),
  };
});

import { getTarsSysConfigValue, hasReadTarsSysConfig } from '../sysconfig';
import { isTarsConfigured, tarsFetch, TarsRequestError } from '../client';

const mockedSysConfig = getTarsSysConfigValue as jest.MockedFunction<typeof getTarsSysConfigValue>;
const mockedIsConfigured = isTarsConfigured as jest.MockedFunction<typeof isTarsConfigured>;
const mockedHasReadSysConfig = hasReadTarsSysConfig as jest.MockedFunction<
  typeof hasReadTarsSysConfig
>;
const mockedTarsFetch = tarsFetch as jest.MockedFunction<typeof tarsFetch>;

describe('tars/decryption', () => {
  const samplePolicy: TarsDecryptionPolicy = {
    enabled: true,
    trigger_mode: 'magic_bytes',
    magic_headers: [{ offset: 0, format: 'ascii', value: 'IGEF' }],
    include_extensions: [],
    exclude_extensions: ['key'],
    scopes: { librechat_chat: true },
    max_file_bytes: 100 * 1024 * 1024,
    on_failure: 'fail_closed',
  };

  beforeEach(() => {
    invalidateTarsDecryptionPolicyCache();
    mockedTarsFetch.mockReset();
    mockedSysConfig.mockReset();
    mockedSysConfig.mockResolvedValue('test-service-key');
    mockedHasReadSysConfig.mockReset();
    mockedHasReadSysConfig.mockReturnValue(true);
    mockedIsConfigured.mockReset();
    mockedIsConfigured.mockReturnValue(true);
    jest.restoreAllMocks();
  });

  describe('policy matching & probing', () => {
    it('matches IGEF magic bytes locally and skips plaintext or excluded extensions', () => {
      expect(
        matchesDecryptionPolicy(
          Buffer.from('IGEF\xff\xd8\xff'),
          'test.jpg',
          'librechat_chat',
          samplePolicy,
        ),
      ).toBe(true);
      expect(
        matchesDecryptionPolicy(
          Buffer.from('\xff\xd8\xff\xe0'),
          'test.jpg',
          'librechat_chat',
          samplePolicy,
        ),
      ).toBe(false);
      expect(
        matchesDecryptionPolicy(
          Buffer.from('IGEFlicense'),
          'license.KEY',
          'librechat_chat',
          samplePolicy,
        ),
      ).toBe(false);
    });

    it('matches hex magic bytes at non-zero offset and ignores malformed hex rules', () => {
      const hexPolicy: TarsDecryptionPolicy = {
        ...samplePolicy,
        magic_headers: [
          { offset: 0, format: 'hex', value: 'ABC' }, // odd length — ignored
          { offset: 4, format: 'hex', value: '49 47 45 46' },
        ],
      };
      expect(maxProbeBytes(hexPolicy)).toBe(64);
      expect(
        matchesDecryptionPolicy(
          Buffer.from('0000IGEFpayload'),
          'doc.pdf',
          'librechat_chat',
          hexPolicy,
        ),
      ).toBe(true);
      expect(
        matchesDecryptionPolicy(Buffer.from('0000XXXX'), 'doc.pdf', 'librechat_chat', hexPolicy),
      ).toBe(false);
    });

    it('honors include_extensions, disabled scopes, and always trigger mode', () => {
      const scopedPolicy: TarsDecryptionPolicy = {
        ...samplePolicy,
        trigger_mode: 'always',
        include_extensions: ['pdf'],
      };
      expect(
        matchesDecryptionPolicy(Buffer.from('plain'), 'report.PDF', 'librechat_chat', scopedPolicy),
      ).toBe(true);
      expect(
        matchesDecryptionPolicy(Buffer.from('plain'), 'notes.txt', 'librechat_chat', scopedPolicy),
      ).toBe(false);
      expect(
        matchesDecryptionPolicy(Buffer.from('plain'), 'noext', 'librechat_chat', scopedPolicy),
      ).toBe(false);

      const disabledScope: TarsDecryptionPolicy = {
        ...scopedPolicy,
        scopes: { librechat_chat: false },
      };
      expect(
        matchesDecryptionPolicy(
          Buffer.from('plain'),
          'report.pdf',
          'librechat_chat',
          disabledScope,
        ),
      ).toBe(false);
    });
  });

  describe('policy cache & fallback', () => {
    it('unwraps envelope, caches within TTL, and deduplicates concurrent fetches', async () => {
      mockedTarsFetch.mockResolvedValueOnce({ success: true, data: samplePolicy });

      const [p1, p2] = await Promise.all([getTarsDecryptionPolicy(), getTarsDecryptionPolicy()]);
      const p3 = await getTarsDecryptionPolicy();

      expect(p1.enabled).toBe(true);
      expect(p2.enabled).toBe(true);
      expect(p3.enabled).toBe(true);
      expect(mockedTarsFetch).toHaveBeenCalledTimes(1);
    });

    it('returns disabled policy when configOverride disables it or service key is missing', async () => {
      const disabledByConfig = await getTarsDecryptionPolicy({ enabled: false });
      expect(disabledByConfig.enabled).toBe(false);
      expect(mockedTarsFetch).not.toHaveBeenCalled();

      mockedSysConfig.mockResolvedValueOnce(undefined);
      const disabledByKey = await getTarsDecryptionPolicy();
      expect(disabledByKey.enabled).toBe(false);
    });

    it.each([
      ['the policy read fails', () => mockedTarsFetch.mockRejectedValueOnce(new Error('down'))],
      [
        'sys_config was never read',
        () => {
          mockedSysConfig.mockResolvedValue(undefined);
          mockedHasReadSysConfig.mockReturnValue(false);
        },
      ],
    ])('refuses encrypted files and passes plain ones when %s', async (_case, arrange) => {
      arrange();
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('down'));
      const ctx = { filename: 'a.pdf', sourceChannel: 'librechat_chat' };
      await expect(decryptTarsBufferIfNeeded(Buffer.from('IGEFx'), ctx)).rejects.toBeInstanceOf(
        TarsFileDecryptionError,
      );
      const plain = Buffer.from('%PDF-1.7');
      expect((await decryptTarsBufferIfNeeded(plain, ctx)).buffer).toBe(plain);
    });

    it('keeps the last known policy during an outage', async () => {
      const custom = {
        ...samplePolicy,
        magic_headers: [{ ...samplePolicy.magic_headers[0], value: 'ABCD' }],
      };
      mockedTarsFetch.mockResolvedValueOnce(custom);
      await getTarsDecryptionPolicy({ policyCacheTtlMs: 0 });
      mockedTarsFetch.mockRejectedValueOnce(new Error('down'));
      expect((await getTarsDecryptionPolicy({ policyCacheTtlMs: 0 })).magic_headers[0].value).toBe(
        'ABCD',
      );
    });

    it('is off when pwc_tars has no such route or its service key was removed', async () => {
      mockedTarsFetch.mockRejectedValueOnce(new TarsRequestError(404, '/policy'));
      expect((await getTarsDecryptionPolicy()).enabled).toBe(false);

      invalidateTarsDecryptionPolicyCache();
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      expect((await getTarsDecryptionPolicy({ policyCacheTtlMs: 0 })).enabled).toBe(true);
      mockedSysConfig.mockResolvedValue(undefined);
      expect((await getTarsDecryptionPolicy({ policyCacheTtlMs: 0 })).enabled).toBe(false);
      expect((await getTarsDecryptionPolicy()).enabled).toBe(false);
    });
  });

  describe('skill upload middleware', () => {
    type Req = Parameters<typeof decryptTarsSkillUpload>[0];
    type Res = Parameters<typeof decryptTarsSkillUpload>[1];
    const run = async (
      file?: { buffer: Buffer; originalname: string; size: number },
      config?: object,
    ) => {
      const json = jest.fn();
      const status = jest.fn(() => ({ json }));
      const next = jest.fn();
      await decryptTarsSkillUpload(
        { file, config, user: { tarsId: 'u-1' } } as Req,
        { status } as object as Res,
        next,
      );
      return { json, status, next };
    };

    it('replaces the buffer with the decrypted one', async () => {
      mockedTarsFetch.mockResolvedValue(samplePolicy);
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(
          new Response('# hi', { headers: { 'x-tars-decrypt-status': 'decrypted' } }),
        );
      const file = { buffer: Buffer.from('IGEF# hi'), originalname: 'a.md', size: 8 };
      const { next } = await run(file);
      expect([file.buffer.toString(), file.size]).toEqual(['# hi', 4]);
      expect(next).toHaveBeenCalledWith();
    });

    it('follows tars.fileDecryption in librechat.yaml', async () => {
      const file = { buffer: Buffer.from('IGEF# hi'), originalname: 'a.md', size: 8 };
      const { next } = await run(file, {
        config: { tars: { fileDecryption: { enabled: false } } },
      });
      expect(next).toHaveBeenCalledWith();
      expect(file.size).toBe(8);
      expect(mockedTarsFetch).not.toHaveBeenCalled();
    });

    it('answers with the decryption error and stops, and passes when there is no file', async () => {
      mockedTarsFetch.mockResolvedValue(samplePolicy);
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify({ message: 'set it up' }), { status: 428 }));
      const { status, json, next } = await run({
        buffer: Buffer.from('IGEFx'),
        originalname: 'a.md',
        size: 5,
      });
      expect(status).toHaveBeenCalledWith(428);
      expect(json).toHaveBeenCalledWith({ message: 'set it up' });
      expect(next).not.toHaveBeenCalled();
      expect((await run()).next).toHaveBeenCalledTimes(1);
    });
  });

  describe('buffer & temp-file decryption', () => {
    it('skips empty buffers and undefined files without fetching policy', async () => {
      const emptyRes = await decryptTarsBufferIfNeeded(Buffer.alloc(0), {
        filename: 'empty.txt',
        sourceChannel: 'librechat_chat',
      });
      expect(emptyRes).toEqual({ buffer: Buffer.alloc(0), decrypted: false, status: 'skipped' });

      const noFileRes = await decryptTarsFileInPlaceIfNeeded(undefined, {
        sourceChannel: 'librechat_chat',
      });
      expect(noFileRes).toEqual({ decrypted: false, status: 'skipped' });
      expect(mockedTarsFetch).not.toHaveBeenCalled();
    });

    it('skips gateway call for plaintext buffer without hitting fetch', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const fetchSpy = jest.spyOn(global, 'fetch');

      const res = await decryptTarsBufferIfNeeded(Buffer.from('plain text'), {
        filename: 'notes.txt',
        tarsUserId: 'u-1',
        sourceChannel: 'librechat_chat',
      });

      expect(res.decrypted).toBe(false);
      expect(res.status).toBe('skipped');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects oversized buffer with 413 before calling gateway', async () => {
      mockedTarsFetch.mockResolvedValueOnce({ ...samplePolicy, max_file_bytes: 8 });
      const fetchSpy = jest.spyOn(global, 'fetch');

      await expect(
        decryptTarsBufferIfNeeded(Buffer.from('IGEF0123456789'), {
          filename: 'big.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({
        code: 'DECRYPT_FILE_TOO_LARGE',
        userErrorStatusCode: 413,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('lets pwc_tars answer an oversized file under fallback_original', async () => {
      mockedTarsFetch.mockResolvedValueOnce({
        ...samplePolicy,
        max_file_bytes: 8,
        on_failure: 'fallback_original',
      });
      const original = Buffer.from('IGEF0123456789');
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(original, { headers: { 'x-tars-decrypt-status': 'fallback_original' } }),
        );

      const outcome = await decryptTarsBufferIfNeeded(original, {
        filename: 'big.pdf',
        sourceChannel: 'librechat_chat',
      });
      expect(outcome).toEqual({ buffer: original, decrypted: false, status: 'fallback_original' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('decrypts an IGEF temp file in place and updates file.size', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const plainBytes = Buffer.from('\xff\xd8\xff\xe0DECRYPTED');
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'x-tars-decrypt-status': 'decrypted' }),
        arrayBuffer: async () =>
          plainBytes.buffer.slice(
            plainBytes.byteOffset,
            plainBytes.byteOffset + plainBytes.byteLength,
          ),
      } as unknown as Response);

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-dec-test-'));
      try {
        const filePath = path.join(tmpDir, 'test.jpg');
        const encrypted = Buffer.concat([Buffer.from('IGEF'), plainBytes]);
        await fs.writeFile(filePath, encrypted);

        const fileObj = { path: filePath, originalname: '測試.jpg', size: encrypted.length };
        const outcome = await decryptTarsFileInPlaceIfNeeded(fileObj, {
          tarsUserId: 'u-42',
          sourceChannel: 'librechat_chat',
        });

        expect(outcome.decrypted).toBe(true);
        expect(fileObj.size).toBe(plainBytes.length);
        expect(await fs.readFile(filePath)).toEqual(plainBytes);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [, init] = fetchSpy.mock.calls[0];
        const sentHeaders = init?.headers as Record<string, string>;
        expect(sentHeaders['X-TARS-User-Id']).toBe('u-42');
        expect(sentHeaders['X-File-Name']).toBe(encodeURIComponent('測試.jpg'));
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('decrypts what an MCP tool returns as the turn user, on the MCP channel', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const plainBytes = Buffer.from('%PDF-1.7 report');
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'x-tars-decrypt-status': 'decrypted' }),
        arrayBuffer: async () =>
          plainBytes.buffer.slice(
            plainBytes.byteOffset,
            plainBytes.byteOffset + plainBytes.byteLength,
          ),
      } as unknown as Response);
      const decrypt = createTarsMCPFileDecryptor({ tarsUserId: 'u-7' });

      const plain = Buffer.from('PK\u0003\u0004 workbook');
      await expect(decrypt(plain, 'report.xlsx')).resolves.toBe(plain);
      await expect(
        decrypt(Buffer.concat([Buffer.from('IGEF'), plainBytes]), '報表.pdf'),
      ).resolves.toEqual(plainBytes);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const headers = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
      expect(headers['X-TARS-Source-Channel']).toBe('librechat_mcp_output');
      expect(headers['X-TARS-User-Id']).toBe('u-7');
      expect(headers['X-File-Name']).toBe(encodeURIComponent('報表.pdf'));
    });

    it('fails an MCP file pwc_tars cannot decrypt instead of returning ciphertext', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 428,
        json: async () => ({ message: '請先於個人設定填寫檔案解密 Token 後再上傳檔案' }),
      } as unknown as Response);

      await expect(
        createTarsMCPFileDecryptor({})(Buffer.from('IGEF secret'), 'a.pdf'),
      ).rejects.toMatchObject({ userErrorStatusCode: 428 });
    });

    it('leaves temp file untouched when gateway responds with passthrough', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const original = Buffer.from('IGEF_PASSTHROUGH');
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'x-tars-decrypt-status': 'passthrough' }),
        arrayBuffer: async () =>
          original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength),
      } as unknown as Response);

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-dec-pass-'));
      try {
        const filePath = path.join(tmpDir, 'keep.bin');
        await fs.writeFile(filePath, original);
        const fileObj = { path: filePath, originalname: 'keep.bin', size: original.length };

        const outcome = await decryptTarsFileInPlaceIfNeeded(fileObj, {
          sourceChannel: 'librechat_chat',
        });

        expect(outcome).toEqual({ decrypted: false, status: 'passthrough' });
        expect(await fs.readFile(filePath)).toEqual(original);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('gateway error handling & admin client', () => {
    it('maps AbortError during response body read to 504 DECRYPT_TIMEOUT', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => {
          throw abortErr;
        },
      } as unknown as Response);

      await expect(
        decryptTarsBufferIfNeeded(Buffer.from('IGEFdata'), {
          filename: 'slow.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({
        code: 'DECRYPT_TIMEOUT',
        userErrorStatusCode: 504,
      });
    });

    it('parses non-2xx JSON error payload into TarsFileDecryptionError', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 422,
        headers: new Headers(),
        json: async () => ({
          message: '請先設定個人解密 Token',
          error_code: 'DECRYPT_MISSING_USER_CREDENTIAL',
          missing_fields: ['auth_secret'],
        }),
      } as unknown as Response);

      await expect(
        decryptTarsBufferIfNeeded(Buffer.from('IGEFdata'), {
          filename: 'secret.docx',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({
        message: '請先設定個人解密 Token',
        code: 'DECRYPT_MISSING_USER_CREDENTIAL',
        userErrorStatusCode: 422,
        missingFields: ['auth_secret'],
      });
    });

    it('throws 503 TarsFileDecryptionError when TARS_AUTH_URL is unset during gateway call', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      await getTarsDecryptionPolicy(); // warm cache
      mockedIsConfigured.mockReturnValue(false);

      // Direct call via buffer when policy is bypassed would skip; test client directly
      const { callTarsDecryptGateway } = await import('./client');
      await expect(
        callTarsDecryptGateway({
          buffer: Buffer.from('IGEFdata'),
          filename: 'a.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toBeInstanceOf(TarsFileDecryptionError);
    });

    it('invalidates policy cache when admin saves config', async () => {
      mockedTarsFetch
        .mockResolvedValueOnce(samplePolicy)
        .mockResolvedValueOnce({ success: true, data: { is_enabled: false } })
        .mockResolvedValueOnce({ ...samplePolicy, enabled: false });

      const first = await getTarsDecryptionPolicy();
      expect(first.enabled).toBe(true);

      await saveTarsFileDecryptionConfig('admin-1', { is_enabled: false });
      const second = await getTarsDecryptionPolicy();
      expect(second.enabled).toBe(false);
    });

    it('throws TarsRequestError preserving 4xx message from testTarsFileDecryptionUpload', async () => {
      const prevSecret = process.env.TARS_JWT_SECRET;
      process.env.TARS_JWT_SECRET = 'test-jwt-secret-value';
      try {
        jest.spyOn(global, 'fetch').mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({ message: '解密端點 URL 格式無效' }),
        } as unknown as Response);

        await expect(
          testTarsFileDecryptionUpload('admin-1', {
            buffer: Buffer.from('IGEFtest'),
            filename: 'sample.bin',
            mimetype: 'application/octet-stream',
          }),
        ).rejects.toEqual(
          expect.objectContaining({
            status: 400,
            serverMessage: '解密端點 URL 格式無效',
          }),
        );
        await expect(
          (async () => {
            jest.spyOn(global, 'fetch').mockResolvedValueOnce({
              ok: false,
              status: 400,
              json: async () => ({ message: 'bad' }),
            } as unknown as Response);
            return testTarsFileDecryptionUpload('admin-1', {
              buffer: Buffer.from('IGEFtest'),
              filename: 'sample.bin',
              mimetype: 'application/octet-stream',
            });
          })(),
        ).rejects.toBeInstanceOf(TarsRequestError);
      } finally {
        if (prevSecret === undefined) {
          delete process.env.TARS_JWT_SECRET;
        } else {
          process.env.TARS_JWT_SECRET = prevSecret;
        }
      }
    });

    it('maps upstream 401 and 3xx statuses to 502 while preserving 428', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'unauthorized', error_code: 'unauthorized' }),
      } as unknown as Response);
      await expect(
        callTarsDecryptGateway({
          buffer: Buffer.from('IGEF'),
          filename: 'doc.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({ userErrorStatusCode: 502 });

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 302,
        json: async () => {
          throw new Error('no json');
        },
      } as unknown as Response);
      await expect(
        callTarsDecryptGateway({
          buffer: Buffer.from('IGEF'),
          filename: 'doc.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({ userErrorStatusCode: 502 });

      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 428,
        json: async () => ({
          message: 'Personal token required',
          error_code: 'DECRYPT_USER_CREDENTIAL_REQUIRED',
          missing_fields: ['auth_secret'],
        }),
      } as unknown as Response);
      await expect(
        callTarsDecryptGateway({
          buffer: Buffer.from('IGEF'),
          filename: 'doc.pdf',
          sourceChannel: 'librechat_chat',
        }),
      ).rejects.toMatchObject({
        userErrorStatusCode: 428,
        code: 'DECRYPT_USER_CREDENTIAL_REQUIRED',
        missingFields: ['auth_secret'],
      });
    });

    it('discards stale in-flight policy fetch when cache is invalidated mid-flight', async () => {
      let resolveOld: (value: TarsDecryptionPolicy) => void = () => {};
      mockedTarsFetch.mockImplementationOnce(
        () => new Promise<TarsDecryptionPolicy>((resolve) => (resolveOld = resolve)) as never,
      );
      const inflightPromise = getTarsDecryptionPolicy();
      await new Promise((r) => setImmediate(r));

      invalidateTarsDecryptionPolicyCache();
      mockedTarsFetch.mockResolvedValueOnce({ ...samplePolicy, enabled: false } as never);
      const fresh = await getTarsDecryptionPolicy();
      expect(fresh.enabled).toBe(false);

      resolveOld({ ...samplePolicy, enabled: true });
      await inflightPromise;

      const afterStale = await getTarsDecryptionPolicy();
      expect(afterStale.enabled).toBe(false);
    });

    it('sanitizes null policy fields, matches uppercase extensions, and rejects non-hex characters', async () => {
      mockedTarsFetch.mockResolvedValueOnce({
        enabled: true,
        trigger_mode: 'magic_bytes',
        magic_headers: null,
        include_extensions: null,
        exclude_extensions: null,
        scopes: null,
      } as never);
      const sanitized = await getTarsDecryptionPolicy();
      expect(() =>
        matchesDecryptionPolicy(Buffer.from('IGEF'), 'a.pdf', 'librechat_chat', sanitized),
      ).not.toThrow();

      expect(
        matchesDecryptionPolicy(Buffer.from('IGEF'), 'report.pdf', 'librechat_chat', {
          ...samplePolicy,
          include_extensions: ['PDF'],
        }),
      ).toBe(true);

      // `abzz` has invalid hex characters and must not silently truncate to `0xab`.
      expect(
        matchesDecryptionPolicy(Buffer.from([0xab, 0x00]), 'a.bin', 'librechat_chat', {
          ...samplePolicy,
          magic_headers: [{ offset: 0, format: 'hex', value: 'abzz' }],
        }),
      ).toBe(false);
    });

    it('identifies TarsFileDecryptionError via cross-realm type guard', () => {
      expect(isTarsFileDecryptionError(new TarsFileDecryptionError('boom'))).toBe(true);
      expect(
        isTarsFileDecryptionError({
          name: 'TarsFileDecryptionError',
          message: 'boom',
          userErrorStatusCode: 502,
        }),
      ).toBe(true);
      expect(isTarsFileDecryptionError(new Error('other'))).toBe(false);
      expect(isTarsFileDecryptionError(null)).toBe(false);
    });

    it('rejects oversized temp file with 413 before calling gateway', async () => {
      mockedTarsFetch.mockResolvedValueOnce({ ...samplePolicy, max_file_bytes: 8 });
      const fetchSpy = jest.spyOn(global, 'fetch');

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-dec-big-'));
      try {
        const filePath = path.join(tmpDir, 'big.pdf');
        await fs.writeFile(filePath, Buffer.from('IGEF0123456789'));
        await expect(
          decryptTarsFileInPlaceIfNeeded(
            { path: filePath, originalname: 'big.pdf', size: 14 },
            { sourceChannel: 'librechat_chat' },
          ),
        ).rejects.toMatchObject({
          code: 'DECRYPT_FILE_TOO_LARGE',
          userErrorStatusCode: 413,
        });
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('cleans up .dec.tmp when atomic rename fails during in-place decryption', async () => {
      mockedTarsFetch.mockResolvedValueOnce(samplePolicy);
      const plainBytes = Buffer.from('PLAIN');
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'x-tars-decrypt-status': 'decrypted' }),
        arrayBuffer: async () =>
          plainBytes.buffer.slice(
            plainBytes.byteOffset,
            plainBytes.byteOffset + plainBytes.byteLength,
          ),
      } as unknown as Response);

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-dec-rename-'));
      try {
        const filePath = path.join(tmpDir, 'fail.bin');
        await fs.writeFile(filePath, Buffer.from('IGEF_ENCRYPTED'));
        jest.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('EXDEV'));

        await expect(
          decryptTarsFileInPlaceIfNeeded(
            { path: filePath, originalname: 'fail.bin', size: 14 },
            { sourceChannel: 'librechat_chat' },
          ),
        ).rejects.toThrow('EXDEV');

        const remaining = await fs.readdir(tmpDir);
        expect(remaining).toEqual(['fail.bin']);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('maps AbortError and network failure in testTarsFileDecryptionUpload to TarsRequestError 504/502', async () => {
      const prevSecret = process.env.TARS_JWT_SECRET;
      process.env.TARS_JWT_SECRET = 'test-jwt-secret-value';
      try {
        const abortErr = new Error('aborted');
        abortErr.name = 'AbortError';
        jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortErr);

        await expect(
          testTarsFileDecryptionUpload('admin-1', {
            buffer: Buffer.from('IGEFtest'),
            filename: 'sample.bin',
            mimetype: 'application/octet-stream',
          }),
        ).rejects.toEqual(expect.objectContaining({ status: 504 }));

        jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));

        await expect(
          testTarsFileDecryptionUpload('admin-1', {
            buffer: Buffer.from('IGEFtest'),
            filename: 'sample.bin',
            mimetype: 'application/octet-stream',
          }),
        ).rejects.toEqual(expect.objectContaining({ status: 502 }));
        jest.spyOn(global, 'fetch').mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => null,
        } as unknown as Response);

        await expect(
          testTarsFileDecryptionUpload('admin-1', {
            buffer: Buffer.from('IGEFtest'),
            filename: 'sample.bin',
            mimetype: 'application/octet-stream',
          }),
        ).rejects.toEqual(
          expect.objectContaining({
            status: 502,
            serverMessage: 'pwc_tars test-decrypt returned HTTP 200',
          }),
        );
      } finally {
        if (prevSecret === undefined) {
          delete process.env.TARS_JWT_SECRET;
        } else {
          process.env.TARS_JWT_SECRET = prevSecret;
        }
      }
    });
  });
});
