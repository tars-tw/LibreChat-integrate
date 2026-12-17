import type { TranslationKeys } from '~/hooks';
import type { Localize } from './layout';

/** The summary fields the time breakdown reads (see `summarizeTrace`). */
export type BreakdownInput = {
  modelPercent: number | null;
  toolSuccessPercent?: number | null;
  toolFailPercent?: number | null;
  otherPercent?: number | null;
  modelDurationMs?: number | null;
  toolSuccessWaitMs?: number | null;
  toolFailWaitMs?: number | null;
  otherWaitMs?: number | null;
  /** Calls the user stopped; their time is in the success share, which then says so. */
  toolCancelledCount?: number;
};

export type BreakdownKey = 'model' | 'toolSuccess' | 'toolFail' | 'other';

export type BreakdownShare = {
  key: BreakdownKey;
  percent: number;
  durationMs: number | null;
  labelKey: TranslationKeys;
  descKey: TranslationKeys;
};

/**
 * One color per share, for the bar's segments and the hover card's dots alike:
 * the timeline's own, so red is the only share that asks for attention. A dot
 * is solid, its segment a lighter tint.
 */
export const BREAKDOWN_TONES: Record<BreakdownKey, { dot: string; segment: string }> = {
  model: { dot: 'bg-series-2', segment: 'bg-series-2/70' },
  toolSuccess: { dot: 'bg-text-tertiary', segment: 'bg-text-tertiary/70' },
  toolFail: { dot: 'bg-status-error', segment: 'bg-status-error/70' },
  other: { dot: 'bg-border-heavy', segment: 'bg-border-medium' },
};

/** Below this, "other" is rounding noise rather than time worth naming. */
const OTHER_MIN_PERCENT = 1;

/** What the non-failed tool share is called: plain "tools" unless failures have their own. */
function successShareKeys(
  split: boolean,
  hasCancelled: boolean,
): Pick<BreakdownShare, 'labelKey' | 'descKey'> {
  if (!split) {
    return {
      labelKey: 'com_ui_tars_audit_trace_tool_label',
      descKey: 'com_ui_tars_audit_trace_breakdown_desc_tool',
    };
  }
  return hasCancelled
    ? {
        labelKey: 'com_ui_tars_audit_trace_tools_misc',
        descKey: 'com_ui_tars_audit_trace_breakdown_desc_cancelled_tool',
      }
    : {
        labelKey: 'com_ui_tars_audit_trace_success_tool',
        descKey: 'com_ui_tars_audit_trace_breakdown_desc_success_tool',
      };
}

/**
 * The shares of the run's time, in legend order, that the bar, the hover card
 * and the text report all draw from. Tools are split by outcome only when both
 * outcomes occurred; otherwise the one share is just "tools" or "failed tools".
 */
export function breakdownShares(summary: BreakdownInput): BreakdownShare[] {
  if (summary.modelPercent == null) {
    return [];
  }
  const success = summary.toolSuccessPercent ?? 0;
  const fail = summary.toolFailPercent ?? 0;
  const other = summary.otherPercent ?? 0;
  const split = success > 0 && fail > 0;
  const shares: BreakdownShare[] = [
    {
      key: 'model',
      percent: summary.modelPercent,
      durationMs: summary.modelDurationMs ?? null,
      labelKey: 'com_ui_tars_audit_trace_model_label',
      descKey: 'com_ui_tars_audit_trace_breakdown_desc_model',
    },
  ];
  if (success > 0) {
    shares.push({
      key: 'toolSuccess',
      percent: success,
      durationMs: summary.toolSuccessWaitMs ?? null,
      ...successShareKeys(split, (summary.toolCancelledCount ?? 0) > 0),
    });
  }
  if (fail > 0) {
    shares.push({
      key: 'toolFail',
      percent: fail,
      durationMs: summary.toolFailWaitMs ?? null,
      labelKey: 'com_ui_tars_audit_trace_fail_tool',
      descKey: 'com_ui_tars_audit_trace_breakdown_desc_fail_tool',
    });
  }
  if (other >= OTHER_MIN_PERCENT) {
    shares.push({
      key: 'other',
      percent: other,
      durationMs: summary.otherWaitMs ?? null,
      labelKey: 'com_ui_tars_audit_trace_overhead',
      descKey: 'com_ui_tars_audit_trace_breakdown_desc_overhead',
    });
  }
  return shares;
}

/** One line for the bar's accessible name and the text report: `模型 60%、工具 30%、其他 10%`. */
export function formatBreakdownText(shares: BreakdownShare[], localize: Localize): string {
  return shares
    .map((share) =>
      localize('com_ui_tars_audit_trace_breakdown_share', {
        label: localize(share.labelKey),
        percent: share.percent,
      }),
    )
    .join(localize('com_ui_tars_audit_trace_list_separator'));
}
