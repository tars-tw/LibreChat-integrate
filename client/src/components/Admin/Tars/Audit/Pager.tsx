import { useId } from 'react';
import { Button, Dropdown } from '@librechat/client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZE_OPTIONS, pageWindow } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * Rows per page on the left; on the right, which rows are on show and the page
 * buttons, a few at a time with gaps once there are many. A phone keeps only
 * previous and next, the range already says where the reader is.
 */
export default function Pager({
  page,
  totalPages,
  total,
  pageSize,
  unit = 'rows',
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  /** What a row of this table is, for the range line. */
  unit?: 'rows' | 'conversations';
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const localize = useLocalize();
  /** Several pagers render at once, so the size label needs an id unique to this one. */
  const pageSizeLabelId = useId();
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const range = localize(
    unit === 'conversations' ? 'com_ui_tars_audit_range_conversations' : 'com_ui_tars_audit_range',
    { 0: String(first), 1: String(last), 2: String(total) },
  );

  return (
    <footer className="text-text-secondary flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="flex items-center gap-2">
        <span id={pageSizeLabelId}>{localize('com_ui_tars_audit_rows_per_page')}</span>
        <Dropdown
          value={String(pageSize)}
          onChange={(value) => onPageSizeChange(Number(value))}
          options={PAGE_SIZE_OPTIONS}
          aria-labelledby={pageSizeLabelId}
          sizeClasses="min-w-[5rem]"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums">{range}</span>
        <nav
          aria-label={localize('com_ui_tars_audit_pagination')}
          className="flex items-center gap-1"
        >
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label={localize('com_ui_tars_users_prev_page')}
            title={localize('com_ui_tars_users_prev_page')}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <ul className="hidden items-center gap-1 sm:flex">
            {pageWindow(page, totalPages).map((slot, index) =>
              slot == null ? (
                <li key={`gap-${index}`} aria-hidden="true" className="px-1">
                  …
                </li>
              ) : (
                <li key={slot}>
                  <Button
                    type="button"
                    variant={slot === page ? 'submit' : 'ghost'}
                    size="icon-sm"
                    aria-current={slot === page ? 'page' : undefined}
                    aria-label={localize('com_ui_tars_audit_go_to_page', { 0: String(slot) })}
                    onClick={() => onPageChange(slot)}
                  >
                    <span className="tabular-nums">{slot}</span>
                  </Button>
                </li>
              ),
            )}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            aria-label={localize('com_ui_tars_users_next_page')}
            title={localize('com_ui_tars_users_next_page')}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </nav>
      </div>
    </footer>
  );
}
