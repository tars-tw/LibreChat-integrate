import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { presetWindow, matchWindowPreset, statusLook } from '../helpers';
import Summary from '../Summary';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

const SUMMARY = {
  total: 10,
  create: 2,
  update: 3,
  delete: 0,
  read: 0,
  export: 0,
  download: 0,
  login: 5,
  logout: 0,
  other: 0,
};

describe('operation windows', () => {
  const today = new Date(2026, 11, 2);

  it('covers whole days, from 00:00 on the first to 23:59 today', () => {
    expect(presetWindow('week', today)).toEqual({
      start: '2026-11-25T00:00',
      end: '2026-12-02T23:59',
    });
  });

  it('names the preset a window is, and none for one set by hand', () => {
    expect(matchWindowPreset(presetWindow('month30', today), today)).toBe('month30');
    expect(matchWindowPreset({ start: '2026-11-25T08:00', end: '2026-12-02T23:59' }, today)).toBe(
      '',
    );
  });
});

describe('statusLook', () => {
  it('reads success and failure as chips and keeps anything else as sent', () => {
    expect(statusLook('SUCCESS').tone).toBe('success');
    expect(statusLook('FAILED').tone).toBe('error');
    expect(statusLook('PARTIAL')).toEqual({ tone: 'neutral', labelKey: null });
  });
});

describe('Summary', () => {
  it('marks "all" while no verb narrows the trail, and narrows or clears on a press', async () => {
    const user = userEvent.setup();
    const onToggle = jest.fn();
    const onClear = jest.fn();
    const { rerender } = render(
      <Summary
        summary={SUMMARY}
        selected={[]}
        loading={false}
        onToggle={onToggle}
        onClear={onClear}
      />,
    );
    expect(screen.getByRole('button', { name: /com_ui_tars_ops_summary_total/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: /com_ui_tars_ops_action_login/ }));
    expect(onToggle).toHaveBeenCalledWith('LOGIN');

    rerender(
      <Summary
        summary={SUMMARY}
        selected={['LOGIN']}
        loading={false}
        onToggle={onToggle}
        onClear={onClear}
      />,
    );
    expect(screen.getByRole('button', { name: /com_ui_tars_ops_action_login/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: /com_ui_tars_ops_summary_total/ }));
    expect(onClear).toHaveBeenCalled();
  });
});
