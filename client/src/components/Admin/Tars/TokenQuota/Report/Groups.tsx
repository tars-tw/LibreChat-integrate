import { useId, useMemo, useState } from 'react';
import { Input, Switch } from '@librechat/client';
import { ChevronRight, Users } from 'lucide-react';
import type { TTarsTokenGroupUsage } from 'librechat-data-provider';
import { formatTokens, percentOf } from './helpers';
import Pager from '../../Audit/Pager';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** The table's columns once it is wide enough; below that each group is a card. */
const WIDE_GRID =
  '@3xl:grid @3xl:grid-cols-[minmax(10rem,1.6fr)_5.5rem_6rem_8.5rem_minmax(8rem,1.2fr)_7.5rem_2.5rem] @3xl:items-center';
const WIDE_CELL = '@3xl:order-none @3xl:px-3 @3xl:py-2.5 @3xl:text-right';

const PAGE_SIZE_DEFAULT = 10;

/**
 * Group usage for the period, busiest first: members, calls, tokens, the
 * group's share of the period's tokens and its average per member. Groups are
 * a way to read spending, not something quotas are set on, so a row opens the
 * group's members rather than a rule. A person in several groups counts in each,
 * so the shares can add up past 100%.
 */
export default function Groups({
  rows,
  total,
  selectedId,
  onSelect,
}: {
  rows: TTarsTokenGroupUsage[];
  /** The period's tokens across the report, the base of each share. */
  total: number;
  selectedId: string | null;
  onSelect: (groupId: string, groupName: string) => void;
}) {
  const localize = useLocalize();
  const switchId = useId();
  const [search, setSearch] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_DEFAULT);

  const emptyCount = useMemo(() => rows.filter((row) => row.total_tokens === 0).length, [rows]);
  const ranked = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows
      .filter((group) => showEmpty || group.total_tokens > 0)
      .filter((group) =>
        String(group.user_group_name ?? group.user_group_id ?? '')
          .toLowerCase()
          .includes(needle),
      )
      .sort((a, b) => b.total_tokens - a.total_tokens);
  }, [rows, search, showEmpty]);

  const leader = ranked[0]?.total_tokens ?? 0;
  const totalPages = Math.max(1, Math.ceil(ranked.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = ranked.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <section
      aria-label={localize('com_ui_tars_report_group_usage')}
      className="border-border-light bg-surface-primary min-w-0 rounded-xl border"
    >
      <header className="border-border-light flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
        <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
          <Users className="text-series-2 size-4" aria-hidden="true" />
          {localize('com_ui_tars_report_group_usage')}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          {emptyCount > 0 && (
            <div className="flex items-center gap-2">
              <Switch
                id={switchId}
                aria-labelledby={`${switchId}-label`}
                checked={showEmpty}
                onCheckedChange={(checked) => {
                  setShowEmpty(checked);
                  setPage(1);
                }}
              />
              <label
                id={`${switchId}-label`}
                htmlFor={switchId}
                className="text-text-secondary cursor-pointer text-xs"
              >
                {localize('com_ui_tars_report_show_empty_groups', { 0: String(emptyCount) })}
              </label>
            </div>
          )}
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder={localize('com_ui_tars_report_group_search_placeholder')}
            aria-label={localize('com_ui_tars_report_group_search_placeholder')}
            className="h-8 w-56"
          />
        </div>
      </header>

      <div className="@container">
        {ranked.length === 0 ? (
          <p className="text-text-secondary px-4 py-8 text-center text-sm">
            {search
              ? localize('com_ui_tars_report_group_search_empty')
              : localize('com_ui_tars_audit_no_data')}
          </p>
        ) : (
          <>
            <div
              aria-hidden="true"
              className={cn(
                'bg-surface-secondary text-text-secondary border-border-light hidden border-b text-xs font-medium',
                WIDE_GRID,
              )}
            >
              <span className="px-3 py-2">{localize('com_ui_tars_quota_col_group')}</span>
              <span className="px-3 py-2 text-right">
                {localize('com_ui_tars_report_col_members')}
              </span>
              <span className="px-3 py-2 text-right">
                {localize('com_ui_tars_report_col_logs')}
              </span>
              <span className="px-3 py-2 text-right">
                {localize('com_ui_tars_report_col_tokens')}
              </span>
              <span className="px-3 py-2">{localize('com_ui_tars_usage_col_share')}</span>
              <span className="px-3 py-2 text-right">
                {localize('com_ui_tars_report_avg_per_user')}
              </span>
              <span />
            </div>
            <ul aria-label={localize('com_ui_tars_report_group_usage')}>
              {paged.map((group) => {
                const groupId = String(group.user_group_id ?? '');
                const groupName = group.user_group_name ?? groupId;
                const isSelected = selectedId === groupId;
                const share = percentOf(group.total_tokens, total);
                const average =
                  group.user_count === 0 ? 0 : Math.round(group.total_tokens / group.user_count);
                return (
                  <li
                    key={groupId}
                    aria-current={isSelected ? 'true' : undefined}
                    className="border-border-light border-t first:border-t-0"
                  >
                    <div
                      onClick={() => onSelect(groupId, groupName)}
                      className={cn(
                        'hover:bg-surface-tertiary flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-sm @3xl:gap-0 @3xl:p-0',
                        WIDE_GRID,
                        isSelected && 'bg-accent-primary/5 hover:bg-accent-primary/10',
                        group.total_tokens === 0 && 'text-text-tertiary',
                      )}
                    >
                      <div className="order-1 flex min-w-0 basis-full items-center gap-2 @3xl:order-none @3xl:basis-auto @3xl:px-3 @3xl:py-2.5">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelect(groupId, groupName);
                          }}
                          className={cn(
                            'focus-visible:ring-ring-primary min-w-0 truncate rounded-sm text-left font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none',
                            group.total_tokens === 0 ? 'text-text-secondary' : 'text-text-primary',
                          )}
                          title={groupName}
                        >
                          {groupName}
                        </button>
                      </div>
                      <div className={cn('order-3 tabular-nums', WIDE_CELL)}>
                        <span className="text-text-secondary text-xs @3xl:hidden">
                          {`${localize('com_ui_tars_report_col_members')} `}
                        </span>
                        {formatTokens(group.user_count)}
                      </div>
                      <div className={cn('order-4 tabular-nums', WIDE_CELL)}>
                        <span className="text-text-secondary text-xs @3xl:hidden">
                          {`${localize('com_ui_tars_report_col_logs')} `}
                        </span>
                        {formatTokens(group.log_count)}
                      </div>
                      <div className={cn('order-2 font-medium tabular-nums', WIDE_CELL)}>
                        <span className="text-text-secondary text-xs font-normal @3xl:hidden">
                          {`${localize('com_ui_tars_report_col_tokens')} `}
                        </span>
                        {formatTokens(group.total_tokens)}
                      </div>
                      <div className="order-5 flex min-w-0 basis-full items-center gap-2 @3xl:order-none @3xl:basis-auto @3xl:px-3 @3xl:py-2.5">
                        <div className="bg-surface-tertiary h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
                          <div
                            className="bg-series-2 h-full rounded-full"
                            style={{
                              width: `${leader === 0 ? 0 : (group.total_tokens / leader) * 100}%`,
                            }}
                          />
                        </div>
                        <span className="text-text-secondary w-9 shrink-0 text-right text-xs tabular-nums">
                          {share}%
                        </span>
                      </div>
                      <div className={cn('order-6 hidden tabular-nums @3xl:block', WIDE_CELL)}>
                        {formatTokens(average)}
                      </div>
                      <div aria-hidden="true" className="hidden justify-center @3xl:flex">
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

      {ranked.length > 0 && (
        <div className="border-border-light border-t px-4 py-3">
          <Pager
            page={currentPage}
            totalPages={totalPages}
            total={ranked.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}
    </section>
  );
}
