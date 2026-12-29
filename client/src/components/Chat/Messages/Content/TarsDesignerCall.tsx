import { useMemo } from 'react';
import { resolveToolCallPhase } from '@librechat/chat';
import { TOOL_ROW_CLASSES } from '@librechat/chat/components';
import { useProgress, toolPanelSpacingClassName } from '@librechat/chat/react';
import { Tools, resolveAppUrl, tarsDesignerStepOf } from 'librechat-data-provider';
import { Check, X, DraftingCompass, ExternalLink, AlertTriangle } from 'lucide-react';
import type {
  TAttachment,
  PartMetadata,
  TTarsDesignerCard,
  TTarsDesignerCase,
  TTarsDesignerStep,
  TTarsScenarioGap,
  TTarsScenarioSpec,
  TTarsDesignerReport,
  TTarsScenarioGapKind,
  TTarsScenarioVerdict,
  TTarsDesignerProbeResult,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import ProgressText from './ProgressText';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * 情境設計師 in a reply. A tool call is one line in the reply's activity, which folds; the cards
 * a user has to read before answering (the proposal, the agent, the verification) are drawn at
 * the top of the reply instead, where nothing folds them away.
 */

type Localize = ReturnType<typeof useLocalize>;

const STEP_KEYS: Record<TTarsDesignerStep, TranslationKeys> = {
  catalog: 'com_ui_tars_designer_step_catalog',
  probe: 'com_ui_tars_designer_step_probe',
  propose: 'com_ui_tars_designer_step_propose',
  apply: 'com_ui_tars_designer_step_apply',
  verify: 'com_ui_tars_designer_step_verify',
};

const VERDICT_KEYS: Record<TTarsScenarioVerdict, TranslationKeys> = {
  ready: 'com_ui_tars_designer_verdict_ready',
  unverified: 'com_ui_tars_designer_verdict_unverified',
  failed: 'com_ui_tars_designer_verdict_failed',
  missing_prerequisite: 'com_ui_tars_designer_verdict_missing_prerequisite',
  missing_feature: 'com_ui_tars_designer_verdict_missing_feature',
  needs_review: 'com_ui_tars_designer_verdict_needs_review',
};

const GAP_KEYS: Record<TTarsScenarioGapKind, TranslationKeys> = {
  data: 'com_ui_tars_designer_gap_data',
  permission: 'com_ui_tars_designer_gap_permission',
  environment: 'com_ui_tars_designer_gap_environment',
  manual_setup: 'com_ui_tars_designer_gap_manual_setup',
  feature: 'com_ui_tars_designer_gap_feature',
  unknown: 'com_ui_tars_designer_gap_unknown',
};

const CASE_KEYS: Record<TTarsDesignerCase['status'], TranslationKeys> = {
  passed: 'com_ui_tars_designer_case_passed',
  failed: 'com_ui_tars_designer_case_failed',
  error: 'com_ui_tars_designer_case_error',
  timeout: 'com_ui_tars_designer_case_timeout',
};

const SWITCH_KEYS: Record<string, TranslationKeys> = {
  rag_agent: 'com_ui_tars_rag_agent',
  sql_agent: 'com_ui_tars_sql_agent',
  chart_agent: 'com_ui_tars_chart_agent',
  file_agent: 'com_ui_tars_file_agent',
};

const TITLE_CLASSES = 'text-xs font-medium text-text-secondary';

function Mark({ ok }: { ok: boolean }) {
  const Icon = ok ? Check : X;
  return (
    <Icon
      className={cn('mt-0.5 size-3.5 shrink-0', ok ? 'text-text-secondary' : 'text-text-warning')}
      aria-hidden="true"
    />
  );
}

function Gaps({ gaps, localize }: { gaps: TTarsScenarioGap[]; localize: Localize }) {
  if (gaps.length === 0) {
    return null;
  }
  return (
    <section>
      <div className={TITLE_CLASSES}>{localize('com_ui_tars_designer_gaps')}</div>
      <ul className="mt-1 space-y-1.5">
        {gaps.map((gap, index) => (
          <li key={index} className="flex gap-2 text-sm">
            <AlertTriangle
              className="text-text-warning mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-text-primary">
                <span className="font-medium">{localize(GAP_KEYS[gap.kind])}</span> · {gap.summary}
              </div>
              <div className="text-text-secondary text-xs break-words">
                {localize('com_ui_tars_designer_evidence')}: {gap.evidence}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Probes({ probes }: { probes: TTarsDesignerProbeResult[] }) {
  return (
    <ul className="space-y-1.5">
      {probes.map((probe, index) => (
        <li key={index} className="flex gap-2 text-sm">
          <Mark ok={probe.ok} />
          <div className="min-w-0">
            <div className="text-text-primary break-words">
              {probe.target}
              {probe.query ? ` · ${probe.query}` : ''}
            </div>
            <div className="text-text-secondary text-xs break-words">
              {[probe.summary, probe.sources?.join(', ')].filter(Boolean).join(' · ')}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Proposal({
  spec,
  verdict,
  localize,
}: {
  spec: TTarsScenarioSpec;
  verdict: TTarsScenarioVerdict;
  localize: Localize;
}) {
  const capabilities = spec.agent.switches.map((name) =>
    SWITCH_KEYS[name] ? localize(SWITCH_KEYS[name]) : name,
  );
  return (
    <>
      <div>
        <div className="text-text-primary text-sm font-medium">{spec.title}</div>
        <div className="text-text-secondary text-xs">{localize(VERDICT_KEYS[verdict])}</div>
      </div>
      <p className="text-text-primary text-sm break-words">{spec.understanding || spec.request}</p>
      <section>
        <div className={TITLE_CLASSES}>{localize('com_ui_tars_designer_agent')}</div>
        <div className="text-text-primary text-sm break-words">
          {spec.agent.name} · {spec.agent.provider} / {spec.agent.model}
        </div>
        {capabilities.length > 0 && (
          <div className="text-text-secondary text-xs">{capabilities.join(' · ')}</div>
        )}
        {spec.agent.tools.length > 0 && (
          <div className="text-text-secondary text-xs break-words">
            {localize('com_ui_tars_designer_existing_tools', {
              tools: spec.agent.tools.join(' · '),
            })}
          </div>
        )}
      </section>
      {spec.flows.length > 0 && (
        <section>
          <div className={TITLE_CLASSES}>
            {localize('com_ui_tars_designer_flows')} ({spec.flows.length})
          </div>
          <ul className="text-text-primary mt-1 space-y-0.5 text-sm">
            {spec.flows.map((flow, index) => (
              <li key={index} className="break-words">
                {flow.purpose || flow.tool_name || localize('com_ui_tars_designer_flow_unnamed')}
                {flow.tool_name && (
                  <span className="text-text-secondary text-xs"> · {flow.tool_name}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <div className={TITLE_CLASSES}>
          {localize('com_ui_tars_designer_tests')} ({spec.tests.length})
        </div>
        <ol className="text-text-primary mt-1 list-decimal space-y-0.5 pl-5 text-sm">
          {spec.tests.map((test, index) => (
            <li key={index} className="break-words">
              {test.question}
            </li>
          ))}
        </ol>
      </section>
      <Gaps gaps={spec.gaps} localize={localize} />
      <div className="text-text-secondary text-xs">{localize('com_ui_tars_designer_awaiting')}</div>
    </>
  );
}

function Verification({ report, localize }: { report: TTarsDesignerReport; localize: Localize }) {
  return (
    <>
      <div>
        <div className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_designer_passed', { passed: report.passed, total: report.total })}
        </div>
        <div className="text-text-secondary text-xs">
          {report.agentName} · {localize(VERDICT_KEYS[report.verdict])}
        </div>
      </div>
      <ul className="space-y-1.5">
        {report.cases.map((entry, index) => (
          <li key={index} className="flex gap-2 text-sm">
            <Mark ok={entry.status === 'passed'} />
            <div className="min-w-0">
              <div className="text-text-primary break-words">{entry.question}</div>
              <div className="text-text-secondary text-xs break-words">
                {[
                  localize(CASE_KEYS[entry.status]),
                  ...entry.checks.filter((check) => !check.ok).map((check) => check.label),
                  entry.error,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Gaps gaps={report.gaps} localize={localize} />
    </>
  );
}

function CardBody({ card, localize }: { card: TTarsDesignerCard; localize: Localize }) {
  if (card.kind === 'probe') {
    return <Probes probes={card.probes} />;
  }
  if (card.kind === 'proposal') {
    return <Proposal spec={card.spec} verdict={card.verdict} localize={localize} />;
  }
  if (card.kind === 'verification') {
    return <Verification report={card.report} localize={localize} />;
  }
  if (card.kind === 'applied') {
    return (
      <>
        <a
          className="text-text-primary inline-flex items-center gap-1.5 text-sm font-medium underline"
          href={resolveAppUrl(`/c/new?agent_id=${encodeURIComponent(card.agentId)}`)}
          target="_blank"
          rel="noreferrer"
        >
          {card.name}
          <ExternalLink className="size-3.5" aria-hidden="true" />
          <span className="sr-only">{localize('com_ui_tars_designer_open_agent')}</span>
        </a>
        {card.droppedTools.length > 0 && (
          <div className="text-text-warning text-xs break-words">
            {localize('com_ui_tars_designer_dropped_tools', {
              tools: card.droppedTools.join(', '),
            })}
          </div>
        )}
        {card.flows && card.flows.length > 0 && (
          <section>
            <div className={TITLE_CLASSES}>
              {localize('com_ui_tars_designer_flows_built')} ({card.flows.length})
            </div>
            <ul className="text-text-primary mt-1 space-y-0.5 text-sm">
              {card.flows.map((flow) => (
                <li key={flow.flowId} className="break-words">
                  {flow.name}
                  {flow.toolKey && (
                    <span className="text-text-secondary text-xs"> · {flow.toolKey}</span>
                  )}
                  {flow.pendingTriggers.length > 0 && (
                    <div className="text-text-warning text-xs">
                      {localize('com_ui_tars_designer_flow_trigger_pending', {
                        triggers: flow.pendingTriggers.join(', '),
                      })}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  }
  return null;
}

const PANEL_CLASSES =
  'border-border-light bg-surface-secondary space-y-3 rounded-lg border px-3 py-2';

const isHeadline = (card: TTarsDesignerCard | undefined): card is TTarsDesignerCard =>
  card?.kind === 'proposal' || card?.kind === 'applied' || card?.kind === 'verification';

/** The reply's cards, newest of each kind: a revised proposal replaces the one before it. */
export function TarsDesignerCards({ attachments }: { attachments?: TAttachment[] }) {
  const localize = useLocalize();
  const cards = useMemo(() => {
    const latest = new Map<TTarsDesignerCard['kind'], TTarsDesignerCard>();
    for (const attachment of attachments ?? []) {
      const card =
        attachment.type === Tools.tars_trace ? attachment[Tools.tars_trace]?.designer : undefined;
      if (isHeadline(card)) {
        latest.set(card.kind, card);
      }
    }
    return [...latest.values()];
  }, [attachments]);
  if (cards.length === 0) {
    return null;
  }
  return (
    <div className="mb-2 space-y-2" data-testid="tars-designer-cards">
      {cards.map((card) => (
        <div key={card.kind} className={PANEL_CLASSES}>
          <CardBody card={card} localize={localize} />
        </div>
      ))}
    </div>
  );
}

const subtitleOf = (card: TTarsDesignerCard | undefined, localize: Localize): string | undefined =>
  card?.kind === 'catalog'
    ? localize('com_ui_tars_designer_catalog_summary', {
        knowledgeBases: card.knowledgeBases,
        databases: card.databases,
        tools: card.tools ?? 0,
        models: card.models,
      })
    : undefined;

export default function TarsDesignerCall({
  name,
  toolCallId,
  attachments,
  initialProgress = 0.1,
  isSubmitting,
  runStepStatus,
  runStepDurationMs,
}: {
  name: string;
  toolCallId?: string;
  attachments?: TAttachment[];
  initialProgress?: number;
  isSubmitting: boolean;
  runStepStatus?: PartMetadata['runStepStatus'];
  runStepDurationMs?: PartMetadata['runStepDurationMs'];
}) {
  const localize = useLocalize();
  const trace = useMemo(
    () =>
      attachments?.find(
        (attachment) =>
          attachment.type === Tools.tars_trace &&
          attachment[Tools.tars_trace]?.step != null &&
          (!toolCallId || !attachment.toolCallId || attachment.toolCallId === toolCallId),
      )?.[Tools.tars_trace],
    [attachments, toolCallId],
  );
  const card = trace?.designer;
  const settled = trace?.step != null;
  const hasError = runStepStatus === 'failed' || trace?.step?.ok === false;
  const displayProgress = useProgress(runStepStatus != null || settled ? 1 : initialProgress);
  const phase = resolveToolCallPhase({
    runStepStatus,
    displayProgress,
    reportedProgress: settled ? 1 : initialProgress,
    isSubmitting,
    hasError,
  });
  const label = localize(STEP_KEYS[tarsDesignerStepOf(name) ?? 'catalog']);
  const subtitle = subtitleOf(card, localize) ?? (hasError ? trace?.step?.summary : undefined);
  const hasBody = card?.kind === 'probe';

  return (
    <>
      <div
        className={TOOL_ROW_CLASSES}
        data-testid="tars-designer-call"
        data-tool-call-id={toolCallId}
      >
        <ProgressText
          phase={phase}
          inProgressText={label}
          finishedText={label}
          subtitle={subtitle}
          durationMs={runStepDurationMs}
          icon={
            <DraftingCompass
              className={cn(
                'text-text-secondary size-4 shrink-0',
                phase === 'running' && 'animate-pulse',
              )}
              aria-hidden="true"
            />
          }
          hasInput={false}
          isExpanded={false}
        />
      </div>
      {hasBody && (
        <div className={cn(toolPanelSpacingClassName, PANEL_CLASSES)}>
          <CardBody card={card} localize={localize} />
        </div>
      )}
    </>
  );
}
