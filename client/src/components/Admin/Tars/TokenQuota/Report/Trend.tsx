import { useState } from 'react';
import { TooltipAnchor } from '@librechat/client';
import type { TTarsTokenDailyUsage } from 'librechat-data-provider';
import type { ReportView } from './Toggle';
import { dayLabels, formatTokens } from './helpers';
import { useLocalize } from '~/hooks';
import Toggle from './Toggle';
import { cn } from '~/utils';

/** A number in the detail table; a zero is faded so the busy days stand out. */
function Count({ value }: { value: number }) {
  return (
    <span className={value === 0 ? 'text-text-tertiary' : 'text-text-primary'}>
      {formatTokens(value)}
    </span>
  );
}

/**
 * Token usage per day across the period: the totals that matter first (sum,
 * daily average, the peak and its day, how many days saw use), then one bar
 * per day relative to the busiest with the average as a dashed rule, or the
 * same days as a table with calls and, where pwc_tars reports them, the input
 * and output split. Each bar names its day and value on hover.
 */
export default function Trend({
  days,
  title,
  locale,
  compact,
}: {
  days: TTarsTokenDailyUsage[];
  title: string;
  locale: string;
  compact?: boolean;
}) {
  const localize = useLocalize();
  const [view, setView] = useState<ReportView>('chart');

  const total = days.reduce((sum, day) => sum + day.total_tokens, 0);
  const calls = days.reduce((sum, day) => sum + day.log_count, 0);
  const busiest = days.reduce<TTarsTokenDailyUsage | null>(
    (best, day) => (best == null || day.total_tokens > best.total_tokens ? day : best),
    null,
  );
  const peak = busiest?.total_tokens ?? 0;
  const active = days.filter((day) => day.total_tokens > 0).length;
  const average = days.length === 0 ? 0 : total / days.length;
  /** pwc_tars splits input and output only in a person's series. */
  const hasSplit = days.some((day) => day.prompt_tokens != null || day.completion_tokens != null);
  const labelStep = Math.max(1, Math.ceil(days.length / 12));
  const labels = days.map((day) => dayLabels(day.date, locale));

  const facts: { label: string; value: string; hint?: string }[] = [
    { label: localize('com_ui_tars_audit_stats_total'), value: formatTokens(total) },
    {
      label: localize('com_ui_tars_audit_stats_daily_average'),
      value: formatTokens(Math.round(average)),
    },
    {
      label: localize('com_ui_tars_audit_stats_peak'),
      value: busiest == null || peak === 0 ? '—' : formatTokens(peak),
      hint: busiest == null || peak === 0 ? undefined : dayLabels(busiest.date, locale).full,
    },
    {
      label: localize('com_ui_tars_report_active_days'),
      value: `${active} / ${days.length}`,
    },
  ];

  const barLabel = (day: TTarsTokenDailyUsage, index: number) =>
    `${labels[index].full} · ${formatTokens(day.total_tokens)} Token · ${localize(
      'com_ui_tars_report_calls_count',
      { 0: formatTokens(day.log_count) },
    )}`;

  const cell = 'px-4 py-2 text-right tabular-nums';
  const head = 'px-4 py-2 text-right font-medium whitespace-nowrap';

  return (
    <section
      aria-label={title}
      className="border-border-light bg-surface-primary min-w-0 rounded-xl border"
    >
      <header className="border-border-light flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h3 className="text-text-primary text-sm font-semibold">{title}</h3>
        <Toggle view={view} onChange={setView} />
      </header>

      <div className="@container space-y-4 p-4">
        {total === 0 ? (
          <p className="text-text-secondary py-6 text-center text-sm">
            {localize('com_ui_tars_audit_no_data')}
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
              {facts.map((fact) => (
                <div key={fact.label} className="bg-surface-secondary min-w-0 rounded-lg px-3 py-2">
                  <dt className="text-text-secondary truncate text-xs">{fact.label}</dt>
                  <dd className="text-text-primary truncate text-base font-semibold tabular-nums">
                    {fact.value}
                  </dd>
                  {fact.hint != null && (
                    <dd className="text-text-secondary truncate text-xs">{fact.hint}</dd>
                  )}
                </div>
              ))}
            </dl>

            {view === 'chart' ? (
              <div className="overflow-x-auto pr-1">
                <div className="min-w-[32rem]">
                  <div
                    className={cn(
                      'border-border-light relative flex items-end gap-0.5 border-b',
                      compact ? 'h-36' : 'h-52',
                    )}
                  >
                    <div
                      aria-hidden="true"
                      className="border-border-heavy pointer-events-none absolute inset-x-0 border-t border-dashed"
                      style={{ bottom: `${peak === 0 ? 0 : (average / peak) * 100}%` }}
                    />
                    {days.map((day, index) => (
                      <TooltipAnchor
                        key={day.date}
                        description={barLabel(day, index)}
                        side="top"
                        render={
                          <div
                            role="img"
                            aria-label={barLabel(day, index)}
                            className="group flex h-full min-w-0 flex-1 items-end justify-center"
                          >
                            <div
                              className={cn(
                                'w-full max-w-12 rounded-t transition-colors',
                                day.total_tokens >= average
                                  ? 'bg-accent-primary'
                                  : 'bg-accent-primary/40 group-hover:bg-accent-primary/70',
                              )}
                              style={{
                                height: `${peak === 0 ? 0 : Math.max((day.total_tokens / peak) * 100, day.total_tokens > 0 ? 2 : 0)}%`,
                              }}
                            />
                          </div>
                        }
                      />
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-0.5" aria-hidden="true">
                    {days.map((day, index) => (
                      <span
                        key={day.date}
                        className="text-text-secondary min-w-0 flex-1 text-center text-xs whitespace-nowrap tabular-nums"
                      >
                        {index % labelStep === 0 ? labels[index].short : ''}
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
              <div className="border-border-light max-h-80 overflow-auto rounded-lg border">
                <table className="w-full min-w-[20rem] text-sm sm:min-w-[30rem]">
                  <thead className="bg-surface-secondary text-text-secondary sticky top-0 text-xs">
                    <tr>
                      <th scope="col" className="px-4 py-2 text-left font-medium">
                        {localize('com_ui_tars_audit_stats_col_day')}
                      </th>
                      <th scope="col" className="w-2/5 px-4 py-2 text-left font-medium">
                        {localize('com_ui_tars_report_col_tokens')}
                      </th>
                      <th scope="col" className={head}>
                        {localize('com_ui_tars_report_col_logs')}
                      </th>
                      {hasSplit && (
                        <>
                          <th scope="col" className={cn(head, 'hidden md:table-cell')}>
                            {localize('com_ui_tars_usage_input_tokens')}
                          </th>
                          <th scope="col" className={cn(head, 'hidden md:table-cell')}>
                            {localize('com_ui_tars_usage_output_tokens')}
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day, index) => (
                      <tr
                        key={day.date}
                        className="border-border-light hover:bg-surface-secondary border-t"
                      >
                        <td
                          className={cn(
                            'px-4 py-2 whitespace-nowrap tabular-nums',
                            day.total_tokens === 0 ? 'text-text-tertiary' : 'text-text-primary',
                          )}
                        >
                          {labels[index].full}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-3">
                            <span className="w-24 shrink-0 text-right tabular-nums">
                              <Count value={day.total_tokens} />
                            </span>
                            <div className="bg-surface-tertiary h-2 min-w-0 flex-1 overflow-hidden rounded-full">
                              <div
                                className={cn(
                                  'h-full rounded-full',
                                  day.total_tokens >= average
                                    ? 'bg-accent-primary'
                                    : 'bg-accent-primary/40',
                                )}
                                style={{
                                  width: `${peak === 0 ? 0 : (day.total_tokens / peak) * 100}%`,
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className={cell}>
                          <Count value={day.log_count} />
                        </td>
                        {hasSplit && (
                          <>
                            <td className={cn(cell, 'hidden md:table-cell')}>
                              <Count value={day.prompt_tokens ?? 0} />
                            </td>
                            <td className={cn(cell, 'hidden md:table-cell')}>
                              <Count value={day.completion_tokens ?? 0} />
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-surface-secondary text-text-primary sticky bottom-0 font-medium">
                    <tr className="border-border-light border-t">
                      <th scope="row" className="px-4 py-2 text-left font-medium">
                        {localize('com_ui_tars_audit_stats_total')}
                      </th>
                      <td className="px-4 py-2">
                        <span className="inline-block w-24 text-right tabular-nums">
                          {formatTokens(total)}
                        </span>
                      </td>
                      <td className={cell}>{formatTokens(calls)}</td>
                      {hasSplit && (
                        <>
                          <td className={cn(cell, 'hidden md:table-cell')}>
                            {formatTokens(
                              days.reduce((sum, day) => sum + (day.prompt_tokens ?? 0), 0),
                            )}
                          </td>
                          <td className={cn(cell, 'hidden md:table-cell')}>
                            {formatTokens(
                              days.reduce((sum, day) => sum + (day.completion_tokens ?? 0), 0),
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
