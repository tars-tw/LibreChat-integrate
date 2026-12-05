import { renderHook } from '@testing-library/react';
import { SystemRoles } from 'librechat-data-provider';
import type { TUser } from 'librechat-data-provider';
import { useTarsAdminAccess } from '../useTarsMenuAccess';

let mockUser: Partial<TUser> | undefined;

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ user: mockUser }),
}));

const access = (user: Partial<TUser>) => {
  mockUser = user;
  return renderHook(() => useTarsAdminAccess()).result.current;
};

describe('useTarsAdminAccess', () => {
  it('never opens an admin-only page from a role grant, and opens the grantable ones', () => {
    const { hasKey, hasAny, grantedKeys } = access({
      role: SystemRoles.USER,
      provider: 'tars',
      tarsAdminMenuKeys: [
        'admin.users',
        'admin.model_keys',
        'audit.messages',
        'admin.model_management',
        'datasource.databases',
      ],
    });

    expect(hasKey('admin.users')).toBe(false);
    expect(hasKey('admin.model_keys')).toBe(false);
    expect(hasKey('audit.messages')).toBe(true);
    expect(hasKey('admin.model_management')).toBe(true);
    expect(hasKey('datasource.databases')).toBe(true);
    expect(hasAny).toBe(true);
    expect([...grantedKeys].sort()).toEqual(
      ['admin.model_management', 'audit.messages', 'datasource.databases'].sort(),
    );
  });

  it('shows no admin menu to a user granted only admin-only pages', () => {
    expect(
      access({ role: SystemRoles.USER, provider: 'tars', tarsAdminMenuKeys: ['admin.users'] })
        .hasAny,
    ).toBe(false);
  });

  it('opens everything to a tars admin', () => {
    const { hasKey, hasAny } = access({ role: SystemRoles.ADMIN, provider: 'tars' });
    expect(hasKey('admin.users')).toBe(true);
    expect(hasAny).toBe(true);
  });
});
