import type { TTarsAuditMessage } from 'librechat-data-provider';
import type { CsvContinuation } from '../Users/helpers';
import type { TranslationKeys } from '~/hooks';
import { toDateValue } from '../Users/helpers';

/** A column the operator can show or hide. `locked` columns are always on. */
export interface AuditColumn {
  field: string;
  labelKey: TranslationKeys;
  locked?: boolean;
  /** On until the operator turns it off; locked columns are always on. */
  defaultOn?: boolean;
  /** Rendered specially by the table rather than as plain text. */
  kind?: 'response' | 'boolean' | 'comments' | 'number' | 'agent' | 'knowledge';
  className?: string;
}

/**
 * The message columns the report CSV lists after each conversation's own; the
 * side panel shows the same facts on each message. The per-message agent is
 * kept for a conversation that switched agents.
 */
export const MESSAGE_COLUMNS: AuditColumn[] = [
  { field: 'user_query', labelKey: 'com_ui_tars_audit_col_query', locked: true },
  { field: 'response', labelKey: 'com_ui_tars_audit_col_response', locked: true, kind: 'response' },
  { field: 'knowledge_base_name', labelKey: 'com_ui_tars_audit_col_kb', kind: 'knowledge' },
  { field: 'model_name', labelKey: 'com_ui_tars_audit_col_model' },
  { field: 'created_at', labelKey: 'com_ui_tars_audit_col_created_at', locked: true },
  { field: 'upload_files', labelKey: 'com_ui_tars_audit_col_upload' },
  { field: 'memory_document', labelKey: 'com_ui_tars_audit_col_memory_doc' },
  { field: 'memory_website', labelKey: 'com_ui_tars_audit_col_memory_site' },
  { field: 'is_web_search', labelKey: 'com_ui_tars_audit_col_web_search', kind: 'boolean' },
  { field: 'is_sql_agent', labelKey: 'com_ui_tars_audit_col_sql_agent', kind: 'boolean' },
  { field: 'ip_address', labelKey: 'com_ui_tars_audit_col_ip' },
  { field: 'agent_name', labelKey: 'com_ui_tars_audit_col_agent', kind: 'agent' },
];

/**
 * What a conversation row shows. Fixed: these identify the conversation, so the
 * column picker never offers them. Also the leading columns of the report CSV.
 */
export const CONVERSATION_COLUMNS: AuditColumn[] = [
  { field: 'username', labelKey: 'com_ui_tars_audit_col_user', locked: true },
  { field: 'agent_name', labelKey: 'com_ui_tars_audit_col_agent', locked: true, kind: 'agent' },
  { field: 'conversation_name', labelKey: 'com_ui_tars_audit_col_conversation', locked: true },
  {
    field: 'message_count',
    labelKey: 'com_ui_tars_audit_col_message_count',
    locked: true,
    kind: 'number',
  },
  { field: 'is_deleted', labelKey: 'com_ui_tars_audit_col_deleted', locked: true },
];

/** The columns of the feedback CSV; the tab itself lays each rated message out on its own. */
export const FEEDBACK_COLUMNS: AuditColumn[] = [
  { field: 'username', labelKey: 'com_ui_tars_audit_col_user', locked: true },
  { field: 'agent_name', labelKey: 'com_ui_tars_audit_col_agent', locked: true, kind: 'agent' },
  { field: 'conversation_name', labelKey: 'com_ui_tars_audit_col_conversation', locked: true },
  { field: 'user_query', labelKey: 'com_ui_tars_audit_col_query', locked: true },
  { field: 'response', labelKey: 'com_ui_tars_audit_col_response', locked: true, kind: 'response' },
  { field: 'comments', labelKey: 'com_ui_tars_audit_col_comments', locked: true, kind: 'comments' },
  { field: 'like_counts', labelKey: 'com_ui_tars_audit_col_like', locked: true, kind: 'number' },
  {
    field: 'dislike_counts',
    labelKey: 'com_ui_tars_audit_col_dislike',
    locked: true,
    kind: 'number',
  },
  { field: 'created_at', labelKey: 'com_ui_tars_audit_col_message_created_at' },
];

export const PAGE_SIZES = [10, 20, 50, 100];
/** `Dropdown` renders string options, so the sizes are pre-stringified once. */
export const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(String);

export type AuditRow = TTarsAuditMessage;

/** One conversation of the report: its matching messages, newest first. */
export interface AuditConversation {
  id: string;
  user_id: string | null;
  username: string | null;
  conversation_name: string | null;
  is_deleted: boolean;
  /** The newest matching message: when the conversation was last active, and what was asked. */
  latest_at: string | null;
  latest_query: string | null;
  likes: number;
  dislikes: number;
  /** Written comments across the matching messages. */
  comments: number;
  messages: AuditRow[];
}

/** The conversation a row belongs to; one without a conversation id stands alone. */
export const conversationKey = (row: Pick<AuditRow, 'conversation_id' | 'message_id'>): string =>
  row.conversation_id ?? `message:${row.message_id}`;

/** Whether a message's newest-first neighbour is older, by pwc_tars's sortable UTC stamp. */
const isNewer = (value: string | null, than: string | null): boolean =>
  value != null && (than == null || value > than);

/**
 * The rows grouped by conversation, in the order the rows arrive (pwc_tars sends
 * them newest first, so the most recently active conversation leads). A row
 * without a conversation id stands alone rather than merging with others. The
 * feedback totals and the newest message are gathered in the same pass.
 */
export const groupConversations = (rows: AuditRow[]): AuditConversation[] => {
  const groups = new Map<string, AuditConversation>();
  for (const row of rows) {
    const id = conversationKey(row);
    const likes = Number(row.like_counts || 0);
    const dislikes = Number(row.dislike_counts || 0);
    const comments = commentLines(row.comments).length;
    const group = groups.get(id);
    if (group == null) {
      groups.set(id, {
        id,
        user_id: row.user_id,
        username: row.username,
        conversation_name: row.conversation_name,
        is_deleted: row.conversation_is_deleted,
        latest_at: row.created_at,
        latest_query: row.user_query,
        likes,
        dislikes,
        comments,
        messages: [row],
      });
      continue;
    }
    group.messages.push(row);
    group.is_deleted ||= row.conversation_is_deleted;
    group.likes += likes;
    group.dislikes += dislikes;
    group.comments += comments;
    if (isNewer(row.created_at, group.latest_at)) {
      group.latest_at = row.created_at;
      group.latest_query = row.user_query;
    }
  }
  return [...groups.values()];
};

type Localize = (key: TranslationKeys, values?: Record<string, string>) => string;

/** How a message's agent is drawn: a saved agent, 通用腦 (no agent), or one since deleted. */
export type AgentKind = 'agent' | 'general' | 'deleted';

export const agentKind = (row: Pick<AuditRow, 'agent_id' | 'agent_name'>): AgentKind => {
  if (row.agent_id == null) {
    return 'general';
  }
  return row.agent_name != null && row.agent_name !== '' ? 'agent' : 'deleted';
};

export interface ConversationAgent {
  key: string;
  label: string;
  kind: AgentKind;
}

/**
 * How a row's agent reads: its name, or why it has none. An agent that no
 * longer exists keeps its id, so two of them stay apart in the report.
 */
export const agentLabel = (
  row: Pick<AuditRow, 'agent_id' | 'agent_name'>,
  localize: Localize,
): string => {
  if (row.agent_name != null && row.agent_name !== '') {
    return row.agent_name;
  }
  if (row.agent_id == null) {
    return localize('com_ui_tars_audit_no_agent');
  }
  return localize('com_ui_tars_audit_agent_deleted', { 0: row.agent_id });
};

/**
 * Every distinct agent a conversation's messages ran; nearly always one. Told
 * apart by id, so two agents that share a name are both listed.
 */
export const conversationAgents = (
  conversation: AuditConversation,
  localize: Localize,
): ConversationAgent[] => {
  const agents = new Map<string, ConversationAgent>();
  for (const row of conversation.messages) {
    const key = row.agent_id ?? '';
    if (!agents.has(key)) {
      agents.set(key, { key, label: agentLabel(row, localize), kind: agentKind(row) });
    }
  }
  return [...agents.values()];
};

/** {@link conversationAgents} as one line of text, for the CSV. */
export const conversationAgentLabel = (
  conversation: AuditConversation,
  localize: Localize,
): string =>
  conversationAgents(conversation, localize)
    .map((agent) => agent.label)
    .join(localize('com_ui_tars_audit_trace_list_separator'));

/** Past this many seconds, minutes, hours and days, a time reads in the next unit up. */
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 30],
];

/**
 * How long ago a time was ("2 小時前", "昨天"), or `''` once it is a month or more
 * old, where the date alone says more. Under a minute reads as "now".
 *
 * `future` lets a time ahead read as "7 天後", for what is scheduled rather than
 * recorded.
 */
export const relativeTime = (
  value: string | null | undefined,
  locale: string,
  now: number = Date.now(),
  future = false,
): string => {
  const time = Date.parse(value ?? '');
  /** A record from the future is a clock or time-zone slip; "in 7 hours" would only mislead. */
  if (Number.isNaN(time) || (!future && time - now > 60_000)) {
    return '';
  }
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  let amount = (time - now) / 1000;
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(amount) < size) {
      return unit === 'second'
        ? format.format(0, 'second')
        : format.format(Math.round(amount), unit);
    }
    amount /= size;
  }
  return '';
};

/** A compact date and time; the year is left out while it is the current one. */
export const shortDateTime = (
  value: string | null | undefined,
  locale: string,
  now: Date = new Date(),
): string => {
  const date = new Date(value ?? '');
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString(locale, {
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
};

/** The time of day alone, for a message under its day's heading. */
export const clockTime = (value: string | null | undefined, locale: string): string => {
  const date = new Date(value ?? '');
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
};

/** A day heading in a conversation, with its weekday. */
export const dayLabel = (value: string | null | undefined, locale: string): string => {
  const date = new Date(value ?? '');
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
};

/** The knowledge bases a message's 知識庫檢索 reached, by name; the server joins several with `, `. */
export const knowledgeBaseNames = (row: Pick<AuditRow, 'knowledge_base_name'>): string[] =>
  (row.knowledge_base_name ?? '')
    .split(', ')
    .map((name) => name.trim())
    .filter((name) => name !== '');

/**
 * What a message's knowledge bases read as: their names, or — for an agent since deleted,
 * whose tools and picks are gone with it, so what it searched cannot be known — that the
 * agent was deleted.
 */
export const knowledgeBaseLabels = (
  row: Pick<AuditRow, 'agent_id' | 'agent_name' | 'knowledge_base_name'>,
  localize: Localize,
): string[] =>
  agentKind(row) === 'deleted'
    ? [localize('com_ui_tars_audit_kb_agent_deleted')]
    : knowledgeBaseNames(row);

/** What a continuation row of an audit CSV repeats, so it still reads as its message. */
const CSV_KEY_FIELDS = new Set(['username', 'agent_name', 'conversation_name', 'created_at']);

/**
 * How an audit CSV lays out a message too long for one Excel cell: the rest goes on the
 * rows below, each part labelled, repeating only who, which agent, which conversation and
 * when, so counts and totals summed in Excel still count the message once.
 */
export const csvContinuation = (columns: AuditColumn[], localize: Localize): CsvContinuation => ({
  label: (part, total) =>
    localize('com_ui_tars_audit_csv_continued', { 0: String(part), 1: String(total) }),
  keep: new Set(
    columns.flatMap((column, index) => (CSV_KEY_FIELDS.has(column.field) ? [index] : [])),
  ),
});

/** A conversation's messages in reading order, oldest first. */
export const chronological = (messages: AuditRow[]): AuditRow[] =>
  [...messages].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));

/**
 * Labels that stay unique: a name two items share gets each item's id appended,
 * so a picker entry or a statistics row always points at one agent.
 */
export const distinctLabels = <T extends { id: string; label: string }>(items: T[]): T[] => {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.label, (counts.get(item.label) ?? 0) + 1);
  }
  return items.map((item) =>
    (counts.get(item.label) ?? 0) > 1 ? { ...item, label: `${item.label} (${item.id})` } : item,
  );
};

/**
 * Rows that received a rating or a written comment, one per message.
 *
 * pwc_tars can emit a message more than once when several feedback records fall
 * in the period, so the newest row wins — matching the original report, which
 * showed the latest state rather than a running history.
 */
export const latestFeedbackRows = (rows: AuditRow[]): AuditRow[] => {
  const byMessage = new Map<string, AuditRow>();
  for (const row of rows) {
    const hasFeedback =
      (row.comments != null && row.comments.trim() !== '') ||
      row.like_counts > 0 ||
      row.dislike_counts > 0;
    if (!hasFeedback) {
      continue;
    }
    const existing = byMessage.get(row.message_id);
    if (existing == null || (row.created_at ?? '') > (existing.created_at ?? '')) {
      byMessage.set(row.message_id, row);
    }
  }
  return [...byMessage.values()];
};

/** The kinds of feedback the feedback tab narrows to; `all` lists every rated message. */
export const FEEDBACK_KINDS = ['all', 'like', 'dislike', 'comment'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Whether a rated message carries the given kind of feedback; one can carry several. */
export const hasFeedbackKind = (row: AuditRow, kind: FeedbackKind): boolean => {
  switch (kind) {
    case 'like':
      return Number(row.like_counts || 0) > 0;
    case 'dislike':
      return Number(row.dislike_counts || 0) > 0;
    case 'comment':
      return commentLines(row.comments).length > 0;
    default:
      return true;
  }
};

export const feedbackTotals = (rows: AuditRow[]): { likes: number; dislikes: number } =>
  rows.reduce(
    (totals, row) => ({
      likes: totals.likes + Number(row.like_counts || 0),
      dislikes: totals.dislikes + Number(row.dislike_counts || 0),
    }),
    { likes: 0, dislikes: 0 },
  );

/** The quick date ranges the filter offers; each ends today. */
export const DATE_PRESETS = ['today', 'week', 'month30', 'thisMonth'] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

/** A preset's range, counted back from `today` as the original report counted its week. */
export const presetRange = (
  preset: DatePreset,
  today: Date = new Date(),
): { start: string; end: string } => {
  const start = new Date(today);
  if (preset === 'week') {
    start.setDate(today.getDate() - 7);
  } else if (preset === 'month30') {
    start.setDate(today.getDate() - 30);
  } else if (preset === 'thisMonth') {
    start.setDate(1);
  }
  return { start: toDateValue(start), end: toDateValue(today) };
};

/** The preset a range is, or `''` for a range picked by hand. */
export const matchPreset = (
  range: { start: string; end: string },
  today: Date = new Date(),
): DatePreset | '' =>
  DATE_PRESETS.find((preset) => {
    const candidate = presetRange(preset, today);
    return candidate.start === range.start && candidate.end === range.end;
  }) ?? '';

/** The original report opened on the last seven days; keep that muscle memory. */
export const defaultDateRange = (): { start: string; end: string } => presetRange('week');

/**
 * The page buttons a pager shows: every page when there are few, otherwise the
 * first, the last and the current one's neighbours, with `null` for each gap.
 * Always seven slots once there are more than seven pages, so the bar never jumps.
 */
export const pageWindow = (page: number, total: number): (number | null)[] => {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  if (page <= 4) {
    return [1, 2, 3, 4, 5, null, total];
  }
  if (page >= total - 3) {
    return [1, null, total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, null, page - 1, page, page + 1, null, total];
};

/** Comments arrive as `- one\n- two`; the leading marker is presentation. */
export const commentLines = (raw: string | null | undefined): string[] =>
  (raw ?? '')
    .split('\n')
    .map((line) => line.replace(/^-\s*/, '').trim())
    .filter((line) => line !== '');

/** How a cell turns values into text; supplied by the table, which knows the locale. */
export interface CellFormat {
  date: (value: string | null | undefined) => string;
  agent: (row: AuditRow) => string;
  knowledgeBases: (row: AuditRow) => string;
  /** What a hard-deleted account reads as; its messages stay in the report. */
  deletedUser: string;
}

/**
 * The plain-text value of one cell. Shared by the table and the CSV export so
 * the file always says what the screen said, with no second formatting path.
 */
export const cellText = (row: AuditRow, column: AuditColumn, format: CellFormat): string => {
  switch (column.kind) {
    case 'response':
      return row.model_response ?? '';
    case 'boolean':
      return row[column.field as 'is_web_search' | 'is_sql_agent'] === true ? 'V' : '';
    case 'comments':
      return commentLines(row.comments).join('\n');
    case 'number':
      return String(row[column.field as 'like_counts' | 'dislike_counts'] ?? 0);
    case 'agent':
      return format.agent(row);
    case 'knowledge':
      return format.knowledgeBases(row);
    default:
      break;
  }
  if (column.field === 'created_at') {
    return format.date(row.created_at);
  }
  if (column.field === 'username') {
    return row.username ?? format.deletedUser;
  }
  const value = row[column.field as keyof AuditRow];
  return value == null ? '' : String(value);
};

/** The text of one conversation-row cell, for the screen and the CSV alike. */
export const conversationCellText = (
  conversation: AuditConversation,
  column: AuditColumn,
  localize: Localize,
): string => {
  switch (column.field) {
    case 'username':
      return conversation.username ?? localize('com_ui_tars_audit_trace_user_deleted');
    case 'agent_name':
      return conversationAgentLabel(conversation, localize);
    case 'conversation_name':
      return conversation.conversation_name || localize('com_ui_tars_audit_untitled_conversation');
    case 'message_count':
      return String(conversation.messages.length);
    case 'is_deleted':
      return conversation.is_deleted ? 'V' : '';
    default:
      return '';
  }
};
