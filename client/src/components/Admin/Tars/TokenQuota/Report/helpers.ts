import type { TTarsTokenDailyUsage, TTarsTokenGroupUsage } from 'librechat-data-provider';
import { presetRange } from '../../Audit/helpers';

/** The report opens on the last 30 days, one of the quick ranges its filter offers. */
export const defaultReportRange = (): { start: string; end: string } => presetRange('month30');

/**
 * A `YYYY-MM-DD` day as the trend axis (`11/25`) and its table (`11/25（週三）`)
 * read it; the string itself when it is not a date.
 */
export const dayLabels = (date: string, locale: string): { short: string; full: string } => {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return { short: date, full: date };
  }
  const value = new Date(year, month - 1, day);
  return {
    short: value.toLocaleDateString(locale, { month: '2-digit', day: '2-digit' }),
    full: value.toLocaleDateString(locale, { month: '2-digit', day: '2-digit', weekday: 'short' }),
  };
};

/**
 * The trailing 30 days, used by the quota tabs to show recent consumption next
 * to the ceilings they set. Callers must memoize it — a fresh object each render
 * would re-key the query.
 */
export const recentReportRange = (): { start_date: string; end_date: string } => {
  const today = new Date();
  const monthAgo = new Date(today);
  monthAgo.setDate(today.getDate() - 30);
  return { start_date: toDateInput(monthAgo), end_date: toDateInput(today) };
};

export const toDateInput = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;

export const formatTokens = (value: number | null | undefined): string =>
  (value ?? 0).toLocaleString();

export const percentOf = (value: number, total: number): number =>
  total === 0 ? 0 : Math.round((value / total) * 100);

/** `2026-08-14` → `8/14`, the compact form the trend axis needs. */
export const shortDate = (date: string): string => {
  const parts = date.split('-');
  return parts.length >= 3 ? `${Number(parts[1])}/${Number(parts[2])}` : date;
};

/**
 * The whole period as one series. pwc_tars pre-fills every date per group, so
 * summing the groups keeps the empty days that make a quiet week visible.
 */
export const totalDailyUsage = (groups: TTarsTokenGroupUsage[]): TTarsTokenDailyUsage[] => {
  const days = new Map<string, TTarsTokenDailyUsage>();
  for (const group of groups) {
    for (const day of group.daily_usage ?? []) {
      const current = days.get(day.date);
      if (current == null) {
        days.set(day.date, { ...day });
        continue;
      }
      current.log_count += day.log_count;
      current.total_tokens += day.total_tokens;
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
};

export interface ReportTotals {
  tokens: number;
  logs: number;
  users: number;
}

export const NO_GROUP_ID = '__none__';

/** Headline totals. `users` counts the accounts the groups cover, not the logs. */
export const reportTotals = (groups: TTarsTokenGroupUsage[]): ReportTotals =>
  groups.reduce<ReportTotals>(
    (totals, group) => ({
      tokens: totals.tokens + group.total_tokens,
      logs: totals.logs + group.log_count,
      users: totals.users + group.user_count,
    }),
    { tokens: 0, logs: 0, users: 0 },
  );
