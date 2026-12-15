import { logger } from '@librechat/data-schemas';
import { PrincipalType } from 'librechat-data-provider';
import type { TPrincipal } from 'librechat-data-provider';
import type { TarsEmailClaim, TarsEmailHolderState } from './shadow';
import type { TarsDirectoryCache } from './directory';
import type { TarsAccount } from './users';
import { claimTarsEmail } from './shadow';

/** The local account fields the resolver reads; `id` is the LibreChat user id. */
export interface TarsPrincipalUser {
  id: string;
  tarsId?: string | null;
  idOnTheSource?: string | null;
}

/** A local account created for a pwc_tars user who has not signed in to LibreChat yet. */
export interface TarsShadowUser {
  name: string;
  email: string;
  emailVerified: false;
  provider: 'tars';
  tarsId: string;
  idOnTheSource: string;
}

export interface TarsPrincipalStore {
  findUserByTarsId: (tarsId: string) => Promise<TarsPrincipalUser | null>;
  findUserByEmail: (email: string) => Promise<TarsPrincipalUser | null>;
  /** Returns the new user's id. */
  createUser: (user: TarsShadowUser) => Promise<string>;
  /** Records the pwc_tars account id on an account pwc_tars sign-in already linked. */
  setSourceId: (userId: string, tarsId: string) => Promise<void>;
  /** Moves a stale shadow user off `email` so the account `tarsId` can have it ({@link claimTarsEmail}). */
  claimEmail: (email: string, tarsId: string) => Promise<TarsEmailClaim>;
}

/** A stored user as the app's user methods return it. */
interface StoredTarsUser {
  _id: { toString: () => string };
  email?: string | null;
  provider?: string | null;
  tarsId?: string | null;
  idOnTheSource?: string | null;
}

/** The app's user methods the store is built from. */
export interface TarsPrincipalUserMethods {
  findUser: (filter: { tarsId: string } | { email: string }) => Promise<StoredTarsUser | null>;
  createUser: (
    user: TarsShadowUser,
    balanceConfig: undefined,
    disableTTL: boolean,
  ) => Promise<{ toString: () => string }>;
  updateUser: (
    userId: string,
    update: { idOnTheSource: string } | { email: string },
    expectedState?: TarsEmailHolderState,
  ) => Promise<object | null | undefined>;
  /** Drops the cached auth document of a user this store changed. */
  invalidateAuthUser: (userId: string) => Promise<unknown>;
}

const toPrincipalUser = (user: StoredTarsUser | null): TarsPrincipalUser | null =>
  user && { id: user._id.toString(), tarsId: user.tarsId, idOnTheSource: user.idOnTheSource };

export function createTarsPrincipalStore(methods: TarsPrincipalUserMethods): TarsPrincipalStore {
  return {
    findUserByTarsId: async (tarsId) => toPrincipalUser(await methods.findUser({ tarsId })),
    findUserByEmail: async (email) => toPrincipalUser(await methods.findUser({ email })),
    createUser: async (user) => (await methods.createUser(user, undefined, true)).toString(),
    setSourceId: async (userId, tarsId) => {
      await methods.updateUser(userId, { idOnTheSource: tarsId });
      await methods.invalidateAuthUser(userId);
    },
    claimEmail: (email, tarsId) =>
      claimTarsEmail(
        { email, tarsId },
        { findUser: methods.findUser, updateUser: methods.updateUser },
      ),
  };
}

export interface TarsPrincipalResolverDeps {
  directory: Pick<TarsDirectoryCache, 'get' | 'refresh'>;
  store: TarsPrincipalStore;
  ensureGroupPrincipal: (principal: Pick<TPrincipal, 'idOnTheSource'>) => Promise<string>;
}

type TarsPrincipalInput = Pick<TPrincipal, 'type' | 'source' | 'idOnTheSource'>;

const findAccount = (accounts: readonly TarsAccount[], id: string): TarsAccount | undefined =>
  accounts.find((account) => account.id === id);

/** The account as pwc_tars lists it now; one refresh covers an account created a moment ago. */
async function readActiveAccount(
  directory: TarsPrincipalResolverDeps['directory'],
  id: string,
): Promise<TarsAccount | undefined> {
  const cached = findAccount((await directory.get()).users, id);
  return cached ?? findAccount((await directory.refresh()).users, id);
}

/**
 * Resolves a share target named as a pwc_tars user or group to its LibreChat principal id, or
 * `null` when the grant must be dropped.
 *
 * The request only names the account: who it is comes from the pwc_tars directory, so a caller
 * cannot pair a pwc_tars id with someone else's email. A local account that merely has the same
 * email receives the grant and is left as it is. Writing `tarsId` onto it would let that pwc_tars
 * account sign in as that user, so only pwc_tars sign-in links an existing account. A shadow user
 * of another pwc_tars account that still holds the email is a leftover, since pwc_tars gives an
 * email to one live account: it is moved aside and the account gets its own shadow user.
 */
export function createTarsPrincipalResolver(deps: TarsPrincipalResolverDeps) {
  const { directory, store, ensureGroupPrincipal } = deps;

  return async function resolveTarsPrincipal(
    principal: TarsPrincipalInput,
  ): Promise<string | null> {
    const tarsId = principal.idOnTheSource;
    if (principal.source !== 'tars' || !tarsId) {
      return null;
    }
    if (principal.type === PrincipalType.GROUP) {
      return ensureGroupPrincipal(principal);
    }
    if (principal.type !== PrincipalType.USER) {
      return null;
    }

    const account = await readActiveAccount(directory, tarsId);
    if (!account) {
      logger.warn(`[tarsPrincipal] Dropped a share to an unknown or inactive account [${tarsId}]`);
      return null;
    }

    const linked = await store.findUserByTarsId(account.id);
    if (linked) {
      if (!linked.idOnTheSource) {
        await store.setSourceId(linked.id, account.id);
      }
      return linked.id;
    }

    const email = account.email?.trim().toLowerCase();
    const sameEmail = email ? await store.findUserByEmail(email) : null;
    if (sameEmail && !sameEmail.tarsId) {
      return sameEmail.id;
    }
    if (sameEmail && email && (await store.claimEmail(email, account.id)) === 'taken') {
      logger.warn(
        `[tarsPrincipal] Dropped a share to [${tarsId}]: its email belongs to another account`,
      );
      return null;
    }

    return store.createUser({
      name: account.display_name || account.username,
      email: email || `${account.username || account.id}@tars.local`.toLowerCase(),
      emailVerified: false,
      provider: 'tars',
      tarsId: account.id,
      idOnTheSource: account.id,
    });
  };
}
