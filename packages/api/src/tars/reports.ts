import { tarsFetch } from './client';

/** One day of a series; pwc_tars pre-fills every date in the range, gaps included. */
export interface TarsTokenDailyUsage {
  date: string;
  log_count: number;
  total_tokens: number;
  prompt_tokens?: number;
  completion_tokens?: number;
}

/** A user group's usage for the period (`cal_group_overview`). */
export interface TarsTokenGroupUsage {
  user_group_id: string | number | null;
  user_group_name: string | null;
  user_count: number;
  log_count: number;
  total_tokens: number;
  daily_usage: TarsTokenDailyUsage[];
}

export interface TarsTokenDomainUsage {
  domain_id: string | null;
  domain_name: string | null;
  total_tokens: number;
}

/** `usage_rate` is already a percentage of the period's model tokens. */
export interface TarsTokenModelUsage {
  model_name: string;
  total_tokens: number;
  usage_rate: number;
}

export interface TarsTokenOverallUsage {
  user_count: number;
  log_count: number;
  total_tokens: number;
  daily_usage: TarsTokenDailyUsage[];
}

export interface TarsTokenReportOverview {
  group_overview: TarsTokenGroupUsage[];
  domain_usage: TarsTokenDomainUsage[];
  model_usage: TarsTokenModelUsage[];
  date_range: { start_date: string; end_date: string };
  overall?: TarsTokenOverallUsage;
}

/** One member's usage inside the selected groups (`cal_user_group_all_users_usage`). */
export interface TarsTokenUserUsage {
  user_id: string | number | null;
  username: string | null;
  display_name: string | null;
  email: string | null;
  user_group_ids: string[];
  log_count: number;
  total_tokens: number;
  usage_by_provider: {
    openai: number;
    gemini: number;
    anthropic: number;
  };
}

/** Providers a quota is set on, plus `other` for every model that is none of them (vLLM and the like). */
export interface TarsTokenProviderTotals {
  openai: number;
  gemini: number;
  anthropic: number;
  other: number;
}

/**
 * One person's usage for the period split by provider (`cal_users_usage_by_provider`):
 * counted by user id alone, background processing included, as the personal report counts it.
 */
export interface TarsTokenPersonProviderUsage {
  user_id: string;
  log_count: number;
  total_tokens: number;
  usage_by_provider: TarsTokenProviderTotals;
}

/** One person's period totals plus the day-by-day series behind them. */
export interface TarsTokenUserUsageDetail {
  user_id: string;
  log_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  daily_usage: TarsTokenDailyUsage[];
}

/** A row of the raw `token_usage_log` dump, used only by the export. */
export interface TarsTokenUsageLogRow {
  id: string;
  user_id: string | null;
  username: string | null;
  display_name: string | null;
  domain_id: string | null;
  user_group_id: string | null;
  user_group_name: string | null;
  provider: string | null;
  model_id: string | null;
  /** The row's model profile name, else its message's model; absent from an older pwc_tars. */
  model_name?: string | null;
  conversation_id: string | null;
  message_id: string | null;
  ref_type: string | null;
  /**
   * Which end recorded the row: tars, tars.ai or langflow (librechat before the rename); null
   * for rows from before it was kept.
   */
  source?: string | null;
  /** The saved LibreChat agent the usage ran for; null for TARS chats and unsaved agents. */
  agent_id?: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  created_at: string | null;
}

/** Every account's period totals, group-agnostic (`cal_all_user_usage`). */
export interface TarsTokenAccountUsage {
  user_id: string | number | null;
  username: string | null;
  display_name: string | null;
  log_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface TarsTokenReportExport {
  group_usage: TarsTokenGroupUsage[];
  usage_summary: TarsTokenAccountUsage[];
  user_usage_log: TarsTokenUsageLogRow[];
  date_range: { start_date: string; end_date: string };
}

/** Dates are `YYYY-MM-DD`; pwc_tars reads them as whole days in Asia/Taipei. */
export interface TarsTokenReportRange {
  start_date: string;
  end_date: string;
}

interface TarsReportEnvelope<T> {
  success?: boolean;
  status?: string;
  data: T;
}

const REPORTS_BASE = '/api/reports';

/**
 * These scan `token_usage_log` for the whole range and, for the export, dump
 * every row — well past the shared 15s default on a busy month.
 */
const REPORT_TIMEOUT_MS = 60_000;

async function postReport<T>(path: string, body: unknown, baseUrl?: string): Promise<T> {
  const response = await tarsFetch<TarsReportEnvelope<T>>(`${REPORTS_BASE}${path}`, {
    method: 'POST',
    body,
    timeoutMs: REPORT_TIMEOUT_MS,
    baseUrl,
  });
  return response.data;
}

/** Group totals, plus the specialized-brain and model splits for the period. */
export async function fetchTarsTokenReportOverview(
  range: TarsTokenReportRange,
  userGroupIds?: string[],
  baseUrl?: string,
): Promise<TarsTokenReportOverview> {
  const data = await postReport<TarsTokenReportOverview>(
    '/get_group_token_overview',
    userGroupIds != null && userGroupIds.length > 0
      ? { ...range, user_group_ids: userGroupIds }
      : range,
    baseUrl,
  );
  return {
    group_overview: data?.group_overview ?? [],
    domain_usage: data?.domain_usage ?? [],
    model_usage: data?.model_usage ?? [],
    date_range: data?.date_range ?? range,
    overall: data?.overall,
  };
}

/**
 * Member totals for the given groups. pwc_tars also returns every underlying
 * usage-log id per member; that is dropped here — nothing renders it, and on a
 * busy month it is by far the largest part of the payload.
 */
export async function fetchTarsTokenReportMembers(
  range: TarsTokenReportRange,
  userGroupIds: string[],
  baseUrl?: string,
): Promise<TarsTokenUserUsage[]> {
  const data = await postReport<{ user_usage?: TarsTokenUserUsage[] }>(
    '/get_group_users_token_overview',
    { ...range, user_group_ids: userGroupIds },
    baseUrl,
  );
  return (data?.user_usage ?? []).map((user) => ({
    user_id: user.user_id,
    username: user.username,
    display_name: user.display_name,
    email: user.email ?? null,
    user_group_ids: user.user_group_ids ?? [],
    log_count: user.log_count,
    total_tokens: user.total_tokens,
    usage_by_provider: {
      openai: user.usage_by_provider?.openai ?? 0,
      gemini: user.usage_by_provider?.gemini ?? 0,
      anthropic: user.usage_by_provider?.anthropic ?? 0,
    },
  }));
}

/** Each named person's usage for the period, split by provider. */
export async function fetchTarsTokenReportProviders(
  range: TarsTokenReportRange,
  userIds: string[],
  baseUrl?: string,
): Promise<TarsTokenPersonProviderUsage[]> {
  const data = await postReport<{ user_usage?: TarsTokenPersonProviderUsage[] }>(
    '/get_users_token_by_provider',
    { ...range, user_ids: userIds },
    baseUrl,
  );
  return (data?.user_usage ?? []).map((user) => ({
    user_id: String(user.user_id),
    log_count: user.log_count ?? 0,
    total_tokens: user.total_tokens ?? 0,
    usage_by_provider: {
      openai: user.usage_by_provider?.openai ?? 0,
      gemini: user.usage_by_provider?.gemini ?? 0,
      anthropic: user.usage_by_provider?.anthropic ?? 0,
      other: user.usage_by_provider?.other ?? 0,
    },
  }));
}

/** One person's period totals and daily series. */
export async function fetchTarsTokenReportUser(
  range: TarsTokenReportRange,
  userId: string,
  baseUrl?: string,
): Promise<TarsTokenUserUsageDetail | null> {
  const data = await postReport<{ usage_summary?: TarsTokenUserUsageDetail }>(
    '/get_user_token_usage_detail',
    { ...range, user_id: userId },
    baseUrl,
  );
  return data?.usage_summary ?? null;
}

/** The three datasets behind the export: groups, every account, and raw logs. */
export async function fetchTarsTokenReportExport(
  range: TarsTokenReportRange,
  baseUrl?: string,
): Promise<TarsTokenReportExport> {
  const data = await postReport<TarsTokenReportExport>(
    '/export_token_usage_detail',
    range,
    baseUrl,
  );
  return {
    group_usage: data?.group_usage ?? [],
    usage_summary: data?.usage_summary ?? [],
    user_usage_log: data?.user_usage_log ?? [],
    date_range: data?.date_range ?? range,
  };
}
