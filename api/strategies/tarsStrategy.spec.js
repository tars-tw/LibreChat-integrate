// --- Mocks ---
jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@librechat/api', () => ({
  authenticateTars: jest.fn(),
  claimTarsEmail: jest.fn(),
  TarsLicenseError: class TarsLicenseError extends Error {
    constructor(message, licenseStatus, errorCode) {
      super(message);
      this.name = 'TarsLicenseError';
      this.licenseStatus = licenseStatus;
      this.errorCode = errorCode;
    }
  },
  tarsLoginAttemptOf: jest.fn((error) => error?.attempt),
  isEnabled: jest.fn((value) => value === true || value === 'true'),
  isEmailDomainAllowed: jest.fn(() => true),
  getBalanceConfig: jest.fn(() => ({ enabled: false })),
  resolveAppConfigForUser: jest.fn(async () => ({})),
  isTarsAdminUser: jest.fn((user, adminRoleIds = [1]) =>
    [user?.tarsRoleId, ...(user?.tarsRoleIds ?? [])].some(
      (roleId) => roleId != null && adminRoleIds.includes(roleId),
    ),
  ),
  flattenTarsMenuKeys: jest.fn((items) => items.map((item) => item.dom_id).filter(Boolean)),
}));

jest.mock('~/models', () => ({
  findUser: jest.fn(),
  createUser: jest.fn(),
  updateUser: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn().mockResolvedValue({}),
}));

// Mock passport-local to capture the verify callback
let verifyCallback;
jest.mock('passport-local', () => ({
  Strategy: jest.fn().mockImplementation((options, verify) => {
    verifyCallback = verify;
    return { name: 'tars', options, verify };
  }),
}));

process.env.TARS_AUTH_URL = 'http://localhost:5000';

const { ErrorTypes } = require('librechat-data-provider');
const {
  claimTarsEmail,
  authenticateTars,
  TarsLicenseError,
  isEmailDomainAllowed,
} = require('@librechat/api');
const { findUser, createUser, updateUser } = require('~/models');

// Load once so the verify callback is captured against our persistent mocks
require('./tarsStrategy');

const callVerify = (username, password, useSso = false) =>
  new Promise((resolve, reject) => {
    const req = { body: { use_sso: useSso } };
    verifyCallback(req, username, password, (err, user, info) => {
      if (err) return reject(err);
      resolve({ user, info, req });
    });
  });

const adminTarsUser = {
  id: 'tars-uuid-1',
  username: 'jdoe',
  email: 'jdoe@example.com',
  name: 'John Doe',
  status: 'active',
  licenseStatus: 'activate',
  roleId: 1,
  roleIds: [1],
  groupIds: 'g1,g2',
  menuItems: [{ id: 100, dom_id: 'chat-application', url: '/dashboard' }],
  librechatMenuKeys: ['admin.users', 'admin.groups'],
};

const guestTarsUser = { ...adminTarsUser, roleId: 99, roleIds: [99] };

describe('tarsStrategy', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    findUser.mockReset().mockResolvedValue(null);
    createUser.mockReset().mockResolvedValue('newUserId');
    updateUser.mockReset().mockImplementation(async (id, user) => ({ _id: id, ...user }));
    isEmailDomainAllowed.mockReset().mockReturnValue(true);
    authenticateTars.mockReset();
    claimTarsEmail.mockReset().mockResolvedValue('free');
  });

  it('rejects with AUTH_FAILED when pwc_tars returns null', async () => {
    authenticateTars.mockResolvedValue(null);
    const { user, info } = await callVerify('jdoe', 'wrong');
    expect(user).toBe(false);
    expect(info.message).toBe(ErrorTypes.AUTH_FAILED);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('creates a shadow user with mapped ADMIN role and stores the tars context', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);

    const { user } = await callVerify('jdoe', 'secret');

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'tars',
        tarsId: 'tars-uuid-1',
        idOnTheSource: 'tars-uuid-1',
        username: 'jdoe',
        email: 'jdoe@example.com',
        role: 'ADMIN',
        emailVerified: true,
        tarsStatus: 'active',
        tarsRoleId: 1,
        tarsRoleIds: [1],
        tarsGroupIds: 'g1,g2',
        tarsMenuItems: adminTarsUser.menuItems,
        tarsMenuKeys: ['chat-application'],
        tarsAdminMenuKeys: ['admin.users', 'admin.groups'],
      }),
      expect.anything(),
    );
    expect(user._id).toBe('newUserId');
  });

  it('maps a non-admin role_id to USER', async () => {
    authenticateTars.mockResolvedValue(guestTarsUser);

    await callVerify('jdoe', 'secret');

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'USER', tarsRoleId: 99 }),
      expect.anything(),
    );
  });

  it.each([
    ['their own role is not', 99],
    ['they have no role of their own', null],
  ])('maps an admin role from an enabled group to ADMIN when %s', async (_case, roleId) => {
    authenticateTars.mockResolvedValue({ ...adminTarsUser, roleId, roleIds: [99, 1] });

    await callVerify('jdoe', 'secret');

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'ADMIN', tarsRoleId: roleId, tarsRoleIds: [99, 1] }),
      expect.anything(),
    );
  });

  it('updates an existing tars user and re-applies pwc_tars role (governance)', async () => {
    authenticateTars.mockResolvedValue(guestTarsUser);
    findUser.mockResolvedValue({
      _id: 'existing-id',
      provider: 'tars',
      tarsId: 'tars-uuid-1',
      role: 'ADMIN',
    });

    await callVerify('jdoe', 'secret');

    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith(
      'existing-id',
      expect.objectContaining({
        provider: 'tars',
        tarsId: 'tars-uuid-1',
        idOnTheSource: 'tars-uuid-1',
        email: 'jdoe@example.com',
        role: 'USER',
        tarsRoleId: 99,
        tarsMenuKeys: ['chat-application'],
        tarsAdminMenuKeys: ['admin.users', 'admin.groups'],
      }),
    );
  });

  it('replaces an empty stored name with the name pwc_tars reports', async () => {
    authenticateTars.mockResolvedValue({ ...guestTarsUser, name: 'jdoe' });
    findUser.mockResolvedValue({
      _id: 'existing-id',
      provider: 'tars',
      tarsId: 'tars-uuid-1',
      name: '',
    });

    await callVerify('jdoe', 'secret');

    expect(updateUser).toHaveBeenCalledWith(
      'existing-id',
      expect.objectContaining({ name: 'jdoe' }),
    );
  });

  it('rejects when an existing user belongs to a different provider', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);
    findUser.mockResolvedValue({ _id: 'x', provider: 'local', tarsId: 'tars-uuid-1' });

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe(ErrorTypes.AUTH_FAILED);
  });

  it('frees the email before creating the shadow user, so a re-created account can sign in', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);
    claimTarsEmail.mockResolvedValue('released');

    const { user } = await callVerify('jdoe', 'secret');

    expect(claimTarsEmail).toHaveBeenCalledWith(
      { email: 'jdoe@example.com', tarsId: 'tars-uuid-1', user: null },
      { findUser, updateUser },
    );
    expect(claimTarsEmail.mock.invocationCallOrder[0]).toBeLessThan(
      createUser.mock.invocationCallOrder[0],
    );
    expect(user._id).toBe('newUserId');
  });

  it('frees the new email for an existing user before updating it', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);
    const existing = {
      _id: 'existingId',
      provider: 'tars',
      tarsId: 'tars-uuid-1',
      email: 'old@x.com',
    };
    findUser.mockResolvedValue(existing);

    await callVerify('jdoe', 'secret');

    expect(claimTarsEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'jdoe@example.com', tarsId: 'tars-uuid-1', user: existing }),
      { findUser, updateUser },
    );
    expect(claimTarsEmail.mock.invocationCallOrder[0]).toBeLessThan(
      updateUser.mock.invocationCallOrder[0],
    );
  });

  it('refuses the sign-in without writing when another provider holds the email', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);
    claimTarsEmail.mockResolvedValue('taken');

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe(ErrorTypes.AUTH_FAILED);
    expect(createUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('blocks login when the email domain is not allowed', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);
    isEmailDomainAllowed.mockReturnValue(false);

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe('Email domain not allowed');
    expect(createUser).not.toHaveBeenCalled();
  });

  it('blocks a non-active tars user', async () => {
    authenticateTars.mockResolvedValue({ ...adminTarsUser, status: 'inactive' });

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe(ErrorTypes.AUTH_FAILED);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('blocks login when the pwc_tars license is not active', async () => {
    authenticateTars.mockResolvedValue({ ...adminTarsUser, licenseStatus: 'deactivate' });

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe('pwc_tars license is not active');
    expect(info.licenseStatus).toBe('deactivate');
    expect(createUser).not.toHaveBeenCalled();
  });

  it('blocks login with a licence-specific message when pwc_tars has no valid licence at all (correct credentials, missing/undecryptable license.key)', async () => {
    authenticateTars.mockRejectedValue(
      new TarsLicenseError('授權資訊不存在', 'deactivate', 'LICENSE_NOT_FOUND'),
    );

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info.message).toBe('pwc_tars license is not active');
    expect(info.licenseStatus).toBe('deactivate');
    expect(info.message).not.toBe(ErrorTypes.AUTH_FAILED);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('hands pwc_tars lockout state to the login page instead of failing the request', async () => {
    const attempt = { code: 'TARS_LOGIN_ACCOUNT_LOCKED', retryAfterSeconds: 840 };
    authenticateTars.mockRejectedValue(Object.assign(new Error('locked'), { attempt }));

    const { user, info } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(info).toEqual({ message: ErrorTypes.AUTH_FAILED, ...attempt });
    expect(createUser).not.toHaveBeenCalled();
  });

  it('forwards use_sso to authenticateTars when the LDAP option is checked', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);

    await callVerify('jdoe', 'secret', true);

    expect(authenticateTars).toHaveBeenCalledWith('jdoe', 'secret', true);
  });

  it('defaults to local (use_sso false) when the option is not set', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);

    await callVerify('jdoe', 'secret');

    expect(authenticateTars).toHaveBeenCalledWith('jdoe', 'secret', false);
  });

  it("hands pwc_tars's session lifetime to the login controller, not to the user record", async () => {
    const sessionLifetimeMs = 12 * 60 * 60 * 1000;
    authenticateTars.mockResolvedValue({ ...adminTarsUser, sessionLifetimeMs });

    const { user, req } = await callVerify('jdoe', 'secret');

    expect(req.sessionExpiresIn).toBe(sessionLifetimeMs);
    expect(user).not.toHaveProperty('sessionLifetimeMs');
    expect(updateUser.mock.calls[0][1]).not.toHaveProperty('sessionLifetimeMs');
  });

  it('sets no session lifetime when pwc_tars sent none', async () => {
    authenticateTars.mockResolvedValue(adminTarsUser);

    const { req } = await callVerify('jdoe', 'secret');

    expect(req.sessionExpiresIn).toBeUndefined();
  });

  it('sets no session lifetime on a refused login', async () => {
    authenticateTars.mockResolvedValue({
      ...adminTarsUser,
      status: 'inactive',
      sessionLifetimeMs: 3600000,
    });

    const { user, req } = await callVerify('jdoe', 'secret');

    expect(user).toBe(false);
    expect(req.sessionExpiresIn).toBeUndefined();
  });
});
