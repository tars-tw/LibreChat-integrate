import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import SourceLoadFailed from '../LoadFailed';

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

const failure = (status: number) => ({ response: { status, data: { error: 'refused' } } });

describe('SourceLoadFailed', () => {
  it('says the list failed and retries on request', async () => {
    const onRetry = jest.fn();
    render(<SourceLoadFailed error={failure(503)} onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_db_load_failed');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_refresh' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says a refused request is a missing permission, with nothing to retry', () => {
    render(<SourceLoadFailed error={failure(403)} onRetry={jest.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_db_load_forbidden');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
