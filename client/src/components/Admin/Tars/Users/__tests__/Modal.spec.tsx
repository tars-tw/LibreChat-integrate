import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type {
  TTarsSsoConfig,
  TTarsProvisionInput,
  TTarsProvisionResult,
  TTarsWhitelistAccount,
} from 'librechat-data-provider';
import UserModal from '../Modal';

type ProvisionVars = { id: string; data: TTarsProvisionInput };
type Options<T, V> = {
  onSuccess?: (result: T, variables: V) => void;
  onError?: (error: unknown) => void;
  onSettled?: () => void;
};

const mockShowToast = jest.fn();
const mockProvision = jest.fn();
const mockUpdate = jest.fn();
const mockCreate = jest.fn();
const mockNoop = jest.fn();
let mockResult: Partial<TTarsProvisionResult> = {};
let mockRoleFails = false;

const mockConfig = (
  id: string,
  whitelist: string,
  rest: Partial<TTarsSsoConfig> = {},
): TTarsSsoConfig => ({
  id,
  sso_type_id: '1',
  sso_type_name: 'LDAP',
  status: 1,
  ldap_name: id,
  ldap_whitelist_users: whitelist,
  ...rest,
});
const mockConfigs = [
  mockConfig('kaohsiung', 'yc;mary-ann;amy'),
  mockConfig('taipei', 'tp.one', { ldap_enable_whitelist: true }),
  mockConfig('closed', 'zed', { status: 0 }),
];
const mockAccounts = (usernames: string[]) =>
  usernames.map(
    (username): TTarsWhitelistAccount => ({
      username,
      state: username === 'amy' ? 'active' : 'none',
      groups: [],
    }),
  );

jest.mock('~/data-provider', () => ({
  useTarsSsoConfigsQuery: () => ({ data: mockConfigs }),
  useTarsSsoWhitelistMutation: () => ({ mutate: mockNoop, isLoading: false }),
  useTarsWhitelistAccountsQuery: (_id: string, usernames: string[]) => ({
    data: { users: mockAccounts(usernames), groups: [] },
    isInitialLoading: false,
    isPreviousData: false,
  }),
  useProvisionTarsAdAccountsMutation: ({
    onSuccess,
  }: Options<{ results: Partial<TTarsProvisionResult>[] }, ProvisionVars>) => ({
    isLoading: false,
    mutate: (variables: ProvisionVars) => {
      mockProvision(variables);
      onSuccess?.(
        { results: [{ username: variables.data.usernames[0], message: '', ...mockResult }] },
        variables,
      );
    },
  }),
  useUpdateTarsUserMutation: ({ onSuccess, onError, onSettled }: Options<void, void>) => ({
    isLoading: false,
    mutate: (variables: unknown) => {
      mockUpdate(variables);
      if (mockRoleFails) {
        onError?.(new Error('failed'));
      } else {
        onSuccess?.();
      }
      onSettled?.();
    },
  }),
  useCreateTarsUserMutation: () => ({ mutate: mockCreate, isLoading: false }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

/** The searchable dropdowns have their own tests; here each option is a plain button. */
jest.mock('../Fields', () => ({
  RoleSelect: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange('1')}>
      {'role-admin'}
    </button>
  ),
  GroupSelect: ({
    groups,
    onToggle,
  }: {
    groups: { id: string; name: string }[];
    onToggle: (id: string) => void;
  }) => (
    <>
      {groups.map(({ id, name }) => (
        <button key={id} type="button" onClick={() => onToggle(id)}>
          {name}
        </button>
      ))}
    </>
  ),
}));

const onOpenChange = jest.fn();

const openAdMode = async () => {
  const user = userEvent.setup();
  render(
    <UserModal
      open={true}
      roles={[{ id: 1, name: 'Admin' }]}
      groups={[
        { id: 'manual', name: 'group-manual', is_syncbyad: false },
        { id: 'synced', name: 'group-synced', is_syncbyad: true },
      ]}
      ssoEnabled={true}
      ssoType="1"
      onOpenChange={onOpenChange}
    />,
  );
  await user.click(screen.getByRole('switch', { name: 'com_ui_tars_users_ad_mode' }));
  return user;
};

const save = () => screen.getByRole('button', { name: 'com_ui_save' });
const toastStatus = () =>
  mockShowToast.mock.calls.map(([{ message, status }]) => [message, status]);

describe('UserModal, AD accounts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResult = { status: 'created', user_id: 'new-id' };
    mockRoleFails = false;
  });

  it('offers whitelisted people without an account, however short their name is', async () => {
    await openAdMode();

    expect(screen.getByRole('button', { name: 'yc' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'mary-ann' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'amy' })).toBeNull();
  });

  it('creates the account under the chosen AD, with hand-made groups only', async () => {
    const user = await openAdMode();

    expect(screen.queryByText('group-synced')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'yc' }));
    await user.click(screen.getByText('group-manual'));
    await user.click(save());

    expect(mockProvision).toHaveBeenCalledWith({
      id: 'kaohsiung',
      data: {
        usernames: ['yc'],
        add_group_ids: ['manual'],
        remove_group_ids: [],
        create_missing: true,
      },
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('sets a chosen role once the account exists, and says so when only that fails', async () => {
    mockRoleFails = true;
    const user = await openAdMode();

    await user.click(screen.getByRole('button', { name: 'yc' }));
    await user.click(screen.getByText('role-admin'));
    await user.click(save());

    expect(mockUpdate).toHaveBeenCalledWith({ id: 'new-id', data: { role_id: '1' } });
    expect(toastStatus()).toEqual([['com_ui_tars_users_ad_role_failed', 'error']]);
  });

  it('leaves the role of an existing account alone', async () => {
    mockResult = { status: 'updated', user_id: 'old-id' };
    const user = await openAdMode();

    await user.click(screen.getByRole('button', { name: 'yc' }));
    await user.click(screen.getByText('role-admin'));
    await user.click(save());

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(toastStatus()).toEqual([['com_ui_tars_users_ad_exists:yc', 'warning']]);
  });

  it('stays open with the reason when the account cannot be created', async () => {
    mockResult = { status: 'skipped', message: 'AD 帳號已停用' };
    const user = await openAdMode();

    await user.click(screen.getByRole('button', { name: 'yc' }));
    await user.click(save());

    expect(toastStatus()).toEqual([['AD 帳號已停用', 'error']]);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('asks for an account before sending anything', async () => {
    const user = await openAdMode();

    await user.click(save());

    expect(screen.getByText('com_ui_tars_users_ad_required')).toBeInTheDocument();
    expect(mockProvision).not.toHaveBeenCalled();
  });

  it('takes a typed name that is not listed, but not one that has an account', async () => {
    const user = await openAdMode();
    const search = screen.getByRole('textbox');

    await user.type(search, 'amy');
    expect(screen.queryByRole('button', { name: /ad_use_typed/ })).toBeNull();
    await user.clear(search);
    await user.type(search, 'other.person');
    await user.click(screen.getByRole('button', { name: /ad_use_typed:other.person/ }));
    await user.click(save());

    expect(mockProvision.mock.calls[0][0].data.usernames).toEqual(['other.person']);
  });
});
