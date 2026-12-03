import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsSchedule } from 'librechat-data-provider';
import OrphanNotice from '../Orphans';

type DeleteOptions = {
  onSuccess?: (result: { deleted: string[]; failed: string[] }) => void;
};

const mockShowToast = jest.fn();
const mockDelete = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

/** pwc_tars is the HTTP boundary: the mutation reports every id deleted. */
jest.mock('~/data-provider', () => ({
  useDeleteTarsSchedulesMutation: (options: DeleteOptions) => ({
    isLoading: false,
    mutate: ({ ids }: { ids: string[] }) => {
      mockDelete(ids);
      options.onSuccess?.({ deleted: ids, failed: [] });
    },
  }),
}));

const orphan = (id: string): TTarsSchedule =>
  ({ id, dataset_type: 'website', dataset_name: '未知網站' }) as TTarsSchedule;

describe('OrphanNotice', () => {
  beforeEach(() => {
    mockDelete.mockClear();
    mockShowToast.mockClear();
  });

  it('says nothing while every schedule still has its source', () => {
    const { container } = render(<OrphanNotice orphans={[]} onView={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('narrows the list to them, and leaves that out where the list cannot', async () => {
    const onView = jest.fn();
    const { rerender } = render(<OrphanNotice orphans={[orphan('a')]} onView={onView} />);

    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_sched_orphans_view' }));
    expect(onView).toHaveBeenCalledTimes(1);

    rerender(<OrphanNotice orphans={[orphan('a')]} />);
    expect(
      screen.queryByRole('button', { name: 'com_ui_tars_sched_orphans_view' }),
    ).not.toBeInTheDocument();
  });

  it('deletes every orphan after one confirmation', async () => {
    render(<OrphanNotice orphans={[orphan('a'), orphan('b')]} />);

    expect(screen.getByText('com_ui_tars_sched_orphans_notice:2')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_tars_sched_orphans_clear:2' }),
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('com_ui_tars_sched_orphans_confirm:2')).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'com_ui_delete' }));
    expect(mockDelete).toHaveBeenCalledWith(['a', 'b']);
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_tars_sched_batch_deleted:2', status: 'success' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
