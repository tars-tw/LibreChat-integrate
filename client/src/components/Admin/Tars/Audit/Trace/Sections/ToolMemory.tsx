import { useEffect, useRef, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  Chip,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  HoverCard,
  HoverCardContent,
  HoverCardPortal,
  HoverCardTrigger,
  disclosureChevronVariants,
} from '@librechat/client';
import type { TTarsMatchedSop, TTarsTraceNames } from 'librechat-data-provider';
import type { ChipProps } from '@librechat/client';
import type { TokenShareKey, ToolMemoryTokenShare } from '../toolMemory';
import type { TraceSummary } from '../summary';
import type { Localize } from '../layout';
import {
  TOKEN_SHARE_TONES,
  buildToolMemoryTokenShares,
  collectCalledToolNames,
  collectToolSourceLabels,
  collectUnselectedCandidates,
  formatToolMemoryItem,
  formatToolMemoryMode,
  formatToolMemorySkippedReason,
  formatToolMemoryTokenSharesText,
} from '../toolMemory';
import { Dot, Group, Mono, Note, Row, Section, WARNING_TILE, useSeparators } from '../Parts';
import { useLocalize } from '~/hooks';
import { fmtMs } from '../layout';
import { cn } from '~/utils';

const DEGRADED_SKIPPED_REASONS = new Set(['timeout', 'request_failed', 'invalid_payload']);
const SLOW_RETRIEVAL_MS = 500;

const MODE_STYLE: Record<string, { tone: NonNullable<ChipProps['tone']>; dot: 'on' | 'off' }> = {
  filtered: { tone: 'success', dot: 'on' },
  light: { tone: 'neutral', dot: 'on' },
  skipped: { tone: 'neutral', dot: 'off' },
  disabled: { tone: 'neutral', dot: 'off' },
};

function ToolPillList({
  tools,
  calledTools,
  showServerPrefix,
  muted = false,
  localize,
  names,
}: {
  tools: readonly string[];
  calledTools: ReadonlySet<string>;
  showServerPrefix: boolean;
  muted?: boolean;
  localize: Localize;
  names?: TTarsTraceNames;
}) {
  const usedLabel = localize('com_ui_tars_audit_trace_tool_used');
  const inlineSep = localize('com_ui_tars_audit_trace_inline_separator');
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tools.map((raw) => {
        const item = formatToolMemoryItem(raw, localize, names);
        const isCalled = calledTools.has(raw);
        const title = isCalled
          ? [item.tooltip ?? item.raw, usedLabel].filter(Boolean).join(inlineSep)
          : item.tooltip;
        return (
          <span
            key={raw}
            title={title}
            className={cn(
              'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs',
              isCalled &&
                !muted &&
                'border-status-success-border bg-status-success-subtle text-text-primary font-medium',
              !isCalled && !muted && 'border-border-light bg-surface-primary text-text-primary',
              muted && 'border-border-light/60 bg-surface-primary/50 text-text-secondary',
            )}
          >
            {isCalled && !muted && (
              <>
                <Dot tone="good" />
                <span className="sr-only">{usedLabel}</span>
              </>
            )}
            {showServerPrefix && item.serverTitle && (
              <span className="text-text-tertiary shrink-0 font-normal">{item.serverTitle} /</span>
            )}
            <span className={cn('break-all', item.isCode && 'font-mono')}>{item.label}</span>
          </span>
        );
      })}
    </div>
  );
}

function CountLabel({ label, count }: { label: string; count: number }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span>{label}</span>
      <span className="text-text-tertiary tabular-nums">({count})</span>
    </span>
  );
}

const SWATCH_WIDTH: Record<number, string> = {
  1: 'w-2.5',
  2: 'w-4',
  3: 'w-6',
};

/** Mini bar mirroring the exact segment colors in `TokenSavingsMeter` for a summed total. */
function TokenSwatch({ keys }: { keys: readonly TokenShareKey[] }) {
  if (keys.length === 0) {
    return null;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-surface-tertiary inline-flex h-2 shrink-0 gap-px overflow-hidden rounded-full',
        SWATCH_WIDTH[keys.length] ?? 'w-6',
      )}
    >
      {keys.map((key) => (
        <span key={key} className={cn('h-full flex-1', TOKEN_SHARE_TONES[key].segment)} />
      ))}
    </span>
  );
}

/** Segmented bar + HoverCard matching the overview latency BreakdownMeter visual language. */
function TokenSavingsMeter({
  shares,
  baselineTokens,
  actualSentTokens,
  baselineShareKeys,
  sentShareKeys,
  hasSavings,
  localize,
}: {
  shares: readonly ToolMemoryTokenShare[];
  baselineTokens: number;
  actualSentTokens: number;
  baselineShareKeys: readonly TokenShareKey[];
  sentShareKeys: readonly TokenShareKey[];
  hasSavings: boolean;
  localize: Localize;
}) {
  if (shares.length === 0) {
    return null;
  }
  const colon = localize('com_ui_tars_audit_trace_colon');
  const baselineLabelKey = hasSavings
    ? 'com_ui_tars_audit_trace_tool_memory_tokens_hover_baseline_bar'
    : 'com_ui_tars_audit_trace_tool_memory_tokens_hover_baseline';
  const actualLabelKey = hasSavings
    ? 'com_ui_tars_audit_trace_tool_memory_tokens_hover_actual'
    : 'com_ui_tars_audit_trace_tool_memory_tokens_hover_actual_bar';
  const maxSwatchKeys = Math.max(baselineShareKeys.length, sentShareKeys.length);
  const swatchSlotWidth = maxSwatchKeys > 0 ? (SWATCH_WIDTH[maxSwatchKeys] ?? 'w-6') : '';

  return (
    <HoverCard openDelay={100} closeDelay={50}>
      <HoverCardTrigger asChild>
        <div
          role="img"
          aria-label={formatToolMemoryTokenSharesText(shares, localize)}
          className="group/token-meter -my-2 flex cursor-help items-center py-2"
        >
          <div className="bg-surface-tertiary flex h-2 w-28 gap-0.5 overflow-hidden rounded-full transition-opacity group-hover/token-meter:opacity-90 sm:w-32">
            {shares.map(({ key, percent }) => (
              <div
                key={key}
                style={{ width: `${percent}%` }}
                className={cn('h-full min-w-[2px]', TOKEN_SHARE_TONES[key].segment)}
              />
            ))}
          </div>
        </div>
      </HoverCardTrigger>
      <HoverCardPortal>
        <HoverCardContent side="top" className="w-auto max-w-xs">
          <div className="border-border-light mb-2 space-y-1.5 border-b pb-2 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-text-secondary inline-flex items-center gap-1.5">
                {swatchSlotWidth && (
                  <span className={cn('inline-flex shrink-0 items-center', swatchSlotWidth)}>
                    <TokenSwatch keys={baselineShareKeys} />
                  </span>
                )}
                <span>{localize(baselineLabelKey)}</span>
              </span>
              <span className="text-text-primary font-medium tabular-nums">
                {localize('com_ui_tars_audit_trace_tool_memory_tokens_value', {
                  tokens: baselineTokens.toLocaleString(),
                })}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-text-secondary inline-flex items-center gap-1.5">
                {swatchSlotWidth && (
                  <span className={cn('inline-flex shrink-0 items-center', swatchSlotWidth)}>
                    <TokenSwatch keys={sentShareKeys} />
                  </span>
                )}
                <span>{localize(actualLabelKey)}</span>
              </span>
              <span className="text-text-primary font-medium tabular-nums">
                {localize('com_ui_tars_audit_trace_tool_memory_tokens_value', {
                  tokens: actualSentTokens.toLocaleString(),
                })}
              </span>
            </div>
          </div>
          <ul className="flex flex-col gap-1.5 text-xs">
            {shares.map((share) => (
              <li key={share.key} className="flex items-start gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-[5px] inline-block size-[7px] shrink-0 rounded-full',
                    TOKEN_SHARE_TONES[share.key].dot,
                  )}
                />
                <div className="leading-relaxed">
                  <strong className="text-text-primary font-medium">
                    {localize(share.labelKey)} {share.percent}%
                    {localize('com_ui_tars_audit_trace_tool_memory_tokens_note', {
                      tokens: share.tokens.toLocaleString(),
                    })}
                    {colon}
                  </strong>
                  <span className="text-text-tertiary">{localize(share.descKey)}</span>
                </div>
              </li>
            ))}
          </ul>
        </HoverCardContent>
      </HoverCardPortal>
    </HoverCard>
  );
}

function mergeMatchedSops(
  sops: readonly TTarsMatchedSop[] | undefined,
  ids: readonly string[] | undefined,
): TTarsMatchedSop[] {
  const byId = new Map<string, TTarsMatchedSop>();
  for (const sop of sops ?? []) {
    if (!sop || typeof sop !== 'object') {
      continue;
    }
    const id = typeof sop.id === 'string' ? sop.id.trim() : '';
    if (id && !byId.has(id)) {
      byId.set(id, { ...sop, id });
    }
  }
  const ordered: TTarsMatchedSop[] = [];
  const seen = new Set<string>();
  for (const rawId of ids ?? []) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    ordered.push(byId.get(id) ?? { id });
  }
  for (const [id, sop] of byId.entries()) {
    if (!seen.has(id)) {
      ordered.push(sop);
    }
  }
  return ordered;
}

/** Expandable SOP card showing description, workflow steps, tools, triggers, and ID on demand. */
function MatchedSopItem({
  sop,
  calledTools,
  showServerPrefix,
  localize,
  names,
}: {
  sop: TTarsMatchedSop;
  calledTools: ReadonlySet<string>;
  showServerPrefix: boolean;
  localize: Localize;
  names?: TTarsTraceNames;
}) {
  const [open, setOpen] = useState(false);
  const { SEP } = useSeparators();
  const title = sop.name?.trim() || '';
  const description = sop.description?.trim() || '';
  const steps = (sop.workflow_steps ?? []).map((step) => step.trim()).filter(Boolean);
  const tools = (sop.tools ?? []).map((tool) => tool.trim()).filter(Boolean);
  const triggers = (sop.triggers ?? []).map((trigger) => trigger.trim()).filter(Boolean);
  const hasDetails =
    description.length > 0 || steps.length > 0 || tools.length > 0 || triggers.length > 0;

  if (!hasDetails) {
    return title ? (
      <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span>{title}</span>
        <Mono>{sop.id}</Mono>
      </span>
    ) : (
      <Mono>{sop.id}</Mono>
    );
  }

  return (
    <div className="border-border-light bg-surface-primary/60 overflow-hidden rounded-lg border">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="text-text-primary hover:bg-surface-hover/60 focus-visible:ring-ring-primary flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ChevronDown
                className={cn(
                  'size-3.5 shrink-0 transition-transform',
                  disclosureChevronVariants({ expanded: open }),
                )}
                aria-hidden="true"
              />
              <span className="break-words">{title || sop.id}</span>
            </span>
            {steps.length > 0 && (
              <span className="text-text-tertiary shrink-0 font-normal tabular-nums">
                {localize('com_ui_tars_audit_trace_tool_memory_sop_step_count', {
                  count: steps.length,
                })}
              </span>
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="border-border-light space-y-2 border-t px-3 py-2 text-xs">
            {description && (
              <div className="space-y-0.5">
                <div className="text-text-tertiary">
                  {localize('com_ui_tars_audit_trace_tool_memory_sop_description')}
                </div>
                <p className="text-text-primary leading-relaxed break-words">{description}</p>
              </div>
            )}
            {steps.length > 0 && (
              <div className="space-y-0.5">
                <div className="text-text-tertiary">
                  {localize('com_ui_tars_audit_trace_tool_memory_sop_steps')}
                </div>
                <ul className="text-text-primary space-y-1 leading-relaxed">
                  {steps.map((step, index) => (
                    <li key={`${index}-${step}`} className="break-words">
                      {step}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {tools.length > 0 && (
              <div className="space-y-1">
                <div className="text-text-tertiary">
                  {localize('com_ui_tars_audit_trace_tool_memory_sop_tools')}
                </div>
                <ToolPillList
                  tools={tools}
                  calledTools={calledTools}
                  showServerPrefix={showServerPrefix}
                  localize={localize}
                  names={names}
                />
              </div>
            )}
            {triggers.length > 0 && (
              <div className="space-y-0.5">
                <div className="text-text-tertiary">
                  {localize('com_ui_tars_audit_trace_tool_memory_sop_triggers')}
                </div>
                <div className="text-text-secondary break-words">{triggers.join(SEP)}</div>
              </div>
            )}
            <div className="border-border-light/70 text-text-tertiary flex flex-wrap items-baseline gap-x-2 border-t pt-1.5">
              <span>{localize('com_ui_tars_audit_trace_tool_memory_sop_id')}</span>
              <Mono>{sop.id}</Mono>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Tool Recommendation & Personal SOP telemetry recorded on `tool_memory` trace rows. */
export default function TraceToolMemory({
  summary,
  defaultOpen = false,
  scrollOnMount = false,
}: {
  summary: TraceSummary;
  /** Whether the section starts expanded when mounted (used after the 5-click unlock). */
  defaultOpen?: boolean;
  /** Scrolls the section into view once when unlocked from the dialog header. */
  scrollOnMount?: boolean;
}) {
  const localize = useLocalize();
  const { SEP } = useSeparators();
  const [candidatesOpen, setCandidatesOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hasScrolledRef = useRef(false);

  const payload = summary.toolMemoryRow?.payload;

  useEffect(() => {
    if (!scrollOnMount || !payload || hasScrolledRef.current) {
      return;
    }
    hasScrolledRef.current = true;
    const el = rootRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') {
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
  }, [payload, scrollOnMount]);

  if (!payload) {
    return null;
  }

  const modeKey =
    typeof payload.mode === 'string' &&
    Object.prototype.hasOwnProperty.call(MODE_STYLE, payload.mode)
      ? payload.mode
      : 'disabled';
  const modeStyle = MODE_STYLE[modeKey];
  const totalTools = payload.total_tools ?? 0;
  const boundTools = payload.bound_tools ?? 0;
  const deferredTools = payload.deferred_tools ?? 0;
  const baselineTokens = payload.baseline_schema_tokens;
  const boundTokens = payload.bound_schema_tokens;
  const savedTokens = payload.saved_schema_tokens_est ?? 0;
  const injectedTokens = payload.injected_context_tokens_est ?? 0;
  const savedPct =
    baselineTokens != null && baselineTokens > 0 && savedTokens > 0
      ? Math.max(1, Math.round((savedTokens / baselineTokens) * 100))
      : null;
  const tokenShares = buildToolMemoryTokenShares({
    baselineTokens,
    boundTokens,
    injectedTokens,
    savedTokens,
  });
  const actualSentTokens =
    boundTokens != null ? Math.max(0, boundTokens) + Math.max(0, injectedTokens) : null;
  const hasTokenSavings = savedTokens > 0 && savedPct != null;
  const sentShareKeys = tokenShares
    .filter((share) => share.key === 'bound' || share.key === 'injected')
    .map((share) => share.key);
  let baselineShareKeys: TokenShareKey[] = [];
  if (hasTokenSavings) {
    baselineShareKeys = tokenShares.map((share) => share.key);
  } else if (boundTokens === baselineTokens && sentShareKeys.includes('bound')) {
    baselineShareKeys = ['bound'];
  }

  let tokenLeadText: string | null = null;
  if (baselineTokens != null && boundTokens != null) {
    if (savedTokens > 0 && savedPct != null) {
      tokenLeadText = localize('com_ui_tars_audit_trace_tool_memory_tokens_saved_headline', {
        pct: savedPct,
        saved: savedTokens.toLocaleString(),
      });
    } else if (boundTokens >= baselineTokens) {
      tokenLeadText = localize('com_ui_tars_audit_trace_tool_memory_tokens_full_loaded', {
        bound: boundTokens.toLocaleString(),
      });
    } else {
      tokenLeadText = localize('com_ui_tars_audit_trace_tool_memory_tokens_range', {
        baseline: baselineTokens.toLocaleString(),
        bound: boundTokens.toLocaleString(),
      });
    }
  }

  const matchedSopEntries = mergeMatchedSops(payload.matched_sops, payload.matched_sop_ids);
  const trackATools = payload.track_a_tools ?? [];
  const trackBTools = payload.track_b_tools ?? [];
  const intersectionTools = payload.intersection_tools ?? [];
  const sopOnlyTools = payload.sop_only_tools ?? [];
  const searchOnlyTools = payload.search_only_tools ?? [];
  const coreTools = payload.core_tools ?? [];
  const recommendedTools = payload.recommended_tools ?? [];
  const discoveredTools = payload.discovered_tools ?? [];

  const calledTools = collectCalledToolNames(summary.trace);

  // Mutually exclusive preloaded buckets: each preloaded tool appears once instead of 3-4 times.
  const tierBuckets = [
    {
      key: 'intersection',
      label: localize('com_ui_tars_audit_trace_tool_memory_intersection'),
      tools: intersectionTools,
    },
    {
      key: 'sop_only',
      label: localize('com_ui_tars_audit_trace_tool_memory_sop_only'),
      tools: sopOnlyTools,
    },
    {
      key: 'search_only',
      label: localize('com_ui_tars_audit_trace_tool_memory_search_only'),
      tools: searchOnlyTools,
    },
    {
      key: 'core',
      label: localize('com_ui_tars_audit_trace_tool_memory_core_tools'),
      tools: coreTools,
    },
  ].filter((bucket) => bucket.tools.length > 0);

  const hasTierBuckets = tierBuckets.length > 0;
  const primaryPreloadedTools = hasTierBuckets
    ? [...new Set(tierBuckets.flatMap((bucket) => bucket.tools))]
    : recommendedTools;
  const calledPreloadedCount = primaryPreloadedTools.filter((name) => calledTools.has(name)).length;

  const allShownTools = [
    ...new Set([
      ...primaryPreloadedTools,
      ...trackATools,
      ...trackBTools,
      ...discoveredTools,
      ...matchedSopEntries.flatMap((sop) => sop.tools ?? []),
    ]),
  ];
  const { servers: distinctServers, labels: sourceLabels } = collectToolSourceLabels(
    allShownTools,
    localize,
    summary.names,
  );
  const showServerPrefix = distinctServers.length > 1;

  const hasCandidatePool =
    modeKey !== 'light' && (trackATools.length > 0 || trackBTools.length > 0);
  const unselectedCandidates = hasCandidatePool
    ? collectUnselectedCandidates(trackATools, trackBTools, primaryPreloadedTools)
    : [];

  const hasBreakdown =
    hasTierBuckets ||
    recommendedTools.length > 0 ||
    trackATools.length > 0 ||
    trackBTools.length > 0;

  const searchCalls = payload.tool_search_calls ?? 0;
  const hasSearchActivity =
    searchCalls > 0 || payload.load_all_triggered === true || discoveredTools.length > 0;
  const isDegraded =
    typeof payload.skipped_reason === 'string' &&
    DEGRADED_SKIPPED_REASONS.has(payload.skipped_reason);
  const isSlow = payload.retrieval_ms != null && payload.retrieval_ms >= SLOW_RETRIEVAL_MS;

  const headerSummary = (
    <>
      {isDegraded && payload.skipped_reason ? (
        <Chip tone="warning" leading={<Dot tone="warn" />}>
          {formatToolMemorySkippedReason(payload.skipped_reason, localize)}
        </Chip>
      ) : (
        <span className="text-text-secondary inline-flex items-center gap-1.5">
          <Dot tone={modeStyle.dot} />
          <span>{formatToolMemoryMode(payload.mode, localize)}</span>
        </span>
      )}
      {payload.shadow_mode === true && (
        <Chip tone="warning">{localize('com_ui_tars_tool_memory_shadow_mode')}</Chip>
      )}
      {payload.retrieval_ms != null && (
        <span
          className={cn(
            'tabular-nums',
            isSlow || isDegraded ? 'text-status-warning font-medium' : 'text-text-tertiary',
          )}
        >
          {fmtMs(Math.round(payload.retrieval_ms), localize)}
        </span>
      )}
    </>
  );

  return (
    <Section
      sectionRef={rootRef}
      icon={SlidersHorizontal}
      tile={isDegraded ? WARNING_TILE : undefined}
      title={localize('com_ui_tars_audit_trace_tool_memory')}
      summary={headerSummary}
      defaultOpen={defaultOpen}
    >
      <div className="space-y-1">
        <Row label={localize('com_ui_tars_audit_trace_tool_memory_mode')}>
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Chip tone={modeStyle.tone} leading={<Dot tone={modeStyle.dot} />}>
              {formatToolMemoryMode(payload.mode, localize)}
            </Chip>
            {payload.shadow_mode === true && (
              <Chip tone="warning">{localize('com_ui_tars_tool_memory_shadow_mode')}</Chip>
            )}
            {payload.skipped_reason && (
              <Note>{formatToolMemorySkippedReason(payload.skipped_reason, localize)}</Note>
            )}
          </span>
        </Row>

        <Row label={localize('com_ui_tars_audit_trace_tool_memory_tools')}>
          {localize('com_ui_tars_audit_trace_tool_memory_tools_value', {
            total: totalTools,
            bound: boundTools,
            deferred: deferredTools,
          })}
        </Row>

        {(baselineTokens != null || savedTokens > 0) && (
          <Row label={localize('com_ui_tars_audit_trace_tool_memory_tokens')}>
            {tokenShares.length > 0 &&
            baselineTokens != null &&
            actualSentTokens != null &&
            tokenLeadText != null ? (
              <div className="space-y-1">
                <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={cn('tabular-nums', hasTokenSavings && 'font-medium')}>
                    {tokenLeadText}
                  </span>
                  <TokenSavingsMeter
                    shares={tokenShares}
                    baselineTokens={baselineTokens}
                    actualSentTokens={actualSentTokens}
                    baselineShareKeys={baselineShareKeys}
                    sentShareKeys={sentShareKeys}
                    hasSavings={hasTokenSavings}
                    localize={localize}
                  />
                </div>
                <div className="text-text-tertiary flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs tabular-nums">
                  {tokenShares.map((share) => (
                    <span key={share.key} className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-block size-2 shrink-0 rounded-full',
                          TOKEN_SHARE_TONES[share.key].dot,
                        )}
                      />
                      <span>
                        {localize(share.labelKey)} {share.tokens.toLocaleString()}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <span className="inline-flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                {savedTokens > 0 && (
                  <span>
                    {localize('com_ui_tars_audit_trace_tool_memory_tokens_saved', {
                      saved: savedTokens.toLocaleString(),
                      pct: savedPct != null ? ` (${savedPct}%)` : '',
                    })}
                  </span>
                )}
                {injectedTokens > 0 && (
                  <Note>
                    {localize('com_ui_tars_audit_trace_tool_memory_sop_tokens', {
                      tokens: injectedTokens.toLocaleString(),
                    })}
                  </Note>
                )}
              </span>
            )}
          </Row>
        )}

        {payload.retrieval_ms != null && (
          <Row label={localize('com_ui_tars_audit_trace_tool_memory_latency')}>
            {fmtMs(Math.round(payload.retrieval_ms), localize)}
          </Row>
        )}

        {payload.embedding_profile && (
          <Row label={localize('com_ui_tars_audit_trace_tool_memory_embedding')}>
            <Mono>{payload.embedding_profile}</Mono>
          </Row>
        )}

        <Row label={localize('com_ui_tars_audit_trace_tool_memory_sops')}>
          {matchedSopEntries.length > 0 ? (
            <div className="space-y-1.5">
              {matchedSopEntries.map((sop) => (
                <MatchedSopItem
                  key={sop.id}
                  sop={sop}
                  calledTools={calledTools}
                  showServerPrefix={showServerPrefix}
                  localize={localize}
                  names={summary.names}
                />
              ))}
            </div>
          ) : (
            <Note>{localize('com_ui_tars_audit_trace_tool_memory_sops_none')}</Note>
          )}
        </Row>

        {hasSearchActivity && (
          <Row label={localize('com_ui_tars_audit_trace_tool_memory_search')}>
            <div className="space-y-1.5">
              <div className="inline-flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                <span>
                  {localize('com_ui_tars_audit_trace_tool_memory_search_calls', {
                    calls: searchCalls,
                  })}
                </span>
                {payload.load_all_triggered === true && (
                  <Note>{localize('com_ui_tars_audit_trace_tool_memory_load_all_triggered')}</Note>
                )}
              </div>
              {discoveredTools.length > 0 && (
                <ToolPillList
                  tools={discoveredTools}
                  calledTools={calledTools}
                  showServerPrefix={showServerPrefix}
                  localize={localize}
                  names={summary.names}
                />
              )}
            </div>
          </Row>
        )}
      </div>

      {hasBreakdown && (
        <Group
          label={
            <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>{localize('com_ui_tars_audit_trace_tool_memory_breakdown')}</span>
              {calledPreloadedCount > 0 && primaryPreloadedTools.length > 0 && (
                <span className="text-text-tertiary inline-flex items-center gap-1.5 font-normal tracking-normal normal-case">
                  <Dot tone="good" />
                  <span>
                    {localize('com_ui_tars_audit_trace_tool_memory_called_summary', {
                      called: calledPreloadedCount,
                      total: primaryPreloadedTools.length,
                    })}
                  </span>
                </span>
              )}
            </span>
          }
        >
          <div className="space-y-2">
            {modeKey === 'light' && trackATools.length > 0 && (
              <Row
                label={
                  <CountLabel
                    label={localize('com_ui_tars_audit_trace_tool_memory_track_a')}
                    count={trackATools.length}
                  />
                }
              >
                <ToolPillList
                  tools={trackATools}
                  calledTools={calledTools}
                  showServerPrefix={showServerPrefix}
                  localize={localize}
                  names={summary.names}
                />
              </Row>
            )}

            {hasTierBuckets &&
              tierBuckets.map((bucket) => (
                <Row
                  key={bucket.key}
                  label={<CountLabel label={bucket.label} count={bucket.tools.length} />}
                >
                  <ToolPillList
                    tools={bucket.tools}
                    calledTools={calledTools}
                    showServerPrefix={showServerPrefix}
                    localize={localize}
                    names={summary.names}
                  />
                </Row>
              ))}

            {!hasTierBuckets && recommendedTools.length > 0 && (
              <Row
                label={
                  <CountLabel
                    label={localize('com_ui_tars_audit_trace_tool_memory_final_preloaded')}
                    count={recommendedTools.length}
                  />
                }
              >
                <ToolPillList
                  tools={recommendedTools}
                  calledTools={calledTools}
                  showServerPrefix={showServerPrefix}
                  localize={localize}
                  names={summary.names}
                />
              </Row>
            )}

            {sourceLabels.length > 0 && (
              <Row label={localize('com_ui_tars_audit_trace_tool_memory_source_server')}>
                <Note>{sourceLabels.join(SEP)}</Note>
              </Row>
            )}

            {hasCandidatePool && (
              <Collapsible open={candidatesOpen} onOpenChange={setCandidatesOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="text-text-secondary hover:text-text-primary focus-visible:ring-ring-primary inline-flex items-center gap-1.5 rounded-md py-0.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 transition-transform',
                        disclosureChevronVariants({ expanded: candidatesOpen }),
                      )}
                      aria-hidden="true"
                    />
                    <span>
                      {unselectedCandidates.length > 0
                        ? localize(
                            'com_ui_tars_audit_trace_tool_memory_candidates_toggle_unselected',
                            {
                              sop: trackATools.length,
                              search: trackBTools.length,
                              dropped: unselectedCandidates.length,
                            },
                          )
                        : localize('com_ui_tars_audit_trace_tool_memory_candidates_toggle', {
                            sop: trackATools.length,
                            search: trackBTools.length,
                          })}
                    </span>
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="border-border-light/70 mt-1.5 space-y-2 border-l pl-3">
                    <Row
                      label={
                        <CountLabel
                          label={localize('com_ui_tars_audit_trace_tool_memory_track_a')}
                          count={trackATools.length}
                        />
                      }
                    >
                      {trackATools.length > 0 ? (
                        <ToolPillList
                          tools={trackATools}
                          calledTools={calledTools}
                          showServerPrefix={showServerPrefix}
                          localize={localize}
                          names={summary.names}
                        />
                      ) : (
                        <Note>{localize('com_ui_tars_audit_trace_tool_memory_sops_none')}</Note>
                      )}
                    </Row>

                    <Row
                      label={
                        <CountLabel
                          label={localize('com_ui_tars_audit_trace_tool_memory_track_b')}
                          count={trackBTools.length}
                        />
                      }
                    >
                      {trackBTools.length > 0 ? (
                        <ToolPillList
                          tools={trackBTools}
                          calledTools={calledTools}
                          showServerPrefix={showServerPrefix}
                          localize={localize}
                          names={summary.names}
                        />
                      ) : (
                        <Note>{localize('com_ui_tars_audit_trace_tool_memory_sops_none')}</Note>
                      )}
                    </Row>

                    {unselectedCandidates.length > 0 && (
                      <Row
                        label={
                          <CountLabel
                            label={localize('com_ui_tars_audit_trace_tool_memory_unselected')}
                            count={unselectedCandidates.length}
                          />
                        }
                      >
                        <ToolPillList
                          tools={unselectedCandidates}
                          calledTools={calledTools}
                          showServerPrefix={showServerPrefix}
                          muted
                          localize={localize}
                          names={summary.names}
                        />
                      </Row>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        </Group>
      )}
    </Section>
  );
}
