import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createMethods, createModels } from '@librechat/data-schemas';
import type { IUser } from '@librechat/data-schemas';
import type { TarsEmailClaimDeps } from './shadow';
import { claimTarsEmail, releasedTarsEmail } from './shadow';

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createMethods>;
let deps: TarsEmailClaimDeps;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  await mongoose.models.User.syncIndexes();
  methods = createMethods(mongoose);
  deps = { findUser: methods.findUser, updateUser: methods.updateUser };
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer?.stop();
});

afterEach(async () => {
  await mongoose.models.User.deleteMany({});
});

const createShadow = async (data: Partial<IUser>): Promise<IUser> =>
  (await methods.createUser(
    { provider: 'tars', emailVerified: true, ...data } as IUser,
    undefined,
    true,
    true,
  )) as IUser;

const emailOf = async (user: IUser): Promise<string | undefined> =>
  (await methods.findUser({ _id: user._id }))?.email;

describe('claimTarsEmail', () => {
  it('reproduces the failure: the unique email index refuses a re-created account', async () => {
    await createShadow({ email: 'harry@pwc.com', tarsId: 'deleted-id' });

    await expect(createShadow({ email: 'harry@pwc.com', tarsId: 'new-id' })).rejects.toMatchObject({
      code: 11000,
    });
  });

  it('lets a re-created account sign in by moving the deleted account’s shadow user aside', async () => {
    const stale = await createShadow({ email: 'harry@pwc.com', tarsId: 'deleted-id' });

    const claim = await claimTarsEmail({ email: 'Harry@PwC.com', tarsId: 'new-id' }, deps);

    expect(claim).toBe('released');
    expect(await emailOf(stale)).toBe(releasedTarsEmail('deleted-id'));
    await expect(createShadow({ email: 'harry@pwc.com', tarsId: 'new-id' })).resolves.toMatchObject(
      { email: 'harry@pwc.com', tarsId: 'new-id' },
    );
  });

  it('keeps the stale shadow user and its id, so its data never reaches the new account', async () => {
    const stale = await createShadow({ email: 'harry@pwc.com', tarsId: 'deleted-id' });

    await claimTarsEmail({ email: 'harry@pwc.com', tarsId: 'new-id' }, deps);

    expect(await methods.findUser({ tarsId: 'deleted-id' })).toMatchObject({
      _id: stale._id,
      email: releasedTarsEmail('deleted-id'),
    });
  });

  it('frees an email a live account moved away from, for the account that now has it', async () => {
    const moved = await createShadow({ email: 'shared@pwc.com', tarsId: 'moved-id' });
    const user = await createShadow({ email: 'old@pwc.com', tarsId: 'current-id' });

    const claim = await claimTarsEmail(
      { email: 'shared@pwc.com', tarsId: 'current-id', user },
      deps,
    );

    expect(claim).toBe('released');
    expect(await emailOf(moved)).toBe(releasedTarsEmail('moved-id'));
    await methods.updateUser(String(user._id), { email: 'shared@pwc.com' });
    expect(await emailOf(user)).toBe('shared@pwc.com');
  });

  it('reads nothing when the signed-in user already holds the email', async () => {
    const user = await createShadow({ email: 'same@pwc.com', tarsId: 'current-id' });
    const findUser = jest.spyOn(deps, 'findUser');

    const claim = await claimTarsEmail({ email: 'Same@pwc.com', tarsId: 'current-id', user }, deps);

    expect(claim).toBe('free');
    expect(findUser).not.toHaveBeenCalled();
    findUser.mockRestore();
  });

  it('is free when nobody holds the email', async () => {
    await expect(claimTarsEmail({ email: 'new@pwc.com', tarsId: 'new-id' }, deps)).resolves.toBe(
      'free',
    );
  });

  it('leaves an account from another provider alone', async () => {
    const local = await createShadow({ email: 'local@pwc.com', provider: 'local' });

    const claim = await claimTarsEmail({ email: 'local@pwc.com', tarsId: 'new-id' }, deps);

    expect(claim).toBe('taken');
    expect(await emailOf(local)).toBe('local@pwc.com');
  });

  it('leaves a tars user with no pwc_tars id alone', async () => {
    const unlinked = await createShadow({ email: 'unlinked@pwc.com' });

    const claim = await claimTarsEmail({ email: 'unlinked@pwc.com', tarsId: 'new-id' }, deps);

    expect(claim).toBe('taken');
    expect(await emailOf(unlinked)).toBe('unlinked@pwc.com');
  });

  it('moves nothing when the holder changed between the read and the write', async () => {
    const stale = await createShadow({ email: 'race@pwc.com', tarsId: 'deleted-id' });
    const raced: TarsEmailClaimDeps = {
      findUser: deps.findUser,
      updateUser: async (userId, data, expectedState) => {
        await methods.updateUser(userId, { email: 'elsewhere@pwc.com' });
        return deps.updateUser(userId, data, expectedState);
      },
    };

    const claim = await claimTarsEmail({ email: 'race@pwc.com', tarsId: 'new-id' }, raced);

    expect(claim).toBe('free');
    expect(await emailOf(stale)).toBe('elsewhere@pwc.com');
  });
});
