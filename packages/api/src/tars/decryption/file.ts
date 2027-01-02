import fs from 'fs/promises';
import { logger } from '@librechat/data-schemas';
import type { TTarsFileDecryptionConfig } from 'librechat-data-provider';
import type { TarsDecryptionPolicy } from './policy';
import { getTarsDecryptionPolicy, matchesDecryptionPolicy, maxProbeBytes } from './policy';
import { callTarsDecryptGateway, TarsFileDecryptionError } from './client';

export interface DecryptContext {
  filename: string;
  tarsUserId?: string;
  sourceChannel: string;
  configOverride?: Partial<TTarsFileDecryptionConfig>;
}

/**
 * Refuses an oversized file before it is sent. Under `fallback_original` pwc_tars answers it instead:
 * the original is kept there, and the audit log says so.
 */
function assertDecryptableSize(bytes: number, policy: TarsDecryptionPolicy): void {
  if (policy.on_failure === 'fallback_original') {
    return;
  }
  if (policy.max_file_bytes <= 0 || bytes <= policy.max_file_bytes) {
    return;
  }
  const limitMb = Math.max(1, Math.round(policy.max_file_bytes / (1024 * 1024)));
  throw new TarsFileDecryptionError(`檔案大小超過解密上限（${limitMb} MB）`, {
    code: 'DECRYPT_FILE_TOO_LARGE',
    statusCode: 413,
  });
}

/** Decrypts an in-memory Buffer only when it matches the cached policy (0 ms for plaintext). */
export async function decryptTarsBufferIfNeeded(
  buffer: Buffer,
  ctx: DecryptContext,
): Promise<{ buffer: Buffer; decrypted: boolean; status: string }> {
  if (!buffer || buffer.length === 0) {
    return { buffer, decrypted: false, status: 'skipped' };
  }
  const policy = await getTarsDecryptionPolicy(ctx.configOverride);
  if (!policy.enabled) {
    return { buffer, decrypted: false, status: 'skipped' };
  }
  const probeLen = Math.min(buffer.length, maxProbeBytes(policy));
  const head = buffer.subarray(0, probeLen);
  if (!matchesDecryptionPolicy(head, ctx.filename, ctx.sourceChannel, policy)) {
    logger.debug('[TarsFileDecryption] Buffer skipped (policy not matched)', {
      channel: ctx.sourceChannel,
      filename: ctx.filename,
      bytes: buffer.length,
      headHex: head.subarray(0, 8).toString('hex'),
    });
    return { buffer, decrypted: false, status: 'skipped' };
  }
  assertDecryptableSize(buffer.length, policy);
  logger.info('[TarsFileDecryption] Decrypting buffer via pwc_tars gateway', {
    channel: ctx.sourceChannel,
    filename: ctx.filename,
    inputBytes: buffer.length,
    tarsUserId: ctx.tarsUserId ?? null,
  });
  return callTarsDecryptGateway({
    buffer,
    filename: ctx.filename,
    tarsUserId: ctx.tarsUserId,
    sourceChannel: ctx.sourceChannel,
    configOverride: ctx.configOverride,
  });
}

/**
 * Decrypts the files an MCP tool returns (inline, downloaded or fetched from a link), as the user the
 * turn runs for, before their text is read or they are saved. Plaintext comes back unchanged.
 */
export function createTarsMCPFileDecryptor(
  ctx: Omit<DecryptContext, 'filename' | 'sourceChannel'> & { sourceChannel?: string },
): (buffer: Buffer, filename: string) => Promise<Buffer> {
  return async (buffer, filename) => {
    const result = await decryptTarsBufferIfNeeded(buffer, {
      ...ctx,
      filename,
      sourceChannel: ctx.sourceChannel ?? 'librechat_mcp_output',
    });
    return result.buffer;
  };
}

/**
 * Inspects a multer-staged temp file on disk; if it matches the decryption policy,
 * decrypts it via pwc_tars, overwrites the temp file in place, and updates `file.size`.
 */
export async function decryptTarsFileInPlaceIfNeeded(
  file: { path?: string; originalname?: string; size?: number } | undefined,
  ctx: Omit<DecryptContext, 'filename'> & { filename?: string },
): Promise<{ decrypted: boolean; status: string }> {
  if (!file?.path) {
    return { decrypted: false, status: 'skipped' };
  }
  const policy = await getTarsDecryptionPolicy(ctx.configOverride);
  if (!policy.enabled) {
    return { decrypted: false, status: 'skipped' };
  }
  const filename = ctx.filename ?? file.originalname ?? 'file';
  const probeLen = maxProbeBytes(policy);
  const handle = await fs.open(file.path, 'r');
  let head: Buffer;
  try {
    const buf = Buffer.alloc(probeLen);
    const { bytesRead } = await handle.read(buf, 0, probeLen, 0);
    head = buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }

  if (head.length === 0 || !matchesDecryptionPolicy(head, filename, ctx.sourceChannel, policy)) {
    logger.debug('[TarsFileDecryption] Temp file skipped (policy not matched)', {
      channel: ctx.sourceChannel,
      filename,
      headHex: head.subarray(0, 8).toString('hex'),
    });
    return { decrypted: false, status: 'skipped' };
  }

  const { size } = await fs.stat(file.path);
  assertDecryptableSize(size, policy);

  const raw = await fs.readFile(file.path);
  logger.info('[TarsFileDecryption] Decrypting temp file in place via pwc_tars gateway', {
    channel: ctx.sourceChannel,
    filename,
    inputBytes: raw.length,
    tarsUserId: ctx.tarsUserId ?? null,
  });
  const result = await callTarsDecryptGateway({
    buffer: raw,
    filename,
    tarsUserId: ctx.tarsUserId,
    sourceChannel: ctx.sourceChannel,
    configOverride: ctx.configOverride,
  });

  if (result.decrypted) {
    const tmpPath = `${file.path}.dec.tmp`;
    try {
      await fs.writeFile(tmpPath, result.buffer);
      await fs.rename(tmpPath, file.path);
    } catch (writeError) {
      // Remove any partial temp file if atomic replacement fails.
      await fs.unlink(tmpPath).catch(() => {});
      throw writeError;
    }
    file.size = result.buffer.length;
    logger.info('[TarsFileDecryption] Replaced temp file with decrypted payload', {
      channel: ctx.sourceChannel,
      filename,
      inputBytes: raw.length,
      outputBytes: result.buffer.length,
      status: result.status,
    });
  }
  return { decrypted: result.decrypted, status: result.status };
}
