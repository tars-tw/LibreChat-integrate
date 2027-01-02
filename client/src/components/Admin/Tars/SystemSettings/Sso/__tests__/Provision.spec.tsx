import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type {
  TTarsSsoConfig,
  TTarsProvisionInput,
  TTarsWhitelistGroup,
  TTarsWhitelistAccount,
  TTarsProvisionResponse,
} from 'librechat-data-provider';
import type { ProvisionMode } from '../Provision';
import type { WhitelistRow } from '../rows';
import ProvisionModal from '../Provision';

type ProvisionVars = { id: string; data: TTarsProvisionInput };
type ProvisionOptions = {
  onSuccess: (result: TTarsProvisionResponse, variables: ProvisionVars) => void;
};

const response: TTarsProvisionResponse = {
  results: [
    { username: 'new', status: 'created', reason: null, message: '' },
    { username: 'gone', status: 'skipped', reason: 'not_found', message: 'AD 查無此帳號' },
    {
      username: 'disabled',
      status: 'updated',
      reason: null,
      message: '',
      user_id: 'u-disabled',
      account_status: 'inactive',
    },
  ],
  summary: { created: 1, updated: 1, unchanged: 0, skipped: 1, failed: 0 },
};
const mockProvision = jest.fn();
const mockBulkUpdate = jest.fn();

jest.mock('~/data-provider', () => ({
  useProvisionTarsAdAccountsMutation: ({ onSuccess }: ProvisionOptions) => ({
    isLoading: false,
    mutate: (variables: ProvisionVars) => {
      mockProvision(variables);
      onSuccess(response, variables);
    },
  }),
  useBulkUpdateTarsUsersMutation: () => ({ mutate: mockBulkUpdate, isLoading: false }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

const group = (id: string, rest: Partial<TTarsWhitelistGroup> = {}): TTarsWhitelistGroup => ({
  id,
  name: `group-${id}`,
  synced: false,
  enabled: true,
  admin: false,
  ...rest,
});
const A = group('a');
const B = group('b');
const ADMIN = group('admin', { admin: true });

const row = (
  username: string,
  state: TTarsWhitelistAccount['state'],
  groups: TTarsWhitelistGroup[] = [],
): WhitelistRow => ({
  username,
  displayName: '',
  ou: '',
  email: '',
  missing: false,
  account: { username, state, groups },
});

const config: TTarsSsoConfig = {
  id: 'cfg-1',
  sso_type_id: '1',
  sso_type_name: 'LDAP',
  status: 1,
};

const onDone = jest.fn();

const renderModal = (mode: ProvisionMode, rows: WhitelistRow[], allRows = rows) =>
  render(
    <ProvisionModal
      config={config}
      mode={mode}
      rows={rows}
      allRows={allRows}
      groups={[A, B, ADMIN]}
      onDone={onDone}
      onOpenChange={jest.fn()}
    />,
  );

const button = (name: RegExp | string) => screen.getByRole('button', { name });
const groupBox = (name: string) => screen.getByRole('checkbox', { name });
const sent = (): TTarsProvisionInput => mockProvision.mock.calls[0][0].data;

describe('ProvisionModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('handles only the people just added unless everyone is chosen', async () => {
    const user = userEvent.setup();
    const added = [row('new', 'none')];
    const { unmount } = renderModal('saved', added, [row('old', 'active'), ...added]);
    await user.click(groupBox('group-b'));
    await user.click(button('com_ui_tars_sso_provision_submit_create_join:1'));
    expect(sent()).toEqual({
      usernames: ['new'],
      add_group_ids: ['b'],
      remove_group_ids: [],
      create_missing: true,
    });
    expect(onDone).toHaveBeenCalledWith(['new']);
    unmount();

    mockProvision.mockClear();
    renderModal('saved', added, [row('old', 'active'), ...added]);
    await user.click(screen.getByRole('radio', { name: /target_all:2/ }));
    await user.click(button('com_ui_tars_sso_provision_submit_create:1'));
    expect(sent().usernames).toEqual(['old', 'new']);
  });

  it('takes people out of a group without creating accounts', async () => {
    const user = userEvent.setup();
    renderModal('groups', [row('old', 'active', [A]), row('new', 'none')]);

    expect(button('com_ui_tars_sso_provision_submit_apply')).toBeDisabled();
    expect(groupBox('group-a')).toBePartiallyChecked();
    await user.click(groupBox('group-a'));
    await user.click(groupBox('group-a'));
    await user.click(button('com_ui_tars_sso_provision_submit_apply'));

    expect(sent()).toEqual({
      usernames: ['old', 'new'],
      add_group_ids: [],
      remove_group_ids: ['a'],
      create_missing: false,
    });
  });

  it('moves someone from one group to another in one go', async () => {
    const user = userEvent.setup();
    renderModal('groups', [row('old', 'active', [A])]);

    expect(groupBox('group-a')).toBeChecked();
    await user.click(groupBox('group-a'));
    await user.click(groupBox('group-b'));
    await user.click(button('com_ui_tars_sso_provision_submit_apply'));

    expect(sent()).toMatchObject({ add_group_ids: ['b'], remove_group_ids: ['a'] });
  });

  it('leaves missing accounts alone when the switch is turned off', async () => {
    const user = userEvent.setup();
    renderModal('groups', [row('old', 'active'), row('new', 'none')]);

    await user.click(groupBox('group-a'));
    await user.click(screen.getByRole('switch'));
    await user.click(button('com_ui_tars_sso_provision_submit_apply'));

    expect(sent().create_missing).toBe(false);
  });

  it('returns to no change after a full round of clicks', async () => {
    const user = userEvent.setup();
    renderModal('groups', [row('one', 'active', [A]), row('two', 'active')]);

    for (let clicks = 0; clicks < 3; clicks++) {
      await user.click(groupBox('group-a'));
    }

    expect(groupBox('group-a')).toBePartiallyChecked();
    expect(button('com_ui_tars_sso_provision_submit_apply')).toBeDisabled();
  });

  it('asks for a second confirmation before adding to an admin group', async () => {
    const user = userEvent.setup();
    renderModal('groups', [row('old', 'active')]);

    await user.click(groupBox('group-admin'));
    expect(button('com_ui_tars_sso_provision_submit_apply')).toBeDisabled();
    await user.click(
      screen.getByRole('checkbox', { name: 'com_ui_tars_sso_provision_admin_confirm' }),
    );
    expect(button('com_ui_tars_sso_provision_submit_apply')).toBeEnabled();
  });

  it('offers no change for same-name accounts of someone else', () => {
    renderModal('groups', [row('local', 'local')]);

    expect(groupBox('group-a')).toBeDisabled();
    expect(button('com_ui_tars_sso_provision_submit_apply')).toBeDisabled();
  });

  it('lists the reasons first and offers to enable accounts that are still disabled', async () => {
    const user = userEvent.setup();
    renderModal('create', [row('new', 'none')]);
    await user.click(button('com_ui_tars_sso_provision_submit_create:1'));

    const [, first] = screen.getAllByRole('row');
    expect(first).toHaveTextContent('AD 查無此帳號');

    await user.click(button('com_ui_tars_sso_provision_enable'));
    expect(mockBulkUpdate).toHaveBeenCalledWith({
      ids: ['u-disabled'],
      updates: { status: 'active' },
    });
  });
});
