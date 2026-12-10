import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsTokenUserQuota, TTarsTokenPersonProviderUsage } from 'librechat-data-provider';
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
const mockRefetch = jest.fn();
let mockRecent: {
  data: TTarsTokenPersonProviderUsage[] | undefined;
  isFetching: boolean;
  isError: boolean;
  refetch: () => void;
} = { data: [], isFetching: false, isError: false, refetch: mockRefetch };
const mockRecentQuery = jest.fn();

const usage = (
  userId: string,
  byProvider: Partial<TTarsTokenPersonProviderUsage['usage_by_provider']>,
): TTarsTokenPersonProviderUsage => {
  const usageByProvider = { openai: 0, gemini: 0, anthropic: 0, other: 0, ...byProvider };
  return {
    user_id: userId,
    log_count: 1,
    total_tokens: Object.values(usageByProvider).reduce((sum, value) => sum + value, 0),
    usage_by_provider: usageByProvider,
  };
};

jest.mock('~/data-provider', () => ({
  useTarsTokenQuotasQuery: () => ({ data: mockQuotas, isLoading: false }),
  useTarsTokenReportProvidersQuery: (query: unknown) => {
    mockRecentQuery(query);
    return mockRecent;
  },
  useDeleteTarsTokenQuotaMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useBatchDeleteTarsTokenQuotasMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('../QuotaModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../TokenQuotaInfo', () => ({ __esModule: true, default: () => null }));

const list = () => screen.getByRole('list', { name: 'com_ui_tars_quota_tab_users' });

describe('Quotas', () => {
  beforeEach(() => {
    mockRecent = { data: [], isFetching: false, isError: false, refetch: mockRefetch };
    mockRecentQuery.mockClear();
    mockRefetch.mockClear();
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

  describe('last 30 days column', () => {
    const recentCell = (row: HTMLElement) =>
      within(row).getByText(/com_ui_tars_quota_recent_card/).parentElement as HTMLElement;

    it('asks once for everyone listed and shows each row its own provider', () => {
      mockQuotas = [
        quota({ id: 'q-1', user_id: '3', provider: 'openai' }),
        quota({ id: 'q-2', user_id: '3', provider: 'gemini' }),
        quota({ id: 'q-3', user_id: '4', username: 'bo', provider: 'anthropic' }),
      ];
      mockRecent.data = [
        usage('3', { openai: 600000, gemini: 300, other: 9000 }),
        usage('4', { openai: 5 }),
      ];
      render(<Quotas options={undefined} />);

      expect(mockRecentQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ user_ids: ['3', '4'] }),
      );
      const rows = within(list()).getAllByRole('listitem');
      expect(within(recentCell(rows[0])).getByText('600,000')).toBeVisible();
      expect(within(recentCell(rows[1])).getByText('300')).toBeVisible();
      expect(within(recentCell(rows[2])).getByText('0')).toBeVisible();
    });

    it("opens the person's report from a figure, and offers nothing to open for a zero", async () => {
      const user = userEvent.setup();
      const onOpenPersonReport = jest.fn();
      mockQuotas = [
        quota({ id: 'q-1', provider: 'openai' }),
        quota({ id: 'q-2', provider: 'gemini' }),
      ];
      mockRecent.data = [usage('3', { openai: 1200 })];
      render(<Quotas options={undefined} onOpenPersonReport={onOpenPersonReport} />);

      const rows = within(list()).getAllByRole('listitem');
      await user.click(within(recentCell(rows[0])).getByRole('button', { name: /1,200/ }));
      expect(onOpenPersonReport).toHaveBeenCalledWith(
        expect.objectContaining({ id: '3', username: 'ada', email: 'ada@example.com' }),
      );
      expect(within(recentCell(rows[1])).getByText('0')).toBeVisible();
      expect(
        within(recentCell(rows[1])).queryByRole('button', {
          name: /com_ui_tars_quota_recent_open/,
        }),
      ).not.toBeInTheDocument();
    });

    it('shows the figure alone to someone who may not read the report', () => {
      mockQuotas = [quota({ id: 'q-1', provider: 'openai' })];
      mockRecent.data = [usage('3', { openai: 1200 })];
      render(<Quotas options={undefined} />);

      const cell = recentCell(within(list()).getByRole('listitem'));
      expect(within(cell).getByText('1,200')).toBeVisible();
      expect(within(cell).queryByRole('button', { name: /1,200/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/com_ui_tars_quota_recent_info_open/)).not.toBeInTheDocument();
      expect(
        within(cell).queryByRole('button', { name: /com_ui_tars_quota_recent_info_open/ }),
      ).not.toBeInTheDocument();
    });

    it('shows a spinner while reading, and a dash plus a retry when the read failed', async () => {
      const user = userEvent.setup();
      mockQuotas = [quota({})];
      mockRecent = { data: undefined, isFetching: true, isError: false, refetch: mockRefetch };
      const { rerender } = render(<Quotas options={undefined} />);
      expect(
        within(recentCell(within(list()).getByRole('listitem'))).getByRole('status'),
      ).toBeInTheDocument();

      expect(screen.queryByText('com_ui_tars_quota_recent_failed')).not.toBeInTheDocument();

      mockRecent = { data: undefined, isFetching: false, isError: true, refetch: mockRefetch };
      rerender(<Quotas options={undefined} />);
      expect(
        within(recentCell(within(list()).getByRole('listitem'))).getByLabelText(
          'com_ui_tars_quota_recent_error',
        ),
      ).toBeInTheDocument();
      expect(screen.getByText('com_ui_tars_quota_recent_failed')).toBeVisible();
      await user.click(screen.getByRole('button', { name: /com_ui_retry/ }));
      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });
});
