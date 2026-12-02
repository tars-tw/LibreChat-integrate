import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsTokenUserQuota } from 'librechat-data-provider';
import Quotas from '../Quotas';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const quota = (overrides: Partial<TTarsTokenUserQuota>): TTarsTokenUserQuota => ({
  id: 'q-1',
  domain_id: null,
  user_group_id: null,
  user_id: '3',
  provider: 'openai',
  custom_limit: 1000,
  used_amount: 100,
  total_used_amount: 100,
  reset_type: 'monthly',
  reset_day: 1,
  last_reset_at: null,
  warning_threshold: 0.8,
  status: 'true',
  created_at: null,
  created_by: null,
  updated_at: null,
  updated_by: null,
  username: 'ada',
  email: 'ada@example.com',
  group_name: 'Finance',
  effective_limit: 1000,
  effective_used: 100,
  effective_source: 'personal',
  ...overrides,
});

let mockQuotas: TTarsTokenUserQuota[] = [];

jest.mock('~/data-provider', () => ({
  useTarsTokenQuotasQuery: () => ({ data: mockQuotas, isLoading: false }),
  useTarsTokenReportMembersQuery: () => ({ data: [] }),
  useDeleteTarsTokenQuotaMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useBatchDeleteTarsTokenQuotasMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('../QuotaModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../TokenQuotaInfo', () => ({ __esModule: true, default: () => null }));

const list = () => screen.getByRole('list', { name: 'com_ui_tars_quota_tab_users' });

describe('Quotas', () => {
  beforeEach(() => {
    mockQuotas = [
      quota({}),
      quota({ id: 'q-2', user_id: '4', username: 'bo', used_amount: 850 }),
      quota({ id: 'q-3', user_id: '5', username: 'cy', used_amount: 1200 }),
    ];
  });

  it('explains the fallback and offers to set one when there are no quotas', () => {
    mockQuotas = [];
    render(<Quotas options={undefined} />);
    expect(screen.getByText('com_ui_tars_quota_empty')).toBeVisible();
    expect(screen.getByText('com_ui_tars_quota_empty_hint')).toBeVisible();
  });

  it('shows each quota with its spend against the ceiling', () => {
    render(<Quotas options={undefined} />);
    const rows = within(list()).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('10%')).toBeVisible();
    expect(within(rows[1]).getByText('85%')).toBeVisible();
    expect(within(rows[2]).getByText('120%')).toBeVisible();
  });

  it('narrows to the quotas near or over their ceiling', async () => {
    const user = userEvent.setup();
    render(<Quotas options={undefined} />);
    await user.click(screen.getByRole('radio', { name: /com_ui_tars_quota_state_warning 1/ }));
    expect(within(list()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list()).getByText('bo')).toBeVisible();

    await user.click(screen.getByRole('radio', { name: /com_ui_tars_quota_state_exceeded 1/ }));
    expect(within(list()).getByText('cy')).toBeVisible();
  });

  it('shows the bulk actions only once a row is selected', async () => {
    const user = userEvent.setup();
    render(<Quotas options={undefined} />);
    expect(
      screen.queryByRole('button', { name: /com_ui_tars_quota_batch_delete/ }),
    ).not.toBeInTheDocument();

    await user.click(within(list()).getAllByRole('checkbox')[0]);
    expect(screen.getByText('com_ui_tars_audit_selected_count:1')).toBeVisible();
    expect(screen.getByRole('button', { name: /com_ui_tars_quota_batch_delete/ })).toBeVisible();
  });
});
