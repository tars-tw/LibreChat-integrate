import { splitMCPToolKey, TARS_TRACE_EVENT } from 'librechat-data-provider';
import type { TTarsTraceNames, TTarsTraceRow } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { Localize } from './layout';
import { serverLabel, toolGroupLabel } from './turn';
import { toolLabel } from './icons';

export const TOOL_MEMORY_MODE_KEYS: Record<string, TranslationKeys> = {
  filtered: 'com_ui_tars_audit_trace_tool_memory_mode_filtered',
  light: 'com_ui_tars_audit_trace_tool_memory_mode_light',
  skipped: 'com_ui_tars_audit_trace_tool_memory_mode_skipped',
  disabled: 'com_ui_tars_audit_trace_tool_memory_mode_disabled',
};

export const TOOL_MEMORY_SKIPPED_REASON_KEYS: Record<string, TranslationKeys> = {
  anchored_restored: 'com_ui_tars_audit_trace_tool_memory_reason_anchored_restored',
  anchored_turn: 'com_ui_tars_audit_trace_tool_memory_reason_anchored_turn',
  api_key: 'com_ui_tars_audit_trace_tool_memory_reason_api_key',
  compact: 'com_ui_tars_audit_trace_tool_memory_reason_compact',
  disabled: 'com_ui_tars_audit_trace_tool_memory_reason_disabled',
  disabled_remote: 'com_ui_tars_audit_trace_tool_memory_reason_disabled_remote',
  empty_query: 'com_ui_tars_audit_trace_tool_memory_reason_empty_query',
  ephemeral_agent: 'com_ui_tars_audit_trace_tool_memory_reason_ephemeral_agent',
  invalid_payload: 'com_ui_tars_audit_trace_tool_memory_reason_invalid_payload',
  needs_sync: 'com_ui_tars_audit_trace_tool_memory_reason_needs_sync',
  non_substantive: 'com_ui_tars_audit_trace_tool_memory_reason_non_substantive',
  replay: 'com_ui_tars_audit_trace_tool_memory_reason_replay',
  request_failed: 'com_ui_tars_audit_trace_tool_memory_reason_request_failed',
  session_cached: 'com_ui_tars_audit_trace_tool_memory_reason_session_cached',
  temporary_chat: 'com_ui_tars_audit_trace_tool_memory_reason_temporary_chat',
  timeout: 'com_ui_tars_audit_trace_tool_memory_reason_timeout',
  unlinked_user: 'com_ui_tars_audit_trace_tool_memory_reason_unlinked_user',
};

const CODE_IDENTIFIER = /^(?=[a-z]|[\w.:-]*_)[\w.:-]+$/;

export interface FormattedToolItem {
  raw: string;
  label: string;
  isCode: boolean;
  server: string | null;
  serverTitle: string | null;
  tooltip: string | undefined;
}

export function formatToolMemoryMode(mode: unknown, localize: Localize): string {
  const key =
    typeof mode === 'string' && Object.prototype.hasOwnProperty.call(TOOL_MEMORY_MODE_KEYS, mode)
      ? TOOL_MEMORY_MODE_KEYS[mode]
      : TOOL_MEMORY_MODE_KEYS.disabled;
  return localize(key);
}

export function formatToolMemorySkippedReason(reason: string, localize: Localize): string {
  const key = Object.prototype.hasOwnProperty.call(TOOL_MEMORY_SKIPPED_REASON_KEYS, reason)
    ? TOOL_MEMORY_SKIPPED_REASON_KEYS[reason]
    : undefined;
  return key ? localize(key) : reason;
}

/** Collects raw tool names actually invoked during the turn for preloaded hit highlighting. */
export function collectCalledToolNames(trace: readonly TTarsTraceRow[]): Set<string> {
  const called = new Set<string>();
  for (const row of trace) {
    if (
      (row.event_type === TARS_TRACE_EVENT.toolCall ||
        row.event_type === TARS_TRACE_EVENT.toolResult) &&
      typeof row.tool_name === 'string' &&
      row.tool_name.length > 0
    ) {
      called.add(row.tool_name);
    }
  }
  return called;
}

/** Formats a raw tool key into a clean display label (stripping `_mcp_<server>` suffixes). */
export function formatToolMemoryItem(
  raw: string,
  localize: Localize,
  names?: TTarsTraceNames,
): FormattedToolItem {
  const label = toolLabel(localize, raw);
  const server = splitMCPToolKey(raw)[1] || null;
  const serverTitle = server ? serverLabel(names, server) : null;
  const isCode = CODE_IDENTIFIER.test(label);
  const inlineSep = localize('com_ui_tars_audit_trace_inline_separator');
  let tooltip: string | undefined;
  if (serverTitle) {
    tooltip = `${serverTitle}${inlineSep}${raw}`;
  } else if (label !== raw) {
    tooltip = raw;
  }
  return { raw, label, isCode, server, serverTitle, tooltip };
}

/** Lists distinct MCP/Workflow server labels represented by a set of raw tool names. */
export function collectToolSourceLabels(
  rawTools: readonly string[],
  localize: Localize,
  names?: TTarsTraceNames,
): { servers: string[]; labels: string[] } {
  const seen = new Set<string>();
  const servers: string[] = [];
  for (const raw of rawTools) {
    const server = splitMCPToolKey(raw)[1] || null;
    if (server && !seen.has(server)) {
      seen.add(server);
      servers.push(server);
    }
  }
  return {
    servers,
    labels: servers.map((server) => toolGroupLabel(localize, names, server)),
  };
}

/** Returns Track A / Track B candidate tool names that did not enter the preloaded set. */
export function collectUnselectedCandidates(
  trackATools: readonly string[],
  trackBTools: readonly string[],
  preloadedTools: readonly string[],
): string[] {
  const preloadedSet = new Set(preloadedTools);
  const seen = new Set<string>();
  const unselected: string[] = [];
  for (const name of [...trackATools, ...trackBTools]) {
    if (!preloadedSet.has(name) && !seen.has(name)) {
      seen.add(name);
      unselected.push(name);
    }
  }
  return unselected;
}

export type TokenShareKey = 'bound' | 'injected' | 'saved';

export interface ToolMemoryTokenShare {
  key: TokenShareKey;
  tokens: number;
  percent: number;
  labelKey: TranslationKeys;
  descKey: TranslationKeys;
}

/**
 * Color roles for the token meter: actually sent shares (`bound`, `injected`) use chromatic series
 * tones so they stand out immediately against the neutral gray baseline (`saved`).
 */
export const TOKEN_SHARE_TONES: Record<TokenShareKey, { dot: string; segment: string }> = {
  bound: { dot: 'bg-series-2', segment: 'bg-series-2/75' },
  injected: { dot: 'bg-series-4', segment: 'bg-series-4/75' },
  saved: { dot: 'bg-border-heavy', segment: 'bg-border-medium' },
};

const TOKEN_SHARE_META: Record<
  TokenShareKey,
  { labelKey: TranslationKeys; descKey: TranslationKeys }
> = {
  bound: {
    labelKey: 'com_ui_tars_audit_trace_tool_memory_tokens_bound_label',
    descKey: 'com_ui_tars_audit_trace_tool_memory_tokens_bound_desc',
  },
  injected: {
    labelKey: 'com_ui_tars_audit_trace_tool_memory_tokens_injected_label',
    descKey: 'com_ui_tars_audit_trace_tool_memory_tokens_injected_desc',
  },
  saved: {
    labelKey: 'com_ui_tars_audit_trace_tool_memory_tokens_saved_label',
    descKey: 'com_ui_tars_audit_trace_tool_memory_tokens_saved_desc',
  },
};

/**
 * Splits tool-definition token overhead into additive shares (preloaded schemas, injected SOP/map
 * context, and saved headroom) so the segmented meter sums to 100% like the latency breakdown bar.
 */
export function buildToolMemoryTokenShares(input: {
  baselineTokens?: number | null;
  boundTokens?: number | null;
  injectedTokens?: number | null;
  savedTokens?: number | null;
}): ToolMemoryTokenShare[] {
  const baseline = input.baselineTokens;
  const rawBound = input.boundTokens;
  if (baseline == null || baseline <= 0 || rawBound == null || rawBound < 0) {
    return [];
  }
  const bound = Math.max(0, rawBound);
  const injected = Math.max(0, input.injectedTokens ?? 0);
  const saved =
    input.savedTokens != null
      ? Math.max(0, input.savedTokens)
      : Math.max(0, baseline - bound - injected);
  const total = bound + injected + saved;
  if (total <= 0) {
    return [];
  }

  const rawEntries = (
    [
      ['bound', bound],
      ['injected', injected],
      ['saved', saved],
    ] as const
  ).filter(([, tokens]) => tokens > 0);

  const shares: ToolMemoryTokenShare[] = rawEntries.map(([key, tokens]) => {
    const rawPct = Number(((tokens / total) * 100).toFixed(1));
    return {
      key,
      tokens,
      percent: rawPct > 0 ? rawPct : 0.1,
      ...TOKEN_SHARE_META[key],
    };
  });

  // Adjust the largest share so displayed percentages always add up cleanly to 100%.
  if (shares.length > 0) {
    const sum = shares.reduce((acc, item) => acc + item.percent, 0);
    const diff = Number((100 - sum).toFixed(1));
    if (diff !== 0) {
      let largestIndex = 0;
      for (let i = 1; i < shares.length; i++) {
        if (shares[i].tokens > shares[largestIndex].tokens) {
          largestIndex = i;
        }
      }
      shares[largestIndex] = {
        ...shares[largestIndex],
        percent: Math.max(0.1, Number((shares[largestIndex].percent + diff).toFixed(1))),
      };
    }
  }
  return shares;
}

/** Formats token shares into an accessible summary string (e.g. `實際預載定義 2.4%、SOP 與目錄提示 13.6%、節省 84%`). */
export function formatToolMemoryTokenSharesText(
  shares: readonly ToolMemoryTokenShare[],
  localize: Localize,
): string {
  return shares
    .map((share) =>
      localize('com_ui_tars_audit_trace_breakdown_share', {
        label: localize(share.labelKey),
        percent: share.percent,
      }),
    )
    .join(localize('com_ui_tars_audit_trace_list_separator'));
}
