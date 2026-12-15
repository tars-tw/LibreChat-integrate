import { logger } from '@librechat/data-schemas';

/** A LibreChat user as far as handing its email to a pwc_tars account needs it. */
export interface TarsEmailHolder {
  _id: { toString(): string };
  email?: string | null;
  provider?: string | null;
  tarsId?: string | null;
}

/** The state a stale shadow user must still be in for its email to be moved. */
export interface TarsEmailHolderState {
  provider: 'tars';
  tarsId: string;
  email: string;
}

export interface TarsEmailClaimDeps {
  findUser: (criteria: { email: string }) => Promise<TarsEmailHolder | null>;
  /** Resolves to nothing when the user is no longer in `expectedState`. */
  updateUser: (
    userId: string,
    data: { email: string },
    expectedState: TarsEmailHolderState,
  ) => Promise<object | null | undefined>;
}

/**
 * `free`: nobody else holds the email. `released`: a stale shadow user held it and was moved
 * to {@link releasedTarsEmail}. `taken`: an account from another provider holds it.
 */
export type TarsEmailClaim = 'free' | 'released' | 'taken';

/** The email a stale shadow user is moved to: unique per pwc_tars id and never a real mailbox. */
export const releasedTarsEmail = (tarsId: string): string => `${tarsId}@released.tars.local`;

/**
 * Frees `email` for the pwc_tars account `tarsId` before its shadow user is created or updated.
 * pwc_tars holds an email on one live account at a time, so another shadow user still carrying
 * it belongs to an account since deleted, or since moved to another email: LibreChat hears of
 * neither, and its unique email index would refuse the new account on every sign-in. That user
 * keeps its conversations and files under {@link releasedTarsEmail}; nothing is handed to the
 * new account. A user from another provider is not pwc_tars's to move, so its email is `taken`.
 */
export async function claimTarsEmail(
  { email, tarsId, user }: { email: string; tarsId: string; user?: TarsEmailHolder | null },
  deps: TarsEmailClaimDeps,
): Promise<TarsEmailClaim> {
  const normalized = email.toLowerCase();
  if (user?.email === normalized) {
    return 'free';
  }

  const holder = await deps.findUser({ email: normalized });
  if (holder == null || (user != null && holder._id.toString() === user._id.toString())) {
    return 'free';
  }
  if (holder.provider !== 'tars' || !holder.tarsId) {
    logger.error(
      `[tars] Email of pwc_tars account ${tarsId} is held by a ${holder.provider ?? 'unknown'} user [userId: ${holder._id.toString()}]`,
    );
    return 'taken';
  }

  const released = await deps.updateUser(
    holder._id.toString(),
    { email: releasedTarsEmail(holder.tarsId) },
    { provider: 'tars', tarsId: holder.tarsId, email: normalized },
  );
  if (released == null) {
    return 'free';
  }
  logger.warn(
    `[tars] Released the email of stale shadow user [userId: ${holder._id.toString()}, tarsId: ${holder.tarsId}] for pwc_tars account ${tarsId}`,
  );
  return 'released';
}
