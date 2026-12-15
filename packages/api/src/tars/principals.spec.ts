import { PrincipalType } from 'librechat-data-provider';
import type { TarsPrincipalUser, TarsShadowUser, TarsPrincipalStore } from './principals';
import type { TarsAccount } from './users';
import { createTarsPrincipalResolver, createTarsPrincipalStore } from './principals';
import { createTarsDirectoryCache } from './directory';

const account = (id: string, fields: Partial<TarsAccount> = {}): TarsAccount => ({
  id,
  username: id,
  email: null,
  role_id: null,
  user_group_id: null,
  display_name: null,
  status: 'active',
  ...fields,
});

function setup(accounts: TarsAccount[], users: Array<TarsPrincipalUser & { email: string }> = []) {
  const fetchUsers = jest.fn(async () => accounts);
  const directory = createTarsDirectoryCache({ fetchUsers, fetchGroups: async () => [] }, 60_000);
  const created: TarsShadowUser[] = [];
  const store: TarsPrincipalStore = {
    findUserByTarsId: async (tarsId) => users.find((user) => user.tarsId === tarsId) ?? null,
    findUserByEmail: async (email) => users.find((user) => user.email === email) ?? null,
    createUser: async (user) => {
      created.push(user);
      return `created-${user.tarsId}`;
    },
    setSourceId: jest.fn(async () => undefined),
    claimEmail: jest.fn(async () => 'released' as const),
  };
  const ensureGroupPrincipal = jest.fn(async () => 'group-id');
  const resolve = createTarsPrincipalResolver({ directory, store, ensureGroupPrincipal });
  return { resolve, store, created, fetchUsers, ensureGroupPrincipal };
}

const user = (idOnTheSource?: string) => ({
  type: PrincipalType.USER,
  source: 'tars' as const,
  idOnTheSource,
});

describe('createTarsPrincipalResolver', () => {
  it('leaves other sources and principals without an account id alone', async () => {
    const { resolve, fetchUsers } = setup([account('a1')]);

    await expect(resolve({ ...user('a1'), source: 'entra' })).resolves.toBeNull();
    await expect(resolve(user())).resolves.toBeNull();
    await expect(resolve({ ...user('a1'), type: PrincipalType.ROLE })).resolves.toBeNull();
    expect(fetchUsers).not.toHaveBeenCalled();
  });

  it('hands a group to the group sync without reading accounts', async () => {
    const { resolve, ensureGroupPrincipal, fetchUsers } = setup([]);
    const group = { type: PrincipalType.GROUP, source: 'tars' as const, idOnTheSource: 'g1' };

    await expect(resolve(group)).resolves.toBe('group-id');
    expect(ensureGroupPrincipal).toHaveBeenCalledWith(group);
    expect(fetchUsers).not.toHaveBeenCalled();
  });

  it('creates the shadow user from the directory entry', async () => {
    const { resolve, created } = setup([
      account('a1', { username: 'amy', email: ' Amy@Example.com ', display_name: 'Amy' }),
    ]);

    await expect(resolve(user('a1'))).resolves.toBe('created-a1');
    expect(created).toEqual([
      {
        name: 'Amy',
        email: 'amy@example.com',
        emailVerified: false,
        provider: 'tars',
        tarsId: 'a1',
        idOnTheSource: 'a1',
      },
    ]);
  });

  it('drops an inactive or unknown account after refreshing the directory once', async () => {
    const { resolve, created, fetchUsers } = setup([account('a1', { status: 'disabled' })]);

    await expect(resolve(user('a1'))).resolves.toBeNull();
    await expect(resolve(user('missing'))).resolves.toBeNull();
    /** One cached read, then one refresh per miss. */
    expect(fetchUsers).toHaveBeenCalledTimes(3);
    expect(created).toEqual([]);
  });

  it('returns the linked user and records a missing source id', async () => {
    const { resolve, store } = setup(
      [account('a1', { email: 'amy@example.com' })],
      [{ id: 'u1', tarsId: 'a1', email: 'amy@example.com' }],
    );

    await expect(resolve(user('a1'))).resolves.toBe('u1');
    expect(store.setSourceId).toHaveBeenCalledWith('u1', 'a1');
  });

  it('grants to an unlinked local user with the same email and changes nothing on it', async () => {
    const { resolve, store, created } = setup(
      [account('a1', { email: 'amy@example.com' })],
      [{ id: 'local', email: 'amy@example.com' }],
    );

    await expect(resolve(user('a1'))).resolves.toBe('local');
    expect(store.setSourceId).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it("moves a deleted account's shadow user off the email and creates the new account", async () => {
    const { resolve, store, created } = setup(
      [account('a2', { email: 'Amy@Example.com' })],
      [{ id: 'u1', tarsId: 'a1', email: 'amy@example.com' }],
    );

    await expect(resolve(user('a2'))).resolves.toBe('created-a2');
    expect(store.claimEmail).toHaveBeenCalledWith('amy@example.com', 'a2');
    expect(created).toEqual([expect.objectContaining({ tarsId: 'a2', email: 'amy@example.com' })]);
  });

  it('drops the share when an account the claim cannot move holds the email', async () => {
    const { resolve, store, created } = setup(
      [account('a2', { email: 'amy@example.com' })],
      [{ id: 'u1', tarsId: 'a1', email: 'amy@example.com' }],
    );
    jest.mocked(store.claimEmail).mockResolvedValue('taken');

    await expect(resolve(user('a2'))).resolves.toBeNull();
    expect(created).toEqual([]);
  });

  it('claims nothing when nobody holds the email', async () => {
    const { resolve, store } = setup([account('a2', { email: 'amy@example.com' })]);

    await expect(resolve(user('a2'))).resolves.toBe('created-a2');
    expect(store.claimEmail).not.toHaveBeenCalled();
  });

  it('fails the share when pwc_tars cannot be read', async () => {
    const directory = { get: jest.fn().mockRejectedValue(new Error('down')), refresh: jest.fn() };
    const { store, ensureGroupPrincipal } = setup([]);
    const resolve = createTarsPrincipalResolver({ directory, store, ensureGroupPrincipal });

    await expect(resolve(user('a1'))).rejects.toThrow('down');
  });
});

describe('createTarsPrincipalStore', () => {
  it('invalidates the cached auth document of the user it links', async () => {
    const methods = {
      findUser: jest.fn(async () => ({ _id: { toString: () => 'u1' }, tarsId: 'a1' })),
      createUser: jest.fn(async () => ({ toString: () => 'u2' })),
      updateUser: jest.fn(async () => undefined),
      invalidateAuthUser: jest.fn(async () => undefined),
    };
    const store = createTarsPrincipalStore(methods);

    await expect(store.findUserByTarsId('a1')).resolves.toEqual({
      id: 'u1',
      tarsId: 'a1',
      idOnTheSource: undefined,
    });
    await store.setSourceId('u1', 'a1');
    expect(methods.updateUser).toHaveBeenCalledWith('u1', { idOnTheSource: 'a1' });
    expect(methods.invalidateAuthUser).toHaveBeenCalledWith('u1');
  });

  it('moves a stale shadow user off an email only while it still holds it', async () => {
    const methods = {
      findUser: jest.fn(async () => ({
        _id: { toString: () => 'stale' },
        email: 'amy@example.com',
        provider: 'tars',
        tarsId: 'deleted',
      })),
      createUser: jest.fn(async () => ({ toString: () => 'u2' })),
      updateUser: jest.fn(async () => ({})),
      invalidateAuthUser: jest.fn(async () => undefined),
    };
    const store = createTarsPrincipalStore(methods);

    await expect(store.claimEmail('amy@example.com', 'a2')).resolves.toBe('released');
    expect(methods.updateUser).toHaveBeenCalledWith(
      'stale',
      { email: 'deleted@released.tars.local' },
      { provider: 'tars', tarsId: 'deleted', email: 'amy@example.com' },
    );
  });
});
