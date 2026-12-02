import { useMemo, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { TARS_EMBEDDING_MAX_RANGE_DAYS } from 'librechat-data-provider';
import { Radio, Input, Button, Spinner, useToastContext } from '@librechat/client';
import type { TTarsTokenUserQuota, TTarsTokenUserUsage } from 'librechat-data-provider';
import {
  useTarsTokenQuotasQuery,
  useTarsTokenDefaultsQuery,
  useTarsTokenReportMembersQuery,
} from '~/data-provider';
import { capOf, effectiveLimitOf, isActiveQuota, personIdentity } from '../helpers';
import { QuotaMeter, PROVIDER_ORDER } from '../Provider';
import { downloadPersonReportCsvs } from './export';
import { formatTokens, percentOf } from './helpers';
import Pager from '../../Audit/Pager';
import Sheet from '../../Audit/Sheet';
import { useLocalize } from '~/hooks';
import Person from './Person';

type SortKey = 'tokens' | 'calls' | 'name';

const PAGE_SIZE_DEFAULT = 20;

/**
 * A drilled-into group in the side panel: its members busiest first, each with
 * their calls, tokens, share of the group, and where they stand against each
 * provider's ceiling (their own quota, else the system default). Opening a
 * member shows their own usage in the same panel, with a way back.
 */
export default function Members({
  groupId,
  groupName,
  range,
  locale,
  onClose,
}: {
  groupId: string;
  groupName: string;
  range: { start_date: string; end_date: string };
  locale: string;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('tokens');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_DEFAULT);
  const [open, setOpen] = useState<TTarsTokenUserUsage | null>(null);
  const [exporting, setExporting] = useState(false);

  const membersQuery = useTarsTokenReportMembersQuery({ ...range, user_group_ids: [groupId] });
  const { data: quotas = [] } = useTarsTokenQuotasQuery({});
  const { data: defaults = [] } = useTarsTokenDefaultsQuery();
  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);

  /** Each provider's system default ceiling; null means none (unset, inactive or -1). */
  const defaultLimits = useMemo(() => {
    const map = new Map<string, { limit: number | null; threshold: number | null }>();
    for (const config of defaults) {
      if (config.provider != null) {
        map.set(config.provider, {
          limit: config.is_active ? capOf(config.default_user_limit) : null,
          threshold: config.warning_threshold ?? null,
        });
      }
    }
    return map;
  }, [defaults]);

  /** Active personal quotas per person, then per provider. Suspended ones are not enforced. */
  const quotasByUser = useMemo(() => {
    const map = new Map<string, Map<string, TTarsTokenUserQuota>>();
    for (const quota of quotas) {
      if (quota.user_id == null || quota.provider == null || !isActiveQuota(quota)) {
        continue;
      }
      const key = String(quota.user_id);
      const byProvider = map.get(key) ?? new Map<string, TTarsTokenUserQuota>();
      byProvider.set(quota.provider, quota);
      map.set(key, byProvider);
    }
    return map;
  }, [quotas]);

  const groupTotals = useMemo(
    () =>
      members.reduce(
        (sum, member) => ({
          tokens: sum.tokens + member.total_tokens,
          calls: sum.calls + member.log_count,
        }),
        { tokens: 0, calls: 0 },
      ),
    [members],
  );

  const ranked = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const named = members.map((member) => {
      const userId = String(member.user_id ?? '');
      return { member, userId, ...personIdentity(member, userId) };
    });
    return named
      .filter(
        ({ member, userId, primary, secondary }) =>
          needle === '' ||
          [primary, secondary ?? '', member.email ?? '', userId].some((value) =>
            value.toLowerCase().includes(needle),
          ),
      )
      .sort((a, b) => {
        if (sort === 'name') {
          return a.primary.localeCompare(b.primary);
        }
        if (sort === 'calls') {
          return b.member.log_count - a.member.log_count;
        }
        return b.member.total_tokens - a.member.total_tokens;
      });
  }, [members, search, sort]);

  const totalPages = Math.max(1, Math.ceil(ranked.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = ranked.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const exportPerson = async (member: TTarsTokenUserUsage) => {
    setExporting(true);
    try {
      const { embeddingLeftOut } = await downloadPersonReportCsvs(
        range,
        {
          id: String(member.user_id ?? ''),
          username: member.username,
          display_name: member.display_name,
          email: member.email,
        },
        localize,
      );
      if (embeddingLeftOut != null) {
        showToast({
          message:
            embeddingLeftOut === 'range'
              ? localize('com_ui_tars_embedding_export_skipped', {
                  0: String(TARS_EMBEDDING_MAX_RANGE_DAYS),
                })
              : localize('com_ui_tars_embedding_export_failed'),
          status: 'warning',
        });
      }
    } catch {
      showToast({ message: localize('com_ui_tars_report_export_failed'), status: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const period = `${range.start_date} ~ ${range.end_date}`;

  if (open != null) {
    const userId = String(open.user_id ?? '');
    const { primary, secondary } = personIdentity(open, userId);
    return (
      <Sheet
        title={primary}
        onClose={onClose}
        scrollKey={userId}
        actions={
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(null)}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {localize('com_ui_tars_report_back_to_members')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={exporting}
              onClick={() => exportPerson(open)}
              aria-label={localize('com_ui_tars_report_export')}
              title={localize('com_ui_tars_report_export')}
            >
              {exporting ? (
                <Spinner className="size-4" />
              ) : (
                <Download className="size-4" aria-hidden="true" />
              )}
            </Button>
          </>
        }
        meta={
          <p className="text-text-secondary text-sm">
            {[secondary ?? open.email, groupName, period].filter(Boolean).join(' · ')}
          </p>
        }
      >
        <Person userId={userId} range={range} locale={locale} />
      </Sheet>
    );
  }

  return (
    <Sheet
      title={groupName}
      onClose={onClose}
      scrollKey={`${groupId}-${currentPage}`}
      meta={
        <div className="text-text-secondary flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span>{localize('com_ui_tars_report_members_count', { 0: String(members.length) })}</span>
          <span className="tabular-nums">{`${formatTokens(groupTotals.tokens)} Token`}</span>
          <span>
            {localize('com_ui_tars_report_calls_count', { 0: formatTokens(groupTotals.calls) })}
          </span>
          <span className="tabular-nums">{period}</span>
        </div>
      }
      footer={
        ranked.length > pageSize ? (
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
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder={localize('com_ui_tars_report_member_search_placeholder')}
            aria-label={localize('com_ui_tars_report_member_search_placeholder')}
            className="h-9 min-w-0 flex-1"
          />
          <Radio
            tone="accent"
            size="sm"
            value={sort}
            onChange={(value) => {
              setSort(value as SortKey);
              setPage(1);
            }}
            options={[
              { value: 'tokens', label: localize('com_ui_tars_report_sort_tokens') },
              { value: 'calls', label: localize('com_ui_tars_report_sort_calls') },
              { value: 'name', label: localize('com_ui_tars_report_sort_name') },
            ]}
          />
        </div>

        {membersQuery.isFetching && members.length === 0 && (
          <div className="flex h-32 items-center justify-center">
            <Spinner />
          </div>
        )}

        {!membersQuery.isFetching && ranked.length === 0 && (
          <p className="text-text-secondary py-8 text-center text-sm">
            {search
              ? localize('com_ui_tars_report_member_search_empty')
              : localize('com_ui_tars_audit_no_data')}
          </p>
        )}

        <ul className="space-y-3">
          {paged.map(({ member, userId, primary, secondary }) => {
            const own = quotasByUser.get(userId);
            const share = percentOf(member.total_tokens, groupTotals.tokens);
            return (
              <li key={userId}>
                <button
                  type="button"
                  onClick={() => setOpen(member)}
                  className="border-border-light hover:bg-surface-secondary focus-visible:ring-ring-primary w-full rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-text-primary truncate font-medium">{primary}</span>
                        <span className="text-text-primary shrink-0 text-sm font-semibold tabular-nums">
                          {`${formatTokens(member.total_tokens)} Token`}
                        </span>
                      </div>
                      <div className="text-text-secondary flex items-baseline justify-between gap-3 text-xs">
                        <span className="truncate">{secondary ?? member.email ?? ''}</span>
                        <span className="shrink-0 tabular-nums">
                          {`${localize('com_ui_tars_report_calls_count', {
                            0: formatTokens(member.log_count),
                          })} · ${localize('com_ui_tars_report_share_of_group', {
                            0: String(share),
                          })}`}
                        </span>
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        {PROVIDER_ORDER.map((provider) => {
                          const quota = own?.get(provider);
                          if (quota != null) {
                            return (
                              <QuotaMeter
                                key={provider}
                                provider={provider}
                                used={quota.used_amount ?? 0}
                                limit={capOf(effectiveLimitOf(quota))}
                                warningThreshold={quota.warning_threshold}
                                unlimitedLabel={localize('com_ui_tars_quota_unlimited')}
                                note={
                                  quota.effective_source === 'default'
                                    ? localize('com_ui_tars_report_ceiling_system_default')
                                    : localize('com_ui_tars_report_ceiling_personal')
                                }
                              />
                            );
                          }
                          const fallback = defaultLimits.get(provider);
                          return (
                            <QuotaMeter
                              key={provider}
                              provider={provider}
                              used={member.usage_by_provider?.[provider] ?? 0}
                              limit={fallback?.limit ?? null}
                              warningThreshold={fallback?.threshold}
                              unlimitedLabel={localize('com_ui_tars_quota_unlimited')}
                              note={localize('com_ui_tars_report_ceiling_system_default')}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
}
