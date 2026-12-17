import { TARS_MESSAGE_STATUS } from 'librechat-data-provider';
import type { TTarsTraceRow } from 'librechat-data-provider';
import type { ChartRow, Localize, Tone } from './layout';
import type { TranslationKeys } from '~/hooks';
import { pairedToolRows } from './layout';

/** How a run or a tool call ended: its tone, its finish reason and why a retried attempt failed. */

/**
 * The light for how the run ended. Only a failure is red; a run that stopped
 * short without failing (a user stop, or an outcome the trace cannot name) is
 * amber, as LibreChat colors a cancelled run.
 */
export function outcomeTone(code: number | null | undefined, aborted: boolean): Tone {
  if (!aborted) {
    return 'good';
  }
  return code === TARS_MESSAGE_STATUS.failed ? 'bad' : 'warn';
}

/**
 * A LibreChat call the run stopped before it returned. LibreChat closes it as not
 * ok and with no output, while a call that failed always says why.
 */
export const isCancelledCall = (row: TTarsTraceRow, interrupted: boolean): boolean =>
  interrupted && row.ok === false && !row.payload?.output && !row.payload?.summary;

/** How the calls of one tool went, taken together; `unused` when there were none. */
export type ToolUse = 'used' | 'failed' | 'cancelled' | 'unused';

/** Best first: one call that worked makes the tool used, and a failure outranks a stop. */
export const TOOL_USES: readonly ToolUse[] = ['used', 'failed', 'cancelled', 'unused'];

export const betterToolUse = (a: ToolUse, b: ToolUse): ToolUse =>
  TOOL_USES.indexOf(a) <= TOOL_USES.indexOf(b) ? a : b;

/** What to look at first: what went wrong, then what was used, then the rest. */
const READING_ORDER: Record<ToolUse, number> = { failed: 0, cancelled: 1, used: 2, unused: 3 };

/** Tools in reading order; those that went alike keep the order of the tools menu. */
export const inReadingOrder = <T extends { use: ToolUse }>(tools: readonly T[]): T[] =>
  [...tools].sort((a, b) => READING_ORDER[a.use] - READING_ORDER[b.use]);

export const TOOL_USE_LABEL_KEYS: Record<ToolUse, TranslationKeys> = {
  used: 'com_ui_tars_audit_trace_tool_used',
  failed: 'com_ui_tars_audit_trace_status_failed',
  cancelled: 'com_ui_cancelled',
  unused: 'com_ui_tars_audit_trace_tool_unused',
};

/** How one call went, read off its result whichever of its two rows is given. */
export function callToolUse(
  trace: TTarsTraceRow[],
  row: TTarsTraceRow,
  interrupted: boolean,
): ToolUse {
  const settled = pairedToolRows(trace, row.tool_use_id).result ?? row;
  if (settled.ok !== false) {
    return 'used';
  }
  return isCancelledCall(settled, interrupted) ? 'cancelled' : 'failed';
}

/** What stands in for a reply the turn did not leave. */
export function noReplyKey({
  isAborted,
  isLangflowRoute,
}: {
  isAborted: boolean;
  isLangflowRoute: boolean;
}): TranslationKeys {
  if (isLangflowRoute) {
    return 'com_ui_tars_audit_trace_langflow_no_response';
  }
  return isAborted
    ? 'com_ui_tars_audit_trace_aborted_no_response'
    : 'com_ui_tars_audit_trace_no_response';
}

/** The word for how a finished call ended. */
export function callOutcomeLabel(t: Localize, row: Pick<ChartRow, 'ok' | '_cancelled'>): string {
  if (row._cancelled) {
    return t('com_ui_cancelled');
  }
  return row.ok === false
    ? t('com_ui_tars_audit_trace_fail')
    : t('com_ui_tars_audit_trace_success');
}

export function finishReasonLabel(
  t: Localize,
  reason: string | null | undefined,
): { label: string; tone: Tone } | null {
  if (!reason) {
    return null;
  }
  const normalized = reason.toLowerCase().trim();
  if (normalized === 'stop') {
    return { label: t('com_ui_tars_audit_trace_finish_stop'), tone: 'good' };
  }
  if (normalized === 'length' || normalized === 'max_tokens') {
    return { label: t('com_ui_tars_audit_trace_finish_length'), tone: 'warn' };
  }
  if (normalized === 'content_filter') {
    return {
      label: t('com_ui_tars_audit_trace_finish_content_filter'),
      tone: 'bad',
    };
  }
  return { label: reason, tone: 'neutral' };
}

export const RETRY_REASON_MAX_CHARS = 120;

/** Why the attempt named by retry_of failed — retry_of itself is only a call id. */
export function retryFailureReason(trace: TTarsTraceRow[], retryOfId: string | null): string {
  if (!retryOfId) {
    return '—';
  }
  const prior = pairedToolRows(trace, retryOfId).result;
  const text = String(prior?.payload?.summary || prior?.payload?.output || '').trim();
  if (!text) {
    return '—';
  }
  return text.length > RETRY_REASON_MAX_CHARS ? `${text.slice(0, RETRY_REASON_MAX_CHARS)}…` : text;
}
