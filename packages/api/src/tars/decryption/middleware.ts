import { logger } from '@librechat/data-schemas';
import type { Response, NextFunction } from 'express';
import type { ServerRequest } from '~/types';
import { isTarsFileDecryptionError } from './client';
import { decryptTarsBufferIfNeeded } from './file';

/** Decrypts an in-memory skill upload (`.md` / `.zip` / `.skill`) before it is imported or stored. */
export async function decryptTarsSkillUpload(
  req: ServerRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const { file } = req;
  if (!file?.buffer) {
    next();
    return;
  }
  try {
    const result = await decryptTarsBufferIfNeeded(file.buffer, {
      filename: file.originalname || 'skill',
      tarsUserId: req.user?.tarsId,
      sourceChannel: 'librechat_skill',
      configOverride: req.config?.config?.tars?.fileDecryption,
    });
    if (result.decrypted) {
      file.buffer = result.buffer;
      file.size = result.buffer.length;
    }
  } catch (error) {
    if (isTarsFileDecryptionError(error)) {
      res.status(error.userErrorStatusCode).json({ message: error.message });
      return;
    }
    logger.error('[TarsFileDecryption] Error decrypting uploaded skill file', error);
    res.status(502).json({ message: 'Failed to decrypt uploaded skill file' });
    return;
  }
  next();
}
