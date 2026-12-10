import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Gauge,
  Inbox,
  Pencil,
  Trash2,
  RefreshCw,
  OctagonAlert,
  TriangleAlert,
} from 'lucide-react';
import {
  Chip,
  Alert,
  Radio,
  Button,
  Spinner,
  Checkbox,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsTokenUser,
  TTarsTokenUserQuota,
  TTarsTokenPrepareData,
  TTarsTokenPersonProviderUsage,
} from 'librechat-data-provider';
import type { TokenResetType } from './helpers';
import type { RecentStatus } from './Recent';
import {
  RESET_TYPES,
  RESET_LABEL_KEYS,
  capOf,
  personName,
  quotaPerson,
  usesResetDay,
  isActiveQuota,
  formatThreshold,
  effectiveLimitOf,
  readableCeiling,
  rowProviderUsage,
  isQuotaOverridden,
} from './helpers';
import {
  useTarsTokenQuotasQuery,
  useDeleteTarsTokenQuotaMutation,
  useTarsTokenReportProvidersQuery,
  useBatchDeleteTarsTokenQuotasMutation,
} from '~/data-provider';
import { QuotaMeter, quotaState, ProviderBadge } from './Provider';
import { RecentCell, RecentLabel, RecentHeader } from './Recent';
import { presetRange } from '../Audit/helpers';
import TokenQuotaInfo from './TokenQuotaInfo';
import { useLocalize } from '~/hooks';
import QuotaModal from './QuotaModal';
import Pager from '../Audit/Pager';
import Toolbar from './Toolbar';
import { cn } from '~/utils';

/** A quick narrowing by where each quota's spend stands against its ceiling. */
type UsageFilter = 'all' | 'warning' | 'exceeded';

/** The list's columns once it is wide enough; below that each quota is a card. */
const WIDE_GRID =
  '@5xl:grid @5xl:grid-cols-[3rem_minmax(10rem,1.4fr)_minmax(6rem,1fr)_6.5rem_minmax(11rem,1.4fr)_7.5rem_8rem_5rem_5.5rem] @5xl:items-center';
const CELL = '@5xl:order-none @5xl:px-3 @5xl:py-3';

/**
 * Personal token quotas (個人額度設定): one row per person × provider, each
 * showing the current cycle's spend against the ceiling actually enforced,
 * in green, amber past the warning share, red past the ceiling. A quick filter
 * finds the ones near or over; selecting rows brings up the bulk actions.
 * Nobody with a personal quota falls back to the system default, which the
 * empty state says. Beside each ceiling sits the person's last 30 days on that
 * row's provider, counted as the report counts it; a figure opens that report
 * when `onOpenPersonReport` is given (the viewer may read Token 稽核).
 */
export default function Quotas({
  options,
  onOpenPersonReport,
}: {
  options: TTarsTokenPrepareData | undefined;
  onOpenPersonReport?: (person: TTarsTokenUser) => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();

  const [provider, setProvider] = useState('');
  const [status, setStatus] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [usage, setUsage] = useState<UsageFilter>('all');
  const usageLabelId = useId();

  const [editing, setEditing] = useState<TTarsTokenUserQuota | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TTarsTokenUserQuota | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const filters = useMemo(
    () => ({
      provider: provider === '' ? undefined : provider,
      status: status === '' ? undefined : status,
    }),
    [provider, status],
  );

  const { data: quotas = [], isLoading } = useTarsTokenQuotasQuery(filters);

  /**
   * Each listed person's last 30 days by provider, counted by user id alone as
   * the personal report counts it — not `used_amount`, which is this cycle's
   * spend against the ceiling. Read for everyone listed, so filtering re-reads nothing.
   */
  const recentPeriod = useMemo(() => presetRange('month30'), []);
  const quotaUserIds = useMemo(
    () => [...new Set(quotas.flatMap((quota) => quotaPerson(quota)?.id ?? []))].sort(),
    [quotas],
  );
  const recentQuery = useTarsTokenReportProvidersQuery(
    quotaUserIds.length === 0
      ? null
      : {
          start_date: recentPeriod.start,
          end_date: recentPeriod.end,
          user_ids: quotaUserIds,
        },
  );
  const recentUsage = useMemo(() => {
    const usage = new Map<string, TTarsTokenPersonProviderUsage>();
    for (const person of recentQuery.data ?? []) {
      usage.set(person.user_id, person);
    }
    return usage;
  }, [recentQuery.data]);
  let recentStatus: RecentStatus = 'ready';
  if (recentQuery.isFetching) {
    recentStatus = 'loading';
  } else if (recentQuery.isError) {
    recentStatus = 'error';
  }

  /** Group dropdown options */
  const groupOptions = useMemo(
    () =>
      (options?.groups ?? []).map((group) => ({
        value: group.id,
        label: group.name,
      })),
    [options?.groups],
  );

  /** Filter users and groups locally. */
  const filteredQuotas = useMemo(() => {
    const normalizedUser = userSearch.trim().toLowerCase();

    return quotas.filter((quota) => {
      const matchesUser =
        normalizedUser === '' ||
        [quota.display_name, quota.username, quota.email].some((value) =>
          String(value ?? '')
            .toLowerCase()
            .includes(normalizedUser),
        );

      const matchesGroup =
        groupFilter === '' ||
        (quota.user_group_id ?? '')
          .split(',')
          .map((id) => id.trim())
          .includes(groupFilter);

      return matchesUser && matchesGroup;
    });
  }, [quotas, userSearch, groupFilter]);

  /** The usage filter narrows what the list shows; selection still follows the other filters. */
  const visibleQuotas = useMemo(
    () =>
      usage === 'all'
        ? filteredQuotas
        : filteredQuotas.filter(
            (quota) =>
              quotaState(
                quota.used_amount ?? 0,
                capOf(effectiveLimitOf(quota)),
                quota.warning_threshold,
              ).state === usage,
          ),
    [filteredQuotas, usage],
  );

  const totalPages = Math.max(1, Math.ceil(visibleQuotas.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  const paginatedQuotas = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return visibleQuotas.slice(start, start + pageSize);
  }, [visibleQuotas, currentPage, pageSize]);

  const resetText = (quota: TTarsTokenUserQuota): string => {
    const label = RESET_TYPES.includes(quota.reset_type as TokenResetType)
      ? localize(RESET_LABEL_KEYS[quota.reset_type as TokenResetType])
      : (quota.reset_type ?? '—');
    return usesResetDay(quota.reset_type)
      ? `${label} ${localize('com_ui_tars_quota_day', { 0: String(quota.reset_day ?? 1) })}`
      : label;
  };

  /** A new search or filter starts a new selection, so nothing out of sight is deleted. */
  useEffect(() => {
    setSelected(new Set());
  }, [userSearch, groupFilter, provider, status, usage]);

  /** Only rows that match the current filters count, whatever the set holds. */
  const selectedRows = useMemo(
    () => filteredQuotas.filter((quota) => selected.has(quota.id)),
    [filteredQuotas, selected],
  );
  const pageSelectedCount = paginatedQuotas.filter((quota) => selected.has(quota.id)).length;
  const pageAllSelected =
    paginatedQuotas.length > 0 && pageSelectedCount === paginatedQuotas.length;
  const pageSomeSelected = pageSelectedCount > 0 && !pageAllSelected;

  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  const togglePage = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const quota of paginatedQuotas) {
        if (pageAllSelected) {
          next.delete(quota.id);
        } else {
          next.add(quota.id);
        }
      }
      return next;
    });

  const deleteMutation = useDeleteTarsTokenQuotaMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_ui_tars_quota_deleted'),
        status: 'success',
      });
      setDeleting(null);
    },
    onError: () =>
      showToast({
        message: localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const batchDeleteMutation = useBatchDeleteTarsTokenQuotasMutation({
    onSuccess: (result) => {
      showToast({
        message: localize('com_ui_tars_quota_batch_deleted', { 0: String(result.deleted) }),
        status: 'success',
      });
      setBatchDeleting(false);
      setSelected(new Set());
    },
    onError: () =>
      showToast({
        message: localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const usageCounts = useMemo(() => {
    const counts: Record<UsageFilter, number> = { all: 0, warning: 0, exceeded: 0 };
    for (const quota of filteredQuotas) {
      counts.all += 1;
      const { state } = quotaState(
        quota.used_amount ?? 0,
        capOf(effectiveLimitOf(quota)),
        quota.warning_threshold,
      );
      if (state === 'warning') {
        counts.warning += 1;
      }
      if (state === 'exceeded') {
        counts.exceeded += 1;
      }
    }
    return counts;
  }, [filteredQuotas]);

  const hasFilters =
    userSearch.trim() !== '' || groupFilter !== '' || provider !== '' || status !== '';

  return (
    <div className="space-y-4">
      <Toolbar
        userSearch={userSearch}
        groupFilter={groupFilter}
        groupOptions={groupOptions}
        provider={provider}
        status={status}
        onUserSearchChange={(value) => {
          setUserSearch(value);
          setPage(1);
        }}
        onGroupFilterChange={(value) => {
          setGroupFilter(value);
          setPage(1);
        }}
        onProviderChange={(value) => {
          setProvider(value);
          setPage(1);
        }}
        onStatusChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
        onShowInfo={() => setShowInfo(true)}
        onAdd={() => setCreating(true)}
      />

      {showInfo && <TokenQuotaInfo open={showInfo} onOpenChange={setShowInfo} />}

      {isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!isLoading && quotas.length === 0 && !hasFilters && (
        <div className="border-border-light flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
          <span className="bg-series-2/15 text-series-2 flex size-12 items-center justify-center rounded-full">
            <Gauge className="size-6" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-text-primary font-medium">{localize('com_ui_tars_quota_empty')}</p>
            <p className="text-text-secondary text-sm">
              {localize('com_ui_tars_quota_empty_hint')}
            </p>
          </div>
          <Button variant="submit" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_tars_quota_user_add')}
          </Button>
        </div>
      )}

      {!isLoading && (quotas.length > 0 || hasFilters) && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span id={usageLabelId} className="sr-only">
                {localize('com_ui_tars_quota_usage_filter')}
              </span>
              <Radio
                tone="accent"
                aria-labelledby={usageLabelId}
                value={usage}
                onChange={(value) => {
                  setUsage(value as UsageFilter);
                  setPage(1);
                }}
                wrap
                options={[
                  {
                    value: 'all',
                    label: `${localize('com_ui_tars_audit_feedback_all')} ${usageCounts.all}`,
                  },
                  {
                    value: 'warning',
                    label: `${localize('com_ui_tars_quota_state_warning')} ${usageCounts.warning}`,
                    icon: <TriangleAlert className="text-status-warning size-4" />,
                  },
                  {
                    value: 'exceeded',
                    label: `${localize('com_ui_tars_quota_state_exceeded')} ${usageCounts.exceeded}`,
                    icon: <OctagonAlert className="text-status-error size-4" />,
                  },
                ]}
              />
            </div>
            {selectedRows.length > 0 && (
              <div
                role="region"
                aria-label={localize('com_ui_tars_quota_selection')}
                className="border-border-light bg-surface-secondary flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5"
              >
                <span className="text-text-primary text-sm font-medium">
                  {localize('com_ui_tars_audit_selected_count', { 0: String(selectedRows.length) })}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                  {localize('com_ui_tars_quota_clear_selection')}
                </Button>
                <Button variant="destructive" size="sm" onClick={() => setBatchDeleting(true)}>
                  <Trash2 className="size-4" aria-hidden="true" />
                  {localize('com_ui_tars_quota_batch_delete')}
                </Button>
              </div>
            )}
          </div>

          {recentStatus === 'error' && (
            <Alert variant="warning" role="status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{localize('com_ui_tars_quota_recent_failed')}</span>
                <Button variant="outline" size="sm" onClick={() => recentQuery.refetch()}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {localize('com_ui_retry')}
                </Button>
              </div>
            </Alert>
          )}

          {visibleQuotas.length === 0 ? (
            <div className="text-text-secondary flex flex-col items-center gap-3 py-12 text-sm">
              <Inbox className="size-6" aria-hidden="true" />
              {localize('com_ui_tars_quota_no_match')}
            </div>
          ) : (
            <div className="@container">
              <div className="border-border-light overflow-hidden rounded-lg border">
                <div
                  className={cn(
                    'bg-surface-secondary text-text-secondary border-border-light hidden border-b text-xs font-medium',
                    WIDE_GRID,
                  )}
                >
                  <span className="flex justify-center px-3 py-2">
                    <Checkbox
                      aria-label={localize('com_ui_tars_quota_select_page')}
                      checked={pageSomeSelected ? 'indeterminate' : pageAllSelected}
                      onCheckedChange={togglePage}
                    />
                  </span>
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_user')}</span>
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_group')}</span>
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_provider')}</span>
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_usage')}</span>
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_rule')}</span>
                  <RecentHeader period={recentPeriod} linked={onOpenPersonReport != null} />
                  <span className="px-3 py-2">{localize('com_ui_tars_quota_col_status')}</span>
                  <span className="px-3 py-2 text-right">{localize('com_ui_actions')}</span>
                </div>
                <ul aria-label={localize('com_ui_tars_quota_tab_users')}>
                  {paginatedQuotas.map((quota) => {
                    const limit = capOf(effectiveLimitOf(quota));
                    const active = isActiveQuota(quota);
                    const person = quotaPerson(quota);
                    const recent = rowProviderUsage(
                      person == null ? undefined : recentUsage.get(person.id),
                      quota.provider,
                    );
                    const name = personName(quota, '—');
                    const isSelected = selected.has(quota.id);
                    return (
                      <li
                        key={quota.id}
                        className={cn(
                          'border-border-light border-t first:border-t-0',
                          isSelected && 'bg-accent-primary/5',
                        )}
                      >
                        <div
                          className={cn(
                            'flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 text-sm @5xl:gap-0 @5xl:p-0',
                            WIDE_GRID,
                            !active && 'text-text-secondary',
                          )}
                        >
                          <div className="order-1 flex justify-center @5xl:order-none @5xl:px-3 @5xl:py-3">
                            <Checkbox
                              aria-label={name}
                              checked={isSelected}
                              onCheckedChange={() => toggleOne(quota.id)}
                            />
                          </div>
                          <div
                            className={cn('order-2 flex min-w-0 flex-1 items-center gap-2', CELL)}
                          >
                            <div className="min-w-0">
                              <span className="text-text-primary block truncate font-medium">
                                {name}
                              </span>
                              <span className="text-text-secondary block truncate text-xs">
                                {quota.email ?? quota.username ?? '—'}
                              </span>
                            </div>
                          </div>
                          <div
                            className={cn(
                              'text-text-secondary order-6 min-w-0 text-xs @5xl:text-sm',
                              CELL,
                            )}
                          >
                            <span className="line-clamp-2 break-words">
                              {quota.group_name ?? '—'}
                            </span>
                          </div>
                          <div className={cn('order-3', CELL)}>
                            <ProviderBadge provider={quota.provider} />
                          </div>
                          <div className={cn('order-5 min-w-0 basis-full @5xl:basis-auto', CELL)}>
                            <div className="flex items-start gap-1.5">
                              <div className="min-w-0 flex-1">
                                <QuotaMeter
                                  provider={quota.provider}
                                  used={quota.used_amount ?? 0}
                                  limit={limit}
                                  warningThreshold={quota.warning_threshold}
                                  unlimitedLabel={localize('com_ui_tars_quota_unlimited')}
                                  showProvider={false}
                                />
                              </div>
                            </div>
                            {active && isQuotaOverridden(quota) && (
                              <p className="text-status-warning mt-1 flex items-start gap-1 text-xs">
                                <TriangleAlert
                                  className="mt-px size-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  {localize('com_ui_tars_quota_personal_ignored', {
                                    0: readableCeiling(
                                      quota.custom_limit,
                                      localize('com_ui_tars_quota_unlimited'),
                                      i18n.language,
                                    ),
                                    1: readableCeiling(
                                      effectiveLimitOf(quota),
                                      localize('com_ui_tars_quota_unlimited'),
                                      i18n.language,
                                    ),
                                  })}
                                </span>
                              </p>
                            )}
                          </div>
                          <div className={cn('order-7 text-xs', CELL)}>
                            <span className="text-text-primary block">{resetText(quota)}</span>
                            <span className="text-text-secondary block">
                              {localize('com_ui_tars_quota_warning_at', {
                                0: formatThreshold(quota.warning_threshold),
                              })}
                            </span>
                          </div>
                          <div
                            className={cn(
                              'order-8 text-xs tabular-nums @5xl:text-right @5xl:text-sm',
                              CELL,
                            )}
                          >
                            <RecentLabel
                              period={recentPeriod}
                              linked={onOpenPersonReport != null}
                            />{' '}
                            <RecentCell
                              value={recent}
                              status={recentStatus}
                              person={name}
                              period={recentPeriod}
                              onOpen={
                                person == null || onOpenPersonReport == null
                                  ? undefined
                                  : () => onOpenPersonReport(person)
                              }
                            />
                          </div>
                          <div className={cn('order-4', CELL)}>
                            <Chip tone={active ? 'success' : 'neutral'}>
                              {localize(
                                active ? 'com_ui_tars_quota_active' : 'com_ui_tars_quota_suspended',
                              )}
                            </Chip>
                          </div>
                          <div
                            className={cn(
                              'order-9 ml-auto flex gap-1 @5xl:ml-0 @5xl:justify-end',
                              CELL,
                            )}
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${localize('com_ui_edit')} ${name}`}
                              title={localize('com_ui_edit')}
                              onClick={() => setEditing(quota)}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${localize('com_ui_delete')} ${name}`}
                              title={localize('com_ui_delete')}
                              onClick={() => setDeleting(quota)}
                            >
                              <Trash2 className="text-status-error size-4" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}

          {visibleQuotas.length > 0 && (
            <Pager
              page={currentPage}
              totalPages={totalPages}
              total={visibleQuotas.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </>
      )}

      {(creating || editing != null) && (
        <QuotaModal
          key={editing?.id ?? 'new'}
          quota={editing}
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setCreating(false);
              setEditing(null);
            }
          }}
        />
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_quota_user_delete')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_quota_delete_confirm', {
                  0: `${personName(deleting, '—')} · ${deleting.provider ?? 'system'}`,
                })}
              </p>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() => deleteMutation.mutate(deleting.id)}
                disabled={deleteMutation.isLoading}
              >
                {deleteMutation.isLoading ? <Spinner /> : localize('com_ui_delete')}
              </Button>
            }
          />
        </OGDialog>
      )}

      {batchDeleting && (
        <OGDialog open={true} onOpenChange={(open) => !open && setBatchDeleting(false)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_quota_batch_delete')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_quota_batch_delete_confirm', {
                  0: String(selectedRows.length),
                })}
              </p>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() =>
                  batchDeleteMutation.mutate({ ids: selectedRows.map((quota) => quota.id) })
                }
                disabled={batchDeleteMutation.isLoading || selectedRows.length === 0}
              >
                {batchDeleteMutation.isLoading ? <Spinner /> : localize('com_ui_delete')}
              </Button>
            }
          />
        </OGDialog>
      )}
    </div>
  );
}
