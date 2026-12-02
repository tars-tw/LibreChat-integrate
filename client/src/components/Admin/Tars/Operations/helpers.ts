import {
  Download,
  Eye,
  FileUp,
  Info,
  LogIn,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  TTarsJsonField,
  TTarsActionLogModule,
  TTarsActionLogSummary,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { DatePreset } from '../Audit/helpers';
import type { TranslationKeys } from '~/hooks';
import { DATE_PRESETS, presetRange } from '../Audit/helpers';

/**
 * How one action verb is presented.
 *
 * Each action has its own tone to provide clear visual distinction while
 * following the TARS color theme.
 */
export type ActionTone =
  | 'create'
  | 'update'
  | 'danger'
  | 'read'
  | 'export'
  | 'download'
  | 'login'
  | 'logout'
  | 'neutral';

export interface ActionConfig {
  labelKey: TranslationKeys;
  icon: LucideIcon;
  tone: ActionTone;
  /** The matching key in the pwc_tars summary object. */
  summaryKey: keyof TTarsActionLogSummary;
}

const ACTIONS: Record<string, ActionConfig> = {
  CREATE: {
    labelKey: 'com_ui_tars_ops_action_create',
    icon: Plus,
    tone: 'create',
    summaryKey: 'create',
  },
  UPDATE: {
    labelKey: 'com_ui_tars_ops_action_update',
    icon: Pencil,
    tone: 'update',
    summaryKey: 'update',
  },
  DELETE: {
    labelKey: 'com_ui_tars_ops_action_delete',
    icon: Trash2,
    tone: 'danger',
    summaryKey: 'delete',
  },
  READ: {
    labelKey: 'com_ui_tars_ops_action_read',
    icon: Eye,
    tone: 'read',
    summaryKey: 'read',
  },
  EXPORT: {
    labelKey: 'com_ui_tars_ops_action_export',
    icon: FileUp,
    tone: 'export',
    summaryKey: 'export',
  },
  DOWNLOAD: {
    labelKey: 'com_ui_tars_ops_action_download',
    icon: Download,
    tone: 'download',
    summaryKey: 'download',
  },
  LOGIN: {
    labelKey: 'com_ui_tars_ops_action_login',
    icon: LogIn,
    tone: 'login',
    summaryKey: 'login',
  },
  LOGOUT: {
    labelKey: 'com_ui_tars_ops_action_logout',
    icon: LogOut,
    tone: 'logout',
    summaryKey: 'logout',
  },
  OTHER: {
    labelKey: 'com_ui_tars_ops_action_misc',
    icon: MoreHorizontal,
    tone: 'neutral',
    summaryKey: 'other',
  },
};

/** The verbs in the order the summary row and the action picker show them. */
export const ACTION_ORDER = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'READ',
  'EXPORT',
  'DOWNLOAD',
  'LOGIN',
  'LOGOUT',
  'OTHER',
];

/** A verb pwc_tars adds later still renders, as a neutral badge with its raw name. */
export const actionConfig = (action: string | null | undefined): ActionConfig | null =>
  action == null ? null : (ACTIONS[action.toUpperCase()] ?? null);

export const FALLBACK_ACTION: Pick<ActionConfig, 'icon' | 'tone'> = {
  icon: Info,
  tone: 'neutral',
};

/**
 * Each verb's tint and icon color, on the theme's categorical and status roles
 * so they follow light and dark: create and delete take the good and bad
 * statuses, the rest a series slot of their own. Text stays on the primary ink.
 */
const ACTION_TINTS: Record<ActionTone, { tint: string; icon: string }> = {
  create: { tint: 'bg-status-success-subtle', icon: 'text-status-success' },
  update: { tint: 'bg-series-2/15', icon: 'text-series-2' },
  danger: { tint: 'bg-status-error-subtle', icon: 'text-status-error' },
  read: { tint: 'bg-series-8/15', icon: 'text-series-8' },
  export: { tint: 'bg-series-3/15', icon: 'text-series-3' },
  download: { tint: 'bg-series-4/15', icon: 'text-series-4' },
  login: { tint: 'bg-series-5/15', icon: 'text-series-5' },
  logout: { tint: 'bg-series-7/15', icon: 'text-series-7' },
  neutral: { tint: 'bg-surface-tertiary', icon: 'text-text-secondary' },
};

export const actionTint = (tone: ActionTone): { tint: string; icon: string } => ACTION_TINTS[tone];

/** How a recorded outcome reads: a success or failure chip, else the raw value. */
export const statusLook = (
  status: string | null | undefined,
): { tone: 'success' | 'error' | 'neutral'; labelKey: TranslationKeys | null } => {
  if (status === 'SUCCESS') {
    return { tone: 'success', labelKey: 'com_ui_tars_ops_status_success' };
  }
  if (status === 'FAILED') {
    return { tone: 'error', labelKey: 'com_ui_tars_ops_status_failed' };
  }
  return { tone: 'neutral', labelKey: null };
};

/**
 * Module names come from `sys_menu`. pwc_tars sends a `lang_key` that its own
 * i18n resolves; LibreChat has no such key, so the title it also sends is what
 * actually gets shown.
 */
export const moduleLabel = (
  value: string | null | undefined,
  modules: TTarsActionLogModule[],
): string => {
  if (value == null || value === '') {
    return '—';
  }
  return modules.find((module) => module.value === value)?.title ?? value;
};

/** `<input type="datetime-local">` reads `YYYY-MM-DDTHH:mm` in local time. */
export const toLocalInput = (date: Date): string => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

/**
 * A quick range as whole days: from the first day's 00:00 to today's 23:59,
 * the same days the other audit pages' presets cover.
 */
export const presetWindow = (
  preset: DatePreset,
  today: Date = new Date(),
): { start: string; end: string } => {
  const { start, end } = presetRange(preset, today);
  return { start: `${start}T00:00`, end: `${end}T23:59` };
};

/** The preset a window is, or `''` for one set by hand. */
export const matchWindowPreset = (
  window: { start: string; end: string },
  today: Date = new Date(),
): DatePreset | '' =>
  DATE_PRESETS.find((preset) => {
    const candidate = presetWindow(preset, today);
    return candidate.start === window.start && candidate.end === window.end;
  }) ?? '';

/** The page opens on the last 30 days, as the token report does. */
export const defaultWindow = (): { start: string; end: string } => presetWindow('month30');

/**
 * Renders one of pwc_tars' JSON columns as readable text.
 *
 * SQLAlchemy returns `db.JSON` already parsed, so the usual case is an object.
 * A string still turns up for rows written before the column became JSON, and
 * that string is not guaranteed to be valid JSON — so it falls back to itself.
 */
export const prettyJson = (value: TTarsJsonField | undefined): string => {
  if (value == null || value === '') {
    return '—';
  }
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
};

/** Whether a JSON column holds anything worth showing a panel for. */
export const hasJsonValue = (value: TTarsJsonField | undefined): boolean =>
  value != null && value !== '';

/** One request's worth of rows; the route refuses anything larger. */
export const EXPORT_LIMIT = 1000;
