import { useMemo, useState } from 'react';
import { Button, TooltipAnchor } from '@librechat/client';
import {
  Bot,
  Box,
  Brain,
  BookOpen,
  ThumbsUp,
  ThumbsDown,
  UserRound,
  MessageSquareText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ReportView } from '../TokenQuota/Report/Toggle';
import type { RankItem, Trend, TrendBucket } from './stats';
import type { TranslationKeys } from '~/hooks';
import type { AuditRow } from './helpers';
import { auditStats, messageTrend } from './stats';
import Toggle from '../TokenQuota/Report/Toggle';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** A ranking shows this many rows until the reader asks for the rest. */
const RANK_PREVIEW = 5;

/** A bordered panel with its title row; the statistics tab is a grid of these. */
function Panel({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn('border-border-light bg-surface-primary min-w-0 rounded-xl border', className)}
      aria-label={title}
    >
      <header className="border-border-light flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h3 className="text-text-primary text-sm font-semibold">{title}</h3>
        {aside}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Empty() {
  const localize = useLocalize();
  return (
    <p className="text-text-secondary py-6 text-center text-sm">
      {localize('com_ui_tars_audit_no_data')}
    </p>
  );
}

/** A number in the detail table; a zero is faded so the busy days stand out. */
function Count({ value }: { value: number }) {
  return (
    <span className={value === 0 ? 'text-text-tertiary' : 'text-text-primary'}>
      {value.toLocaleString()}
    </span>
  );
}

/**
 * The trend's detail table: per day (or month) the messages with a bar against
 * the busiest, then conversations, users and ratings, and a total row. Idle
 * days stay listed and faded, so a gap reads as a gap.
 */
function TrendTable({ trend, peak, average }: { trend: Trend; peak: number; average: number }) {
  const localize = useLocalize();
  const totals = trend.buckets.reduce(
    (sum, bucket) => ({
      count: sum.count + bucket.count,
      likes: sum.likes + bucket.likes,
      dislikes: sum.dislikes + bucket.dislikes,
    }),
    { count: 0, likes: 0, dislikes: 0 },
  );
  const cell = 'px-4 py-2 text-right tabular-nums';
  const head = 'px-4 py-2 text-right font-medium whitespace-nowrap';

  return (
    <div className="border-border-light max-h-80 overflow-auto rounded-lg border">
      <table className="w-full min-w-[20rem] text-sm sm:min-w-[30rem]">
        <thead className="bg-surface-secondary text-text-secondary sticky top-0 text-xs">
          <tr>
            <th scope="col" className="px-4 py-2 text-left font-medium">
              {localize(
                trend.unit === 'day'
                  ? 'com_ui_tars_audit_stats_col_day'
                  : 'com_ui_tars_audit_stats_col_month',
              )}
            </th>
            <th scope="col" className="w-2/5 px-4 py-2 text-left font-medium">
              {localize('com_ui_tars_audit_total_messages')}
            </th>
            <th scope="col" className={head}>
              {localize('com_ui_tars_audit_total_conversations')}
            </th>
            <th scope="col" className={cn(head, 'hidden sm:table-cell')}>
              {localize('com_ui_tars_audit_total_users')}
            </th>
            <th scope="col" className={cn(head, 'hidden md:table-cell')}>
              {localize('com_ui_tars_audit_col_like')}
            </th>
            <th scope="col" className={cn(head, 'hidden md:table-cell')}>
              {localize('com_ui_tars_audit_col_dislike')}
            </th>
          </tr>
        </thead>
        <tbody>
          {trend.buckets.map((bucket) => (
            <tr
              key={bucket.key}
              className="border-border-light hover:bg-surface-secondary border-t"
            >
              <td
                className={cn(
                  'px-4 py-2 whitespace-nowrap tabular-nums',
                  bucket.count === 0 ? 'text-text-tertiary' : 'text-text-primary',
                )}
              >
                {bucket.fullLabel}
              </td>
              <td className="px-4 py-2">
                <div className="flex items-center gap-3">
                  <span className="w-10 shrink-0 text-right tabular-nums">
                    <Count value={bucket.count} />
                  </span>
                  <div className="bg-surface-tertiary h-2 min-w-0 flex-1 overflow-hidden rounded-full">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        bucket.count >= average ? 'bg-accent-primary' : 'bg-accent-primary/40',
                      )}
                      style={{ width: `${peak === 0 ? 0 : (bucket.count / peak) * 100}%` }}
                    />
                  </div>
                </div>
              </td>
              <td className={cell}>
                <Count value={bucket.conversations} />
              </td>
              <td className={cn(cell, 'hidden sm:table-cell')}>
                <Count value={bucket.users} />
              </td>
              <td className={cn(cell, 'hidden md:table-cell')}>
                <Count value={bucket.likes} />
              </td>
              <td className={cn(cell, 'hidden md:table-cell')}>
                <Count value={bucket.dislikes} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-surface-secondary text-text-primary sticky bottom-0 font-medium">
          <tr className="border-border-light border-t">
            <th scope="row" className="px-4 py-2 text-left font-medium">
              {localize('com_ui_tars_audit_stats_total')}
            </th>
            <td className="px-4 py-2">
              <span className="inline-block w-10 text-right tabular-nums">
                {totals.count.toLocaleString()}
              </span>
            </td>
            <td className={cell}>—</td>
            <td className={cn(cell, 'hidden sm:table-cell')}>—</td>
            <td className={cn(cell, 'hidden md:table-cell')}>{totals.likes.toLocaleString()}</td>
            <td className={cn(cell, 'hidden md:table-cell')}>{totals.dislikes.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Messages over the period as one bar per day (or month), relative to the
 * busiest, with the average as a dashed rule. Each bar names its value on
 * hover; the detail view lists the numbers with the conversations, people and
 * ratings behind them.
 */
function TrendPanel({ trend }: { trend: Trend }) {
  const localize = useLocalize();
  const [view, setView] = useState<ReportView>('chart');
  const { buckets } = trend;
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const busiest = buckets.reduce<TrendBucket | null>(
    (best, bucket) => (best == null || bucket.count > best.count ? bucket : best),
    null,
  );
  const peak = busiest?.count ?? 0;
  const active = buckets.filter((bucket) => bucket.count > 0).length;
  const average = buckets.length === 0 ? 0 : total / buckets.length;
  /** Every label would collide past a dozen bars, so only every nth is printed. */
  const labelStep = Math.max(1, Math.ceil(buckets.length / 12));
  const isDaily = trend.unit === 'day';
  const title = localize(
    isDaily ? 'com_ui_tars_audit_stats_daily' : 'com_ui_tars_audit_stats_monthly',
  );
  const barLabel = (bucket: TrendBucket) =>
    `${bucket.fullLabel} · ${localize('com_ui_tars_audit_message_count_label', {
      0: String(bucket.count),
    })}`;
  const facts: { label: string; value: string }[] = [
    { label: localize('com_ui_tars_audit_stats_total'), value: total.toLocaleString() },
    {
      label: localize(
        isDaily
          ? 'com_ui_tars_audit_stats_daily_average'
          : 'com_ui_tars_audit_stats_monthly_average',
      ),
      value: average.toFixed(1),
    },
    {
      label: localize('com_ui_tars_audit_stats_peak'),
      value: busiest == null || peak === 0 ? '—' : `${peak.toLocaleString()}（${busiest.label}）`,
    },
    {
      label: localize(
        isDaily ? 'com_ui_tars_audit_stats_active_days' : 'com_ui_tars_audit_stats_active_months',
      ),
      value: `${active} / ${buckets.length}`,
    },
  ];

  return (
    <Panel
      title={title}
      className="lg:col-span-2"
      aside={<Toggle view={view} onChange={setView} />}
    >
      {total === 0 ? (
        <Empty />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {facts.map((fact) => (
              <div key={fact.label} className="bg-surface-secondary rounded-lg px-3 py-2">
                <dt className="text-text-secondary text-xs">{fact.label}</dt>
                <dd className="text-text-primary text-base font-semibold tabular-nums">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
          {view === 'chart' ? (
            <div className="overflow-x-auto pr-1">
              <div className="min-w-[32rem]">
                <div className="border-border-light relative flex h-48 items-end gap-0.5 border-b">
                  <div
                    aria-hidden="true"
                    className="border-border-heavy pointer-events-none absolute inset-x-0 border-t border-dashed"
                    style={{ bottom: `${peak === 0 ? 0 : (average / peak) * 85}%` }}
                  />
                  {buckets.map((bucket) => (
                    <TooltipAnchor
                      key={bucket.key}
                      description={barLabel(bucket)}
                      side="top"
                      render={
                        <div
                          role="img"
                          aria-label={barLabel(bucket)}
                          className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                        >
                          {buckets.length <= 31 && bucket.count > 0 && (
                            <span className="text-text-secondary text-xs tabular-nums">
                              {bucket.count}
                            </span>
                          )}
                          <div
                            className={cn(
                              'w-full max-w-12 rounded-t transition-colors',
                              bucket.count >= average
                                ? 'bg-accent-primary'
                                : 'bg-accent-primary/40 group-hover:bg-accent-primary/70',
                            )}
                            style={{
                              height: `${peak === 0 ? 0 : Math.max((bucket.count / peak) * 85, bucket.count > 0 ? 2 : 0)}%`,
                            }}
                          />
                        </div>
                      }
                    />
                  ))}
                </div>
                <div className="mt-1.5 flex gap-0.5" aria-hidden="true">
                  {buckets.map((bucket, index) => (
                    <span
                      key={bucket.key}
                      className="text-text-secondary min-w-0 flex-1 text-center text-xs whitespace-nowrap tabular-nums"
                    >
                      {index % labelStep === 0 ? bucket.label : ''}
                    </span>
                  ))}
                </div>
                <p className="text-text-secondary mt-2 flex items-center gap-1.5 text-xs">
                  <span
                    aria-hidden="true"
                    className="border-border-heavy w-5 border-t border-dashed"
                  />
                  {localize('com_ui_tars_audit_stats_average_line')}
                </p>
              </div>
            </div>
          ) : (
            <TrendTable trend={trend} peak={peak} average={average} />
          )}
        </div>
      )}
    </Panel>
  );
}

/** Likes against dislikes, with the share of good ratings and where the dislikes went. */
function FeedbackPanel({
  likes,
  dislikes,
  commented,
  dislikedAgents,
}: {
  likes: number;
  dislikes: number;
  commented: number;
  dislikedAgents: RankItem[];
}) {
  const localize = useLocalize();
  const rated = likes + dislikes;
  const likeShare = rated === 0 ? 0 : Math.round((likes / rated) * 100);
  const legend: { icon: LucideIcon; label: string; value: number; tone: string }[] = [
    {
      icon: ThumbsUp,
      label: localize('com_ui_tars_audit_col_like'),
      value: likes,
      tone: 'text-status-success',
    },
    {
      icon: ThumbsDown,
      label: localize('com_ui_tars_audit_col_dislike'),
      value: dislikes,
      tone: 'text-status-error',
    },
    {
      icon: MessageSquareText,
      label: localize('com_ui_tars_audit_feedback_commented'),
      value: commented,
      tone: 'text-status-warning',
    },
  ];

  return (
    <Panel title={localize('com_ui_tars_audit_feedback_split')}>
      {rated === 0 && commented === 0 ? (
        <p className="text-text-secondary py-6 text-center text-sm">
          {localize('com_ui_tars_audit_stats_no_feedback')}
        </p>
      ) : (
        <div className="space-y-4">
          {rated > 0 && (
            <>
              <div>
                <p className="text-text-primary text-3xl font-semibold tabular-nums">
                  {likeShare}%
                </p>
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_audit_stats_like_share', { 0: String(rated) })}
                </p>
              </div>
              <div
                className="flex h-3 gap-0.5 overflow-hidden rounded-full"
                role="img"
                aria-label={localize('com_ui_tars_audit_like_share', { 0: String(likeShare) })}
              >
                {likes > 0 && (
                  <div className="bg-status-success h-full" style={{ width: `${likeShare}%` }} />
                )}
                {dislikes > 0 && <div className="bg-status-error h-full flex-1" />}
              </div>
            </>
          )}
          <ul className="space-y-1.5 text-sm">
            {legend.map(({ icon: Icon, label, value, tone }) => (
              <li key={label} className="flex items-center justify-between gap-2">
                <span className="text-text-secondary flex items-center gap-1.5">
                  <Icon className={cn('size-4', tone)} aria-hidden="true" />
                  {label}
                </span>
                <span className="text-text-primary font-medium tabular-nums">
                  {value.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
          {dislikedAgents.length > 0 && (
            <div className="border-border-light border-t pt-3">
              <p className="text-text-secondary mb-1.5 text-xs">
                {localize('com_ui_tars_audit_stats_most_disliked')}
              </p>
              <ul className="space-y-1 text-sm">
                {dislikedAgents.slice(0, 3).map((agent) => (
                  <li key={agent.key} className="flex items-center justify-between gap-2">
                    <span className="text-text-primary truncate" title={agent.label}>
                      {agent.label}
                    </span>
                    <span className="text-text-primary flex shrink-0 items-center gap-1 tabular-nums">
                      <ThumbsDown className="text-status-error size-3.5" aria-hidden="true" />
                      {agent.count}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

const AGENT_KIND_ICONS = { agent: Bot, general: Brain, deleted: Bot } as const;

/**
 * One ranking: each row's name, its count and share, and a bar relative to the
 * busiest. The bar takes the panel's own tint; names and numbers stay in text
 * colors. The first five show, the rest behind a toggle.
 */
function RankingPanel({
  title,
  icon: Icon,
  iconClassName,
  barClassName,
  items,
  total,
  showConversations = false,
}: {
  title: string;
  icon: LucideIcon;
  iconClassName: string;
  barClassName: string;
  items: RankItem[];
  total: number;
  showConversations?: boolean;
}) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, RANK_PREVIEW);
  const busiest = items[0]?.count ?? 0;

  return (
    <Panel
      title={title}
      aside={<Icon className={cn('size-4', iconClassName)} aria-hidden="true" />}
    >
      {items.length === 0 ? (
        <Empty />
      ) : (
        <>
          <ol className="space-y-3">
            {shown.map((item) => {
              const share = total === 0 ? 0 : Math.round((item.count / total) * 100);
              const KindIcon = item.kind == null ? null : AGENT_KIND_ICONS[item.kind];
              return (
                <li key={item.key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span
                      className={cn(
                        'flex min-w-0 items-center gap-1.5',
                        item.kind === 'deleted' ? 'text-text-secondary' : 'text-text-primary',
                      )}
                      title={item.label}
                    >
                      {KindIcon != null && (
                        <KindIcon
                          className="text-text-tertiary size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="text-text-secondary shrink-0 text-xs tabular-nums">
                      <span className="text-text-primary text-sm font-medium">
                        {item.count.toLocaleString()}
                      </span>
                      {` · ${share}%`}
                      {showConversations &&
                        ` · ${localize('com_ui_tars_audit_stats_conversations', {
                          0: String(item.conversations),
                        })}`}
                    </span>
                  </div>
                  <div className="bg-surface-tertiary h-1.5 overflow-hidden rounded-full">
                    <div
                      className={cn('h-full rounded-full', barClassName)}
                      style={{ width: `${busiest === 0 ? 0 : (item.count / busiest) * 100}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
          {items.length > RANK_PREVIEW && (
            <Button
              type="button"
              variant="link-accent"
              size="bare-xs"
              className="mt-3"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded
                ? localize('com_ui_show_less')
                : localize('com_ui_tars_audit_stats_show_all', { 0: String(items.length) })}
            </Button>
          )}
        </>
      )}
    </Panel>
  );
}

/**
 * The statistics tab: the period's trend, the feedback split, and who and what
 * was used most. Counted over the same rows the other tabs list, so every
 * number here agrees with the tiles above and the tables beside it.
 */
export default function Statistics({
  rows,
  start,
  end,
  locale,
}: {
  rows: AuditRow[];
  start: string;
  end: string;
  locale: string;
}) {
  const localize = useLocalize();
  const trend = useMemo(() => messageTrend(rows, start, end, locale), [rows, start, end, locale]);
  const stats = useMemo(() => auditStats(rows, localize), [rows, localize]);

  if (rows.length === 0) {
    return (
      <div className="text-text-secondary py-12 text-center text-sm">
        {localize('com_ui_tars_audit_no_data')}
      </div>
    );
  }

  const rankings: {
    titleKey: TranslationKeys;
    icon: LucideIcon;
    iconClassName: string;
    barClassName: string;
    items: RankItem[];
    showConversations?: boolean;
  }[] = [
    {
      titleKey: 'com_ui_tars_audit_agent_stats',
      icon: Bot,
      iconClassName: 'text-series-5',
      barClassName: 'bg-series-5',
      items: stats.agents,
      showConversations: true,
    },
    {
      titleKey: 'com_ui_tars_audit_stats_kbs',
      icon: BookOpen,
      iconClassName: 'text-series-4',
      barClassName: 'bg-series-4',
      items: stats.knowledgeBases,
    },
    {
      titleKey: 'com_ui_tars_audit_stats_users',
      icon: UserRound,
      iconClassName: 'text-series-2',
      barClassName: 'bg-series-2',
      items: stats.users,
      showConversations: true,
    },
    {
      titleKey: 'com_ui_tars_audit_stats_models',
      icon: Box,
      iconClassName: 'text-series-8',
      barClassName: 'bg-series-8',
      items: stats.models,
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-text-secondary text-sm">
        {localize('com_ui_tars_audit_period')}
        {': '}
        {start} ~ {end}
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <TrendPanel trend={trend} />
        <FeedbackPanel
          likes={stats.likes}
          dislikes={stats.dislikes}
          commented={stats.commented}
          dislikedAgents={stats.dislikedAgents}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {rankings.map(({ titleKey, ...ranking }) => (
          <RankingPanel
            key={titleKey}
            title={localize(titleKey)}
            total={rows.length}
            {...ranking}
          />
        ))}
      </div>
    </div>
  );
}
