import { Chip, Spinner } from '@librechat/client';
import { Inbox, ChevronRight } from 'lucide-react';
import type { TTarsActionLog, TTarsActionLogModule } from 'librechat-data-provider';
import type { TimelineTarget } from './Timeline';
import { relativeTime, shortDateTime } from '../Audit/helpers';
import { formatDateTime } from '../Users/helpers';
import { moduleLabel } from './helpers';
import ActionBadge from './ActionBadge';
import Toolbar from '../Audit/Toolbar';
import { StatusChip } from './Detail';
import { useLocalize } from '~/hooks';
import Pager from '../Audit/Pager';
import { cn } from '~/utils';

/** The trail's columns once it is wide enough; below that each entry is a card. */
const WIDE_GRID =
  '@4xl:grid @4xl:grid-cols-[9rem_minmax(9rem,1fr)_6.5rem_minmax(7rem,0.9fr)_minmax(14rem,2.4fr)_5.5rem_2.5rem] @4xl:items-center';
const CELL = '@4xl:order-none @4xl:px-3 @4xl:py-2.5';

const HEADERS = [
  'com_ui_tars_ops_col_time',
  'com_ui_tars_audit_col_user',
  'com_ui_tars_ops_col_action',
  'com_ui_tars_ops_col_module',
  'com_ui_tars_ops_col_description',
  'com_ui_tars_ops_col_status',
] as const;

/**
 * The operation trail. Paging is pwc_tars-side, so the pager reports the server's
 * total and turning a page issues a new request rather than slicing an array.
 * A row opens its full record; the operator's name opens their timeline, the
 * usual next question.
 */
export default function OperationsTable({
  logs,
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  isLoading,
  isExporting,
  modules,
  locale,
  selectedId,
  onSelectLog,
  onSelectUser,
  onExport,
}: {
  logs: TTarsActionLog[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  isLoading: boolean;
  isExporting: boolean;
  modules: TTarsActionLogModule[];
  locale: string;
  selectedId: string | null;
  onSelectLog: (log: TTarsActionLog) => void;
  onSelectUser: (target: TimelineTarget) => void;
  onExport: () => void;
}) {
  const localize = useLocalize();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const now = new Date();

  return (
    <div className="space-y-2">
      {total > 0 && (
        <Toolbar
          summary={localize('com_ui_tars_ops_result_summary', { 0: total.toLocaleString() })}
          onExport={onExport}
          canExport={!isExporting}
        />
      )}

      <div className="@container">
        <div className="data-table-scroll border-border-light max-h-[70vh] overflow-auto rounded-lg border">
          {isLoading && logs.length === 0 && (
            <div className="text-text-secondary flex items-center justify-center gap-2 py-10 text-sm">
              <Spinner className="size-4" />
              {localize('com_ui_loading')}
            </div>
          )}

          {!isLoading && logs.length === 0 && (
            <div className="text-text-secondary flex flex-col items-center gap-2 py-10 text-sm">
              <Inbox className="size-6" aria-hidden />
              {localize('com_ui_tars_audit_no_data')}
            </div>
          )}

          {logs.length > 0 && (
            <>
              <div
                aria-hidden="true"
                className={cn(
                  'bg-surface-secondary text-text-secondary border-border-light sticky top-0 z-10 hidden border-b text-sm font-medium',
                  WIDE_GRID,
                )}
              >
                {HEADERS.map((key) => (
                  <span key={key} className="px-3 py-2 whitespace-nowrap">
                    {localize(key)}
                  </span>
                ))}
                <span />
              </div>
              <ul
                aria-label={localize('com_ui_tars_ops_trail')}
                className={cn(isLoading && 'opacity-60 transition-opacity')}
              >
                {logs.map((log) => {
                  const isSelected = log.id === selectedId;
                  const ago = relativeTime(log.created_at, locale, now.getTime());
                  const fullTime = formatDateTime(log.created_at, locale);
                  const canOpenUser = log.user_id != null && log.user_id !== '';
                  return (
                    <li
                      key={log.id}
                      aria-current={isSelected ? 'true' : undefined}
                      className="border-border-light border-t first:border-t-0"
                    >
                      <div
                        onClick={() => {
                          if (window.getSelection()?.isCollapsed === false) {
                            return;
                          }
                          onSelectLog(log);
                        }}
                        className={cn(
                          'hover:bg-surface-tertiary flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 text-sm @4xl:gap-0 @4xl:p-0',
                          WIDE_GRID,
                          isSelected && 'bg-accent-primary/5 hover:bg-accent-primary/10',
                        )}
                      >
                        <div
                          className={cn(
                            'order-3 ml-auto text-right @4xl:ml-0 @4xl:text-left',
                            CELL,
                          )}
                        >
                          <time
                            dateTime={log.created_at ?? undefined}
                            title={fullTime}
                            className="text-text-primary block text-xs tabular-nums @4xl:text-sm"
                          >
                            {shortDateTime(log.created_at, locale, now)}
                          </time>
                          {ago !== '' && (
                            <span className="text-text-secondary hidden text-xs @4xl:block">
                              {ago}
                            </span>
                          )}
                        </div>
                        <div className={cn('order-1 min-w-0', CELL)}>
                          <button
                            type="button"
                            disabled={!canOpenUser}
                            aria-haspopup="dialog"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectUser({
                                userId: log.user_id as string,
                                username: log.username,
                                email: log.user_email,
                              });
                            }}
                            title={localize('com_ui_tars_ops_view_timeline')}
                            className="focus-visible:ring-ring-primary block max-w-full rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default"
                          >
                            <span className="text-text-primary block truncate font-medium underline-offset-2 hover:underline">
                              {log.username ?? '—'}
                            </span>
                            <span className="text-text-secondary block truncate text-xs">
                              {log.user_email ?? log.user_id ?? ''}
                            </span>
                          </button>
                        </div>
                        <div className={cn('order-2', CELL)}>
                          <ActionBadge action={log.action_type} />
                        </div>
                        <div className={cn('order-5 min-w-0', CELL)}>
                          {log.module ? (
                            <Chip tone="neutral" title={moduleLabel(log.module, modules)}>
                              {moduleLabel(log.module, modules)}
                            </Chip>
                          ) : (
                            <span className="text-text-tertiary">—</span>
                          )}
                        </div>
                        <div className={cn('order-4 min-w-0 basis-full @4xl:basis-auto', CELL)}>
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectLog(log);
                            }}
                            className="focus-visible:ring-ring-primary block w-full min-w-0 rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none"
                            title={log.description ?? undefined}
                          >
                            <span className="text-text-primary block truncate">
                              {log.description ?? '—'}
                            </span>
                            {log.target_name ? (
                              <span className="text-text-secondary block truncate text-xs">
                                {log.target_name}
                              </span>
                            ) : null}
                          </button>
                        </div>
                        <div className={cn('order-6', CELL)}>
                          <StatusChip status={log.status} />
                        </div>
                        <div aria-hidden="true" className="hidden justify-center @4xl:flex">
                          <ChevronRight
                            className={cn(
                              'size-4',
                              isSelected ? 'text-accent-primary' : 'text-text-tertiary',
                            )}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>

      {total > 0 && (
        <Pager
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      )}
    </div>
  );
}
