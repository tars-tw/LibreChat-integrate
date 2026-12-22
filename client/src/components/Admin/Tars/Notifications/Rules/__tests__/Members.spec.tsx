import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { TTarsNotificationDynamicMember } from 'librechat-data-provider';
import DynamicMembers, { MEMBER_PREVIEW } from '../Members';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

const member = (
  id: string,
  extra: Partial<TTarsNotificationDynamicMember> = {},
): TTarsNotificationDynamicMember => ({
  id,
  name: id,
  status: 'active',
  has_email: true,
  ...extra,
});

describe('DynamicMembers', () => {
  it('says so when nobody is behind the recipient', () => {
    render(<DynamicMembers members={[]} />);
    expect(screen.getByText('com_ui_tars_notif_rule_dynamic_none')).toBeInTheDocument();
  });

  it('names one person without a count', () => {
    const { container } = render(<DynamicMembers members={[member('卓芝吟')]} />);
    expect(container).toHaveTextContent(/^卓芝吟$/);
  });

  it('marks who will not get the mail and counts them', () => {
    const { container } = render(
      <DynamicMembers
        members={[
          member('王小明'),
          member('沒信箱', { has_email: false }),
          member('停用者', { status: 'inactive' }),
          member('ghost', { name: null, status: 'missing', has_email: false }),
        ]}
      />,
    );
    expect(container).toHaveTextContent(
      '王小明、沒信箱com_ui_tars_notif_rule_dynamic_no_email、' +
        '停用者com_ui_tars_notif_rule_dynamic_inactive、com_ui_tars_notif_rule_dynamic_deleted' +
        'com_ui_tars_notif_rule_dynamic_total:4 · com_ui_tars_notif_rule_dynamic_unreachable:3',
    );
  });

  it('folds past the preview and opens on request', async () => {
    const people = Array.from({ length: MEMBER_PREVIEW + 2 }, (_, index) => member(`p${index}`));
    render(<DynamicMembers members={people} />);
    expect(screen.queryByText(/p6/)).not.toBeInTheDocument();
    expect(screen.getByText(/com_ui_tars_notif_rule_dynamic_more:7/)).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'com_ui_show_all' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);

    expect(screen.getByText(/p6/)).toBeInTheDocument();
    expect(screen.getByText(/com_ui_tars_notif_rule_dynamic_total:7/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_collapse' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});
