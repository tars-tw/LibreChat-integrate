import type {
  TTarsJsonField,
  TTarsSmtpConfig,
  TTarsSmtpSecurity,
  TTarsEmailChannel,
  TTarsTeamsChannel,
  TTarsNotificationOverview,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

export type EmailState = 'not_configured' | 'disabled' | 'failed' | 'verified' | 'untested';

/**
 * Where the SMTP account stands, worst news first: a failed last test outranks an
 * older verification, since mail would fail now whatever passed before.
 */
export function emailState(email: TTarsNotificationOverview['email']): EmailState {
  if (!email.configured) {
    return 'not_configured';
  }
  if (!email.is_enabled) {
    return 'disabled';
  }
  if (email.last_test_status === 'failed') {
    return 'failed';
  }
  return email.verified ? 'verified' : 'untested';
}

export type ChannelState = 'disabled' | 'failed' | 'pending' | 'verified' | 'unverified';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

export const CHANNEL_STATES: Record<ChannelState, { labelKey: TranslationKeys; tone: ChipTone }> = {
  disabled: { labelKey: 'com_ui_tars_notif_state_disabled', tone: 'neutral' },
  failed: { labelKey: 'com_ui_tars_notif_state_failed', tone: 'error' },
  pending: { labelKey: 'com_ui_tars_notif_state_pending', tone: 'warning' },
  verified: { labelKey: 'com_ui_tars_notif_state_verified', tone: 'success' },
  unverified: { labelKey: 'com_ui_tars_notif_state_unverified', tone: 'warning' },
};

/**
 * A channel is verified once something sent through it was seen arriving: a test mail
 * delivered, or the code on a Teams card typed back. A connection test alone is not enough.
 */
export function channelState(channel: TTarsEmailChannel | TTarsTeamsChannel): ChannelState {
  if (!channel.is_enabled) {
    return 'disabled';
  }
  if (channel.last_test_status === 'failed') {
    return 'failed';
  }
  if (channel.verify_pending) {
    return 'pending';
  }
  return channel.verified_at != null ? 'verified' : 'unverified';
}

/** The same states from the summary a schedule's settings carry (no test history there). */
export const channelSummaryState = (channel: {
  is_enabled: boolean;
  verified: boolean;
}): ChannelState => {
  if (!channel.is_enabled) {
    return 'disabled';
  }
  return channel.verified ? 'verified' : 'unverified';
};

/** Reads the `{error}` our relay answers with, so the admin sees pwc_tars's own reason. */
export const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

/** The input a pwc_tars validation error names (`{field}`), e.g. `facts.2.value`. */
export const errorField = (error: unknown): string | undefined =>
  (error as { response?: { data?: { field?: string } } })?.response?.data?.field;

export const SMTP_SECURITY: {
  value: TTarsSmtpSecurity;
  labelKey: TranslationKeys;
  port: number;
}[] = [
  { value: 'starttls', labelKey: 'com_ui_tars_notif_smtp_starttls', port: 587 },
  { value: 'ssl', labelKey: 'com_ui_tars_notif_smtp_ssl', port: 465 },
  { value: 'none', labelKey: 'com_ui_tars_notif_smtp_none', port: 25 },
];

export const securityLabelKey = (security: TTarsSmtpSecurity): TranslationKeys =>
  SMTP_SECURITY.find((option) => option.value === security)?.labelKey ??
  'com_ui_tars_notif_smtp_starttls';

export type SmtpPreset = {
  id: 'm365' | 'gmail';
  labelKey: TranslationKeys;
  hintKey: TranslationKeys;
  host: string;
  port: number;
  security: TTarsSmtpSecurity;
};

/** The two mail services most sites use; each carries the one setting people miss. */
export const SMTP_PRESETS: SmtpPreset[] = [
  {
    id: 'm365',
    labelKey: 'com_ui_tars_notif_preset_m365',
    hintKey: 'com_ui_tars_notif_preset_m365_hint',
    host: 'smtp.office365.com',
    port: 587,
    security: 'starttls',
  },
  {
    id: 'gmail',
    labelKey: 'com_ui_tars_notif_preset_gmail',
    hintKey: 'com_ui_tars_notif_preset_gmail_hint',
    host: 'smtp.gmail.com',
    port: 587,
    security: 'starttls',
  },
];

export const presetFor = (host: string): SmtpPreset | undefined =>
  SMTP_PRESETS.find((preset) => preset.host === host.trim().toLowerCase());

export const DEFAULT_SMTP_CONFIG: TTarsSmtpConfig = {
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  from_address: '',
  from_name: 'TARS 通知',
  reply_to: '',
  verify_tls: true,
  timeout_seconds: 30,
  max_recipients: 50,
  helo_name: '',
};

export const TEAMS_KIND_KEYS: Record<string, TranslationKeys> = {
  power_platform: 'com_ui_tars_notif_teams_kind_power_platform',
  logic_apps: 'com_ui_tars_notif_teams_kind_logic_apps',
};

/** Labels for what a test step reports, so the admin can check it against their own setup. */
const INFO_LABELS: Record<string, TranslationKeys> = {
  host: 'com_ui_tars_notif_info_host',
  port: 'com_ui_tars_notif_info_port',
  extensions: 'com_ui_tars_notif_info_extensions',
  auth_methods: 'com_ui_tars_notif_info_auth_methods',
  max_size: 'com_ui_tars_notif_info_max_size',
  version: 'com_ui_tars_notif_info_version',
  cipher: 'com_ui_tars_notif_info_cipher',
  'certificate.subject': 'com_ui_tars_notif_info_cert_subject',
  'certificate.issuer': 'com_ui_tars_notif_info_cert_issuer',
  'certificate.not_after': 'com_ui_tars_notif_info_cert_expires',
  'certificate.dns_names': 'com_ui_tars_notif_info_cert_names',
  verified: 'com_ui_tars_notif_info_verify_tls',
  username: 'com_ui_tars_notif_info_username',
  to: 'com_ui_tars_notif_info_to',
  message_id: 'com_ui_tars_notif_info_message_id',
  kind: 'com_ui_tars_notif_info_kind',
  region: 'com_ui_tars_notif_info_region',
  environment: 'com_ui_tars_notif_info_environment',
  workflow_id: 'com_ui_tars_notif_info_workflow_id',
  has_signature: 'com_ui_tars_notif_info_signature',
  status_code: 'com_ui_tars_notif_info_status_code',
  body: 'com_ui_tars_notif_info_body',
  'headers.x-ms-workflow-run-id': 'com_ui_tars_notif_info_run_id',
};

/** Shown elsewhere on the step already, or noise to an admin. */
const HIDDEN_INFO = new Set(['elapsed_ms', 'headers.x-ms-request-id', 'headers.x-ms-tracking-id']);

export type InfoRow = { key: string; labelKey?: TranslationKeys; value: TTarsJsonField };

/** Flattens a step's info one level (certificate, headers) into labelled rows, empty values dropped. */
export function infoRows(info: Record<string, TTarsJsonField> | undefined): InfoRow[] {
  const rows: InfoRow[] = [];
  const push = (key: string, value: TTarsJsonField) => {
    if (value == null || value === '' || HIDDEN_INFO.has(key)) {
      return;
    }
    if (Array.isArray(value) && value.length === 0) {
      return;
    }
    rows.push({ key, labelKey: INFO_LABELS[key], value });
  };
  for (const [key, value] of Object.entries(info ?? {})) {
    if (value != null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [inner, innerValue] of Object.entries(value)) {
        push(`${key}.${inner}`, innerValue);
      }
      continue;
    }
    push(key, value);
  }
  return rows;
}
