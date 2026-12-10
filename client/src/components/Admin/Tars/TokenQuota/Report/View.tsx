import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TARS_EMBEDDING_MAX_RANGE_DAYS } from 'librechat-data-provider';
import { Alert, Radio, Button, Spinner, useToastContext } from '@librechat/client';
import { Box, Hash, Coins, Users, Gauge, Download, BarChart3, TrendingUp } from 'lucide-react';
import type { TTarsTokenReportRange, TTarsTokenPrepareData } from 'librechat-data-provider';
import type { ReportFilterState } from './Filters';
import type { Tile } from '../../Audit/Tiles';
import { reportTotals, formatTokens, totalDailyUsage, dayLabels, NO_GROUP_ID } from './helpers';
import { downloadTokenReportCsvs, downloadPersonReportCsvs } from './export';
import { useTarsTokenReportOverviewQuery } from '~/data-provider';
import Filters, { initialReportFilters } from './Filters';
import EmbeddingUsage from './EmbeddingUsage';
import { personIdentity } from '../helpers';
import Tiles from '../../Audit/Tiles';
import { useLocalize } from '~/hooks';
import Members from './Members';
import Person from './Person';
import Groups from './Groups';
import Ranked from './Ranked';
import Trend from './Trend';

type ReportTab = 'overview' | 'groups' | 'models' | 'embedding';

/** How many rows the overview's two rankings show before handing off to their tabs. */
const OVERVIEW_PREVIEW = 5;

/**
 * The token usage report (Token 使用報表). The filter bar picks the period and
 * whose usage to read: everyone, chosen groups, or one person. For a group
 * scope the result opens on the headline numbers and four views of them —
 * an overview, the groups (each opening its members in a side panel), the
 * models, and embedding usage — so nothing is a long scroll away. A person
 * scope shows that person's own usage instead. Quotas belong to people, so
 * ceilings appear only against a person; groups are read for spending alone.
 */
export default function Report({
  options,
  initial = null,
}: {
  options: TTarsTokenPrepareData | undefined;
  /** Filters to open on, already searched; another page sends someone here this way. */
  initial?: ReportFilterState | null;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const { showToast } = useToastContext();

  const [filters, setFilters] = useState<ReportFilterState>(
    () => initial ?? initialReportFilters(),
  );
  const [submitted, setSubmitted] = useState<ReportFilterState | null>(initial);
  const [collapsed, setCollapsed] = useState(initial != null);
  const [tab, setTab] = useState<ReportTab>('overview');
  const [group, setGroup] = useState<{ id: string; name: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const range: TTarsTokenReportRange | null =
    submitted == null ? null : { start_date: submitted.start, end_date: submitted.end };
  const groupIds = useMemo(
    () => (submitted?.scope === 'groups' ? submitted.groupIds : []),
    [submitted],
  );
  const person = submitted?.scope === 'person' ? submitted.person : null;

  /** One person's view needs no group overview, so it is not fetched then. */
  const overviewQuery = useTarsTokenReportOverviewQuery(
    range != null && person == null ? { ...range, user_group_ids: groupIds } : null,
  );
  const overview = overviewQuery.data;

  /** The filter narrows the group table; pwc_tars narrows the period totals itself. */
  const groupRows = useMemo(() => {
    const rows = overview?.group_overview ?? [];
    if (groupIds.length === 0) {
      return rows;
    }
    const wanted = new Set(groupIds);
    return rows.filter((row) => wanted.has(String(row.user_group_id ?? '')));
  }, [overview, groupIds]);

  const totals = useMemo(
    () =>
      overview?.overall != null
        ? {
            tokens: overview.overall.total_tokens,
            logs: overview.overall.log_count,
            users: overview.overall.user_count,
          }
        : reportTotals(groupRows),
    [overview, groupRows],
  );
  const daily = useMemo(
    () => overview?.overall?.daily_usage ?? totalDailyUsage(groupRows),
    [overview, groupRows],
  );
  const busiest = useMemo(
    () =>
      daily.reduce<(typeof daily)[number] | null>(
        (best, day) => (best == null || day.total_tokens > best.total_tokens ? day : best),
        null,
      ),
    [daily],
  );
  const models = useMemo(
    () =>
      (overview?.model_usage ?? []).map((model) => ({
        key: model.model_name,
        label: model.model_name,
        value: model.total_tokens,
        share: Math.round(model.usage_rate),
      })),
    [overview],
  );
  const usedModels = models.filter((model) => model.value > 0).length;
  const usedGroups = groupRows.filter((row) => row.total_tokens > 0).length;

  const groupOptions = useMemo(
    () => [
      { value: NO_GROUP_ID, label: localize('com_ui_tars_report_no_group') },
      ...(options?.groups ?? []).map((item) => ({ value: item.id, label: item.name })),
    ],
    [options, localize],
  );

  /** Searching again with the same filters must still read the latest usage. */
  const runSearch = (next: ReportFilterState = filters) => {
    setGroup(null);
    setCollapsed(true);
    if (submitted != null && JSON.stringify(next) === JSON.stringify(submitted)) {
      overviewQuery.refetch();
      return;
    }
    setSubmitted({ ...next });
    setTab('overview');
  };

  const handleExport = async () => {
    if (range == null) {
      return;
    }
    setExporting(true);
    try {
      const { embeddingLeftOut } =
        person != null
          ? await downloadPersonReportCsvs(range, person, localize)
          : await downloadTokenReportCsvs(range, localize);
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

  const tiles: Tile[] = [
    {
      key: 'tokens',
      label: localize('com_ui_tars_report_col_tokens'),
      value: formatTokens(totals.tokens),
      icon: Coins,
      tint: 'bg-series-2/15 text-series-2',
    },
    {
      key: 'calls',
      label: localize('com_ui_tars_report_col_logs'),
      value: formatTokens(totals.logs),
      icon: Hash,
      tint: 'bg-series-7/15 text-series-7',
    },
    {
      key: 'members',
      label: localize('com_ui_tars_report_col_members'),
      value: formatTokens(totals.users),
      icon: Users,
      tint: 'bg-series-8/15 text-series-8',
    },
    {
      key: 'average',
      label: localize('com_ui_tars_report_avg_per_user'),
      value: formatTokens(totals.users === 0 ? 0 : Math.round(totals.tokens / totals.users)),
      icon: Gauge,
      tint: 'bg-series-5/15 text-series-5',
    },
    {
      key: 'peak',
      label: localize('com_ui_tars_report_peak_day'),
      value:
        busiest == null || busiest.total_tokens === 0 ? '—' : formatTokens(busiest.total_tokens),
      hint:
        busiest == null || busiest.total_tokens === 0
          ? undefined
          : dayLabels(busiest.date, locale).full,
      icon: TrendingUp,
      tint: 'bg-series-4/15 text-series-4',
    },
  ];

  const exportButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={exporting || range == null}
      onClick={handleExport}
    >
      {exporting ? <Spinner className="size-4" /> : <Download className="size-4" aria-hidden />}
      {localize('com_ui_tars_report_export')}
    </Button>
  );

  const period =
    range == null
      ? ''
      : `${localize('com_ui_tars_audit_period')}: ${range.start_date} ~ ${range.end_date}`;

  return (
    <div className="space-y-4">
      <Filters
        filters={filters}
        onChange={setFilters}
        onSubmit={runSearch}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        isLoading={overviewQuery.isFetching}
        groupOptions={groupOptions}
      />

      {submitted == null && (
        <div className="text-text-secondary flex flex-col items-center gap-2 py-12 text-sm">
          <BarChart3 className="size-6" aria-hidden="true" />
          {localize('com_ui_tars_audit_prompt')}
        </div>
      )}

      {person != null && range != null && (
        <section className="border-border-light bg-surface-primary space-y-4 rounded-xl border p-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="min-w-0">
                <h2 className="text-text-primary truncate text-base font-semibold">
                  {personIdentity(person, person.id).primary}
                </h2>
                <p className="text-text-secondary truncate text-xs">
                  {[personIdentity(person, person.id).secondary, period]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
            {exportButton}
          </header>
          <Person userId={person.id} range={range} locale={locale} />
        </section>
      )}

      {person == null && overviewQuery.isError && (
        <Alert variant="error">{localize('com_ui_tars_report_failed')}</Alert>
      )}

      {person == null && range != null && overviewQuery.isFetching && overview == null && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {person == null && range != null && overview != null && (
        <>
          <Tiles
            tiles={tiles}
            label={localize('com_ui_tars_report_overview')}
            className="grid-cols-2 sm:grid-cols-3 xl:grid-cols-5"
            loading={overviewQuery.isFetching}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Radio
              tone="accent"
              options={[
                { value: 'overview', label: localize('com_ui_tars_report_tab_overview') },
                {
                  value: 'groups',
                  label: `${localize('com_ui_tars_report_tab_groups')} ${usedGroups}`,
                },
                {
                  value: 'models',
                  label: `${localize('com_ui_tars_report_tab_models')} ${usedModels}`,
                },
                { value: 'embedding', label: 'Embedding' },
              ]}
              value={tab}
              onChange={(value) => setTab(value as ReportTab)}
              wrap
            />
            <div className="flex items-center gap-3">
              <span className="text-text-secondary hidden text-xs md:inline">{period}</span>
              {exportButton}
            </div>
          </div>

          {tab === 'overview' && (
            <div className="space-y-4">
              <Trend
                days={daily}
                title={localize('com_ui_tars_report_daily_usage')}
                locale={locale}
              />
              <div className="grid gap-4 lg:grid-cols-2">
                <Ranked
                  title={localize('com_ui_tars_report_group_usage')}
                  icon={<Users className="text-series-2 size-4" aria-hidden="true" />}
                  barClassName="bg-series-2"
                  items={groupRows
                    .filter((row) => row.total_tokens > 0)
                    .map((row) => ({
                      key: String(row.user_group_id ?? ''),
                      label: row.user_group_name ?? String(row.user_group_id ?? ''),
                      value: row.total_tokens,
                    }))}
                  preview={OVERVIEW_PREVIEW}
                  onShowAll={() => setTab('groups')}
                  showAllLabel={localize('com_ui_tars_report_view_all_groups', {
                    0: String(usedGroups),
                  })}
                />
                <Ranked
                  title={localize('com_ui_tars_report_by_model')}
                  icon={<Box className="text-series-8 size-4" aria-hidden="true" />}
                  items={models.filter((model) => model.value > 0)}
                  preview={OVERVIEW_PREVIEW}
                  onShowAll={() => setTab('models')}
                  showAllLabel={localize('com_ui_tars_report_view_all_models', {
                    0: String(usedModels),
                  })}
                />
              </div>
            </div>
          )}

          {tab === 'groups' && (
            <Groups
              rows={groupRows}
              total={totals.tokens}
              selectedId={group?.id ?? null}
              onSelect={(id, name) => setGroup({ id, name })}
            />
          )}

          {tab === 'models' && (
            <Ranked
              title={localize('com_ui_tars_report_by_model')}
              icon={<Box className="text-series-8 size-4" aria-hidden="true" />}
              items={models}
              foldEmpty
            />
          )}

          {tab === 'embedding' && <EmbeddingUsage range={range} userGroupIds={groupIds} />}
        </>
      )}

      {group != null && range != null && (
        <Members
          groupId={group.id}
          groupName={group.name}
          range={range}
          locale={locale}
          onClose={() => setGroup(null)}
        />
      )}
    </div>
  );
}
