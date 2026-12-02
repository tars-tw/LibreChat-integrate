import type { AgentKind, AuditRow } from './helpers';
import type { TranslationKeys } from '~/hooks';
import { agentKind, agentLabel, commentLines, distinctLabels, knowledgeBaseNames } from './helpers';
import { toDateValue } from '../Users/helpers';

type Localize = (key: TranslationKeys, values?: Record<string, string>) => string;

/** Past this many days the trend counts by month, so each bar stays wide enough to read. */
export const DAILY_LIMIT = 62;

export interface TrendBucket {
  key: string;
  /** The short axis label (`11/25`, or the month). */
  label: string;
  /** The table's label, with the weekday for a day. */
  fullLabel: string;
  /** Messages. */
  count: number;
  conversations: number;
  users: number;
  likes: number;
  dislikes: number;
}

export interface Trend {
  unit: 'day' | 'month';
  buckets: TrendBucket[];
}

const DAY_MS = 86_400_000;

/** A `YYYY-MM-DD` filter value as a local date, or null when it is not one. */
const parseDay = (value: string): Date | null => {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) {
    return null;
  }
  return new Date(year, month - 1, day);
};

/**
 * Messages per day across the searched period, every day present even when
 * empty so gaps show; per month once the period is long. A message outside the
 * period (listed because it was rated inside it) is left out of the trend.
 */
export const messageTrend = (
  rows: AuditRow[],
  start: string,
  end: string,
  locale: string,
): Trend => {
  const from = parseDay(start);
  const to = parseDay(end);
  if (from == null || to == null || from > to) {
    return { unit: 'day', buckets: [] };
  }
  const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
  const unit = days > DAILY_LIMIT ? 'month' : 'day';
  const keyOf = (date: Date) =>
    unit === 'day' ? toDateValue(date) : toDateValue(date).slice(0, 7);
  const labelOf = (date: Date) =>
    unit === 'day'
      ? date.toLocaleDateString(locale, { month: '2-digit', day: '2-digit' })
      : date.toLocaleDateString(locale, { year: 'numeric', month: '2-digit' });

  const fullLabelOf = (date: Date) =>
    unit === 'day'
      ? date.toLocaleDateString(locale, { month: '2-digit', day: '2-digit', weekday: 'short' })
      : labelOf(date);

  type Building = TrendBucket & { seenConversations: Set<string>; seenUsers: Set<string> };
  const buckets = new Map<string, Building>();
  for (const cursor = new Date(from); cursor <= to; cursor.setDate(cursor.getDate() + 1)) {
    const key = keyOf(cursor);
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        label: labelOf(cursor),
        fullLabel: fullLabelOf(cursor),
        count: 0,
        conversations: 0,
        users: 0,
        likes: 0,
        dislikes: 0,
        seenConversations: new Set(),
        seenUsers: new Set(),
      });
    }
  }
  for (const row of rows) {
    const time = Date.parse(row.created_at ?? '');
    if (Number.isNaN(time)) {
      continue;
    }
    const bucket = buckets.get(keyOf(new Date(time)));
    if (bucket == null) {
      continue;
    }
    bucket.count += 1;
    bucket.likes += Number(row.like_counts || 0);
    bucket.dislikes += Number(row.dislike_counts || 0);
    bucket.seenConversations.add(row.conversation_id ?? row.message_id);
    bucket.seenUsers.add(row.user_id ?? row.username ?? '');
  }
  return {
    unit,
    buckets: [...buckets.values()].map(({ seenConversations, seenUsers, ...bucket }) => ({
      ...bucket,
      conversations: seenConversations.size,
      users: seenUsers.size,
    })),
  };
};

export interface RankItem {
  key: string;
  label: string;
  /** Messages, or dislikes in the dislike ranking. */
  count: number;
  conversations: number;
  kind?: AgentKind;
}

export interface AuditStats {
  agents: RankItem[];
  knowledgeBases: RankItem[];
  users: RankItem[];
  models: RankItem[];
  /** Agents by the dislikes their answers drew, those with none left out. */
  dislikedAgents: RankItem[];
  likes: number;
  dislikes: number;
  commented: number;
}

type Tally = Map<string, RankItem & { seen: Set<string> }>;

const count = (
  tally: Tally,
  key: string,
  label: string,
  conversation: string,
  amount = 1,
  kind?: AgentKind,
) => {
  const item = tally.get(key) ?? { key, label, count: 0, conversations: 0, kind, seen: new Set() };
  item.count += amount;
  item.seen.add(conversation);
  tally.set(key, item);
};

/** Busiest first; a tie keeps the names in order so the list does not shuffle between runs. */
const ranked = (tally: Tally): RankItem[] =>
  [...tally.values()]
    .map(({ seen, ...item }) => ({ ...item, conversations: seen.size }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/**
 * Everything the statistics tab ranks, in one pass over the rows the other tabs
 * list. A message can name several knowledge bases (pwc_tars joins them with
 * `, `), and each is counted.
 */
export const auditStats = (rows: AuditRow[], localize: Localize): AuditStats => {
  const agents: Tally = new Map();
  const knowledgeBases: Tally = new Map();
  const users: Tally = new Map();
  const models: Tally = new Map();
  const disliked: Tally = new Map();
  let likes = 0;
  let dislikes = 0;
  let commented = 0;

  for (const row of rows) {
    const conversation = row.conversation_id ?? row.message_id;
    const agentKey = row.agent_id ?? '';
    const label = agentLabel(row, localize);
    const kind = agentKind(row);
    count(agents, agentKey, label, conversation, 1, kind);
    count(
      users,
      row.user_id ?? row.username ?? '',
      row.username ?? localize('com_ui_tars_audit_trace_user_deleted'),
      conversation,
    );
    if (row.model_name) {
      count(models, row.model_name, row.model_name, conversation);
    }
    for (const name of knowledgeBaseNames(row)) {
      count(knowledgeBases, name, name, conversation);
    }
    const rowDislikes = Number(row.dislike_counts || 0);
    likes += Number(row.like_counts || 0);
    dislikes += rowDislikes;
    if (rowDislikes > 0) {
      count(disliked, agentKey, label, conversation, rowDislikes, kind);
    }
    if (commentLines(row.comments).length > 0) {
      commented += 1;
    }
  }

  /** Two agents may share a name; each keeps its id beside it so the rows stay apart. */
  const distinct = (items: RankItem[]): RankItem[] =>
    distinctLabels(items.map((item) => ({ ...item, id: item.key }))).map(
      ({ id: _id, ...item }) => item,
    );

  return {
    agents: distinct(ranked(agents)),
    knowledgeBases: ranked(knowledgeBases),
    users: ranked(users),
    models: ranked(models),
    dislikedAgents: distinct(ranked(disliked)),
    likes,
    dislikes,
    commented,
  };
};
