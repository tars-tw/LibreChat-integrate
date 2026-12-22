import type { TTarsJsonField } from './tars';

/**
 * pwc_tars's notification module (`/api/notification`), relayed by LibreChat at
 * `/api/tars/notifications`. Field names follow pwc_tars's JSON so nothing is renamed
 * on the way through; times are UTC ISO strings.
 */

/** Every relayed reply: pwc_tars's `data`, and its `message` when it sent one (已新增, 已刪除). */
export type TTarsNotificationReply<T> = {
  data: T | null;
  message?: string;
};

export type TTarsNotificationChannelType = 'email' | 'teams';
export type TTarsNotificationScopeType = 'all' | 'knowledge_base' | 'schedule';
export type TTarsNotificationNotifyMode = 'on_change' | 'every';
export type TTarsNotificationRecipientType = 'user' | 'group' | 'dynamic' | 'email';
export type TTarsNotificationTestStatus = 'success' | 'failed' | 'pending';
export type TTarsNotificationStepStatus = 'success' | 'failed' | 'skipped' | 'pending';
export type TTarsNotificationDispatchStatus =
  | 'waiting'
  | 'pending'
  | 'sending'
  | 'done'
  | 'skipped';
export type TTarsNotificationLogStatus = 'pending' | 'sent' | 'failed' | 'skipped';

/** How a notification's sending went, as 發送紀錄 groups it (pwc_tars `list_dispatches` `state`). */
export type TTarsNotificationDispatchState = 'active' | 'sent' | 'failed' | 'skipped';

/** One notification's deliveries through one channel, by status. */
export type TTarsNotificationChannelCounts = Record<TTarsNotificationLogStatus, number>;

/** Per event code: how many records the other filters leave, and how many of them failed. */
export type TTarsNotificationEventCounts = Record<string, { total: number; failed: number }>;
export type TTarsSmtpSecurity = 'starttls' | 'ssl' | 'none';

export type TTarsNotificationSettings = {
  enabled: boolean;
  /** Links in a notification start here; empty leaves them out. */
  site_url: string;
  retention_days: number;
  /** Plain text under every notification; empty keeps each template's own line. */
  footer: string;
  /** The line a template ends with when `footer` is empty (read-only). */
  default_footer: string;
};

export type TTarsNotificationOverview = {
  settings: TTarsNotificationSettings;
  email: {
    configured: boolean;
    is_enabled: boolean;
    verified: boolean;
    host: string | null;
    from_address: string | null;
    last_test_status: TTarsNotificationTestStatus | null;
    last_test_at: string | null;
  };
  teams: { total: number; enabled: number; verified: number };
  /** Real (non-test) deliveries over the last `days`. */
  recent: { days: number; sent: number; failed: number; skipped: number };
  /** Events held until background processing finishes. */
  waiting: number;
  rules: { total: number; enabled: number };
};

export type TTarsNotificationOption = {
  value: string;
  label: string;
};

/** pwc_tars's notification colors (`render.TONE_COLORS`). */
export type TTarsNotificationTone = 'success' | 'warning' | 'failed' | 'info';

/** A result an event can end with; `tone` colors it, absent on results from older pwc_tars. */
export type TTarsNotificationOutcome = TTarsNotificationOption & {
  tone?: TTarsNotificationTone;
};

export type TTarsNotificationVariable = {
  key: string;
  label: string;
  sample: string | string[];
};

export type TTarsNotificationEvent = {
  code: string;
  category: string;
  name: string;
  description: string | null;
  outcomes: TTarsNotificationOutcome[];
  variables: TTarsNotificationVariable[];
  dynamic_recipients: TTarsNotificationOption[];
  scope_types: TTarsNotificationScopeType[];
  /**
   * When every rule of the event notifies, whatever the rule says: `every` for an event with a
   * single result, which never changes. Absent from a pwc_tars older than 帳號被鎖定.
   */
  fixed_notify_mode?: TTarsNotificationNotifyMode | null;
  is_enabled: boolean;
  sort_order: number;
  updated_at: string | null;
  updated_by: string | null;
  rule_count: number;
  enabled_rule_count: number;
};

/** One step of an SMTP or Teams test, with what the admin can check against their own setup. */
export type TTarsNotificationTestStep = {
  step: string;
  label: string;
  status: TTarsNotificationStepStatus;
  detail: string;
  info: Record<string, TTarsJsonField>;
  elapsed_ms: number;
  hint: string;
};

export type TTarsNotificationTestDetail = {
  steps: TTarsNotificationTestStep[];
  error: string | null;
  to?: string | null;
  verify_failures?: number;
};

export type TTarsSmtpConfig = {
  host: string;
  port: number;
  security: TTarsSmtpSecurity;
  username: string;
  from_address: string;
  from_name: string;
  reply_to: string;
  verify_tls: boolean;
  timeout_seconds: number;
  max_recipients: number;
  helo_name: string;
};

/** What pwc_tars keeps of a Teams workflow URL; the URL itself (it carries `sig=`) is never returned. */
export type TTarsTeamsWorkflow = {
  host: string;
  kind: string;
  region: string;
  environment: string;
  workflow_id: string;
};

type TTarsNotificationChannelBase = {
  id: string;
  name: string;
  description: string | null;
  has_secret: boolean;
  is_enabled: boolean;
  verified_at: string | null;
  verified_by: string | null;
  verify_pending: boolean;
  last_test_at: string | null;
  last_test_status: TTarsNotificationTestStatus | null;
  last_test_detail: TTarsNotificationTestDetail | null;
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  rule_count: number;
};

export type TTarsEmailChannel = TTarsNotificationChannelBase & {
  channel_type: 'email';
  config: TTarsSmtpConfig;
};

export type TTarsTeamsChannel = TTarsNotificationChannelBase & {
  channel_type: 'teams';
  config: TTarsTeamsWorkflow;
  /** Labels of the rules that send here; a channel in use cannot be deleted. */
  rules: string[];
};

export type TTarsNotificationChannels = {
  email: TTarsEmailChannel | null;
  teams: TTarsTeamsChannel[];
};

export type TTarsEmailChannelInput = {
  name?: string;
  description?: string;
  is_enabled?: boolean;
  /** Blank keeps the stored password. */
  password?: string;
  config?: Partial<TTarsSmtpConfig>;
};

export type TTarsEmailTestInput = TTarsEmailChannelInput & {
  /** Sends one test message when set; otherwise only connects and signs in. */
  to_address?: string;
};

export type TTarsEmailTestResult = {
  ok: boolean;
  error: string | null;
  steps: TTarsNotificationTestStep[];
  tested_at: string;
  /** The form matched the saved settings, so the result was recorded on the channel. */
  saved_channel: boolean;
};

export type TTarsTeamsChannelInput = {
  name?: string;
  description?: string;
  is_enabled?: boolean;
  /** Blank keeps the stored URL. */
  url?: string;
};

export type TTarsTeamsUrlInfo = TTarsTeamsWorkflow & { has_signature: boolean };

export type TTarsTeamsTestResult = {
  ok: boolean;
  error: string | null;
  steps: TTarsNotificationTestStep[];
  tested_at: string;
  /** The code posted to the channel stays valid until then. */
  expires_at?: string;
};

export type TTarsTeamsConfirmResult = {
  ok: boolean;
  error?: string | null;
};

export type TTarsNotificationRecipient =
  | { type: 'user' | 'group' | 'dynamic'; id: string }
  | { type: 'email'; value: string };

/** A recipient as the page shows it; `status` is `inactive` for a disabled user or group. */
export type TTarsNotificationRecipientView = {
  type: TTarsNotificationRecipientType;
  id?: string;
  value?: string;
  /** `null` once the user or group was deleted (`status: 'missing'`). */
  name: string | null;
  email?: string | null;
  status: string;
  /** A user without an email address receives nothing by mail. */
  has_email?: boolean;
  missing?: boolean;
};

export type TTarsNotificationScopeView = {
  type: TTarsNotificationScopeType;
  id: string | null;
  name?: string | null;
  knowledge_base_id?: string | null;
  knowledge_base_name?: string | null;
  dataset_type?: string | null;
  dataset_type_label?: string | null;
  /** The knowledge base or schedule was deleted. */
  missing?: boolean;
};

export type TTarsNotificationRule = {
  id: string;
  event_code: string;
  name: string | null;
  scope_type: TTarsNotificationScopeType;
  scope_id: string | null;
  outcomes: string[];
  notify_mode: TTarsNotificationNotifyMode;
  send_email: boolean;
  teams_channel_ids: string[];
  recipients: TTarsNotificationRecipient[];
  template_id: string | null;
  is_enabled: boolean;
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  label: string;
  event_name: string | null;
  scope: TTarsNotificationScopeView;
  recipients_display: TTarsNotificationRecipientView[];
  teams_channels: {
    id: string;
    name: string | null;
    missing: boolean;
    is_enabled: boolean;
    verified: boolean;
  }[];
};

/** A rule edit sends only what changed; pwc_tars keeps every field left out. */
export type TTarsNotificationRuleInput = {
  event_code?: string;
  name?: string;
  scope_type?: TTarsNotificationScopeType;
  scope_id?: string | null;
  outcomes?: string[];
  notify_mode?: TTarsNotificationNotifyMode;
  send_email?: boolean;
  recipients?: TTarsNotificationRecipient[];
  teams_channel_ids?: string[];
  is_enabled?: boolean;
};

export type TTarsNotificationRuleFilter = {
  event_code?: string;
  scope_type?: TTarsNotificationScopeType;
  scope_id?: string;
};

/**
 * A schedule's own notification settings (pwc_tars `GET /api/notification/schedules/<id>`),
 * open to whoever may manage the schedule's knowledge base. Teams destinations come by
 * name and state only; the workflow URL never leaves pwc_tars.
 */
/** Turning it off sends `is_enabled: false` alone: the rule is disabled and keeps the rest. */
export type TTarsScheduleNotificationInput = {
  is_enabled: boolean;
  outcomes?: string[];
  notify_mode?: TTarsNotificationNotifyMode;
  send_email?: boolean;
  recipients?: TTarsNotificationRecipient[];
  teams_channel_ids?: string[];
};

/** A new rule's starting values, in the shape a save sends; recipients are dynamic ones only. */
export type TTarsNotificationRuleDefaults = Required<
  Omit<TTarsScheduleNotificationInput, 'is_enabled'>
>;

/**
 * One object's own notification rule as pwc_tars answers it (its `scoped_rule.py`), for the
 * people who manage that object: what they may choose from, never the SMTP account or a
 * Teams URL. Each kind of object adds itself beside it, as a schedule does.
 */
/**
 * Someone a dynamic recipient (知識庫管理者 …) stands for right now, worked out the way pwc_tars
 * does when it sends; the address never leaves pwc_tars.
 */
export type TTarsNotificationDynamicMember = {
  id: string;
  /** `null` once the account was deleted (`status: 'missing'`). */
  name: string | null;
  /** `inactive` accounts are skipped when sending. */
  status: 'active' | 'inactive' | 'missing';
  has_email: boolean;
};

export type TTarsScopedNotification = {
  /** The one rule scoped to this object, or `null` before it is first saved. */
  rule: TTarsNotificationRule | null;
  event: Pick<
    TTarsNotificationEvent,
    'code' | 'name' | 'is_enabled' | 'outcomes' | 'dynamic_recipients'
  >;
  /**
   * Who each dynamic recipient stands for, keyed by its value; one pwc_tars cannot work out
   * ahead is left out, and so is the whole map by a pwc_tars older than it.
   */
  dynamic_members?: Record<string, TTarsNotificationDynamicMember[]>;
  /** Absent from a pwc_tars older than the 新增排程 notification step. */
  defaults?: TTarsNotificationRuleDefaults;
  notifications_enabled: boolean;
  email: { configured: boolean; is_enabled: boolean; verified: boolean };
  teams_channels: { id: string; name: string; is_enabled: boolean; verified: boolean }[];
  /** Enabled rules an admin keeps for everything or a parent scope; they notify too. */
  other_rules: { id: string; label: string; scope_type: TTarsNotificationScopeType }[];
  /** Admins only; anyone else's save keeps the outside addresses already on the rule. */
  can_add_external_email: boolean;
};

export type TTarsScheduleNotification = TTarsScopedNotification & {
  schedule: {
    id: string;
    name: string | null;
    knowledge_base_id: string | null;
    knowledge_base_name: string | null;
    dataset_type: string | null;
    dataset_type_label: string | null;
  };
};

/** For a schedule not created yet, read by its knowledge base: nothing is saved so far. */
export type TTarsScheduleNotificationOptions = TTarsScopedNotification & {
  schedule: null;
  rule: null;
};

/** A block an admin hid in their own template: kept, so it can be shown again, but not sent. */
type TTarsNotificationHideable = { hidden?: boolean };

export type TTarsNotificationTemplateContent = {
  subject: string;
  title: string;
  summary: string;
  facts: ({ label: string; value: string } & TTarsNotificationHideable)[];
  message?: { label: string; value: string } & TTarsNotificationHideable;
  /** Each names the list variable it shows (`items`); which and in what order is pwc_tars's. */
  lists?: ({ label: string; items: string } & TTarsNotificationHideable)[];
  /** Older single-list templates. */
  list?: { label: string; items: string };
  /** The link is pwc_tars's; an admin changes only the label. */
  action?: { label: string; url: string } & TTarsNotificationHideable;
  footer?: string;
};

export type TTarsNotificationTemplate = {
  id: string;
  event_code: string;
  name: string;
  locale: string;
  content: TTarsNotificationTemplateContent;
  is_system: boolean;
  is_default: boolean;
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  /** Who last saved it; null for a system template. */
  updated_by_name: string | null;
  event_name: string | null;
};

export type TTarsNotificationTemplateDetail = TTarsNotificationTemplate & {
  variables: TTarsNotificationVariable[];
  outcomes: TTarsNotificationOutcome[];
};

export type TTarsNotificationPreview = {
  subject: string;
  html: string;
  text: string;
  /** The Teams Adaptive Card, as posted. */
  card: TTarsJsonField;
};

export type TTarsNotificationTemplateTestInput = {
  to_address?: string;
  teams_channel_ids?: string[];
};

export type TTarsNotificationTemplateTestResult = {
  ok: boolean;
  results: {
    channel_type: TTarsNotificationChannelType;
    recipient: string;
    ok: boolean;
    error: string | null;
    hint: string;
  }[];
};

export type TTarsNotificationPage<T, S> = {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  /** Counts per status across the whole filtered set, not just this page. */
  summary: S;
};

export type TTarsNotificationDispatch = {
  id: string;
  event_code: string;
  event_name: string | null;
  source_type: string | null;
  source_id: string | null;
  outcome: string | null;
  title: string | null;
  /** The variables the notification was rendered from. */
  payload: Record<string, TTarsJsonField>;
  context: TTarsJsonField;
  status: TTarsNotificationDispatchStatus;
  status_message: string | null;
  wait_until: string | null;
  sent_count: number;
  failed_count: number;
  created_at: string | null;
  updated_at: string | null;
  completed_at: string | null;
  /** List rows only: how its sending went, through the channel filtered on when there is one. */
  state?: TTarsNotificationDispatchState;
  /** List rows only: its deliveries per channel. */
  channels?: Partial<Record<TTarsNotificationChannelType, TTarsNotificationChannelCounts>>;
  /** List rows only: why its first failed delivery failed. */
  first_error?: string | null;
};

export type TTarsNotificationLog = {
  id: string;
  dispatch_id: string | null;
  event_code: string | null;
  rule_ids: string[];
  channel_id: string | null;
  channel_type: TTarsNotificationChannelType;
  recipient: string;
  recipient_name: string | null;
  recipient_user_id: string | null;
  subject: string | null;
  status: TTarsNotificationLogStatus;
  error_message: string | null;
  response_detail: TTarsJsonField;
  attempt_count: number;
  is_test: boolean;
  created_at: string | null;
  created_by: string | null;
  sent_at: string | null;
  updated_at: string | null;
};

export type TTarsNotificationDispatchDetail = TTarsNotificationDispatch & {
  wait_detail: TTarsJsonField;
  logs: TTarsNotificationLog[];
  rules: { id: string; name: string; missing: boolean }[];
  /** Failed deliveries a resend would retry. */
  resendable: number;
};

export type TTarsNotificationDispatchPage = TTarsNotificationPage<
  TTarsNotificationDispatch,
  Record<TTarsNotificationDispatchStatus, number>
> & {
  /** Counts per sending state, before the state filter. */
  states?: Record<TTarsNotificationDispatchState, number>;
  /** Per event, before the event and state filters: the numbers beside 發送紀錄's events. */
  by_event?: TTarsNotificationEventCounts;
};

export type TTarsNotificationLogPage = TTarsNotificationPage<
  TTarsNotificationLog,
  Record<TTarsNotificationLogStatus, number>
> & {
  /** Per event, before the event and status filters. */
  by_event?: TTarsNotificationEventCounts;
};

/** Shared by both record lists; `start` / `end` take a Taipei date (YYYY-MM-DD) or an ISO time. */
export type TTarsNotificationRecordFilter = {
  page?: number;
  page_size?: number;
  event_code?: string;
  start?: string;
  end?: string;
  keyword?: string;
  channel_type?: TTarsNotificationChannelType;
  /** One channel: a Teams destination, or the SMTP channel. */
  channel_id?: string;
};

export type TTarsNotificationDispatchFilter = TTarsNotificationRecordFilter & {
  /** Comma-separated statuses. */
  status?: string;
  /** Comma-separated sending states. */
  state?: string;
  outcome?: string;
};

export type TTarsNotificationLogFilter = TTarsNotificationRecordFilter & {
  status?: string;
  dispatch_id?: string;
  is_test?: boolean;
};
