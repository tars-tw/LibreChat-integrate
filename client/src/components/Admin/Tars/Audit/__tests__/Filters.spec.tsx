import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { FilterState } from '../Filters';
import Filters, { initialFilters } from '../Filters';
import { presetRange } from '../helpers';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

const OPTIONS = {
  users: [{ id: '3', username: 'ada' }],
  agents: [{ id: 'agent_a', name: 'Invoice bot' }],
  knowledge_bases: [],
};

const renderFilters = (filters: FilterState, collapsed = false) => {
  const onChange = jest.fn();
  const onSubmit = jest.fn();
  const onCollapsedChange = jest.fn();
  render(
    <Filters
      filters={filters}
      onChange={onChange}
      onSubmit={onSubmit}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      isLoading={false}
      options={OPTIONS as never}
      optionsLoading={false}
    />,
  );
  return { onChange, onSubmit, onCollapsedChange };
};

describe('Filters', () => {
  it('sets both dates from a quick range', async () => {
    const user = userEvent.setup();
    const { onChange } = renderFilters(initialFilters());
    expect(screen.getByRole('radio', { name: 'com_ui_tars_audit_preset_week' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(screen.getByRole('radio', { name: 'com_ui_tars_audit_preset_month30' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining(presetRange('month30')));
  });

  it('turns the feedback-only filter on with its checkbox', async () => {
    const user = userEvent.setup();
    const { onChange } = renderFilters(initialFilters());
    await user.click(screen.getByRole('checkbox', { name: 'com_ui_tars_audit_feedback_only' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ feedbackOnly: true }));
  });

  it('folds into the conditions in force, each removable and searched again at once', async () => {
    const user = userEvent.setup();
    const filters = { ...initialFilters(), userIds: ['3'], keyword: 'tax' };
    const { onChange, onSubmit, onCollapsedChange } = renderFilters(filters, true);

    expect(screen.getByText(/com_ui_tars_audit_preset_week/)).toBeVisible();
    expect(
      screen.getByText('com_ui_tars_audit_filter_chip:com_ui_tars_audit_col_user,ada'),
    ).toBeVisible();
    /** The date range is required, so it cannot be removed. */
    expect(
      screen.getAllByRole('button', { name: /^com_ui_tars_audit_remove_option/ }),
    ).toHaveLength(2);

    await user.click(
      screen.getByRole('button', {
        name: 'com_ui_tars_audit_remove_option:com_ui_tars_audit_filter_chip:com_ui_tars_audit_col_user,ada',
      }),
    );
    const next = { ...filters, userIds: [] };
    expect(onChange).toHaveBeenLastCalledWith(next);
    expect(onSubmit).toHaveBeenLastCalledWith(next);

    await user.click(screen.getByRole('button', { name: /com_ui_tars_audit_edit_filters/ }));
    expect(onCollapsedChange).toHaveBeenLastCalledWith(false);
  });
});
