import type { TCredentialsConfig } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import { refusesPersonalKey, TARS_MANAGED_KEY_ERROR } from '~/tars/sysconfig';
import { parseUserKeyRequest } from './request';

export interface UserKeyHandlerDependencies {
  updateUserKey: (params: {
    userId: string;
    name: string;
    value: string;
    expiresAt?: Date | null;
    writeFormat?: TCredentialsConfig['writeFormat'];
  }) => Promise<unknown>;
}

/**
 * `PUT /api/keys`: stores the caller's own key for an endpoint. Refused for the providers whose
 * key only an administrator sets (TARS 模型金鑰管理), since a stored one would never be used.
 */
export function createUpdateUserKeyHandler(
  deps: UserKeyHandlerDependencies,
): (req: ServerRequest, res: Response) => Promise<void> {
  return async (req, res) => {
    const request = parseUserKeyRequest(req.body);
    if (!request.ok) {
      res.status(400).send({ error: request.error.message });
      return;
    }
    if (refusesPersonalKey(request.value.name)) {
      res.status(403).send({ error: TARS_MANAGED_KEY_ERROR });
      return;
    }
    await deps.updateUserKey({
      ...request.value,
      userId: req.user?.id ?? '',
      writeFormat: req.config?.credentials?.writeFormat,
    });
    res.status(201).send();
  };
}
