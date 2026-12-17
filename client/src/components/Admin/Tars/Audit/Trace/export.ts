import type { TTarsMessageTrace } from 'librechat-data-provider';
import type { TraceSummary } from './summary';
import type { ToolUse } from './outcome';
import { resolveTarsSwitches } from './switches';
import { summarizeTrace } from './summary';
import { outcomeTone } from './outcome';

/** Raised when a field changes meaning or goes away, so a script can tell files apart. */
export const TRACE_EXPORT_VERSION = 1;

type ExportedTool = { kind: string; status: ToolUse; names: string[] };

/** What the panel works out from the trace; its keys and values never follow the UI language. */
export type TraceExportSummary = {
  source: 'librechat' | 'tars';
  outcome: 'completed' | 'failed' | 'stopped';
  finish_reason: string | null;
  sent_at: string | null;
  /** Null when the trace cannot say which tools were on. */
  tools: ExportedTool[] | null;
  tool_calls: { total: number; success: number; failed: number; cancelled: number };
  /** `reasoning` is the part of `output` spent thinking; null when no provider said. */
  tokens: { input: number; output: number; reasoning: number | null; estimated: boolean };
  timing_ms: { total: number; model: number; tools: number; other: number };
  tokens_per_second: { prompt: number | null; generation: number | null };
};

export type TraceExport = {
  format: 'tars-message-trace';
  format_version: number;
  exported_at: string;
  /** Null when the trace is too damaged to summarize; the records below are still whole. */
  summary: TraceExportSummary | null;
} & TTarsMessageTrace;

const OUTCOMES = { good: 'completed', bad: 'failed', warn: 'stopped', neutral: 'stopped' } as const;

const toExportedTool = ({ kind, use, names }: { kind: string; use: ToolUse; names: string[] }) => ({
  kind,
  status: use,
  names,
});

/** The tools that were on; null when the trace does not say. */
function exportedTools(summary: TraceSummary): ExportedTool[] | null {
  if (!summary.mirrored) {
    return resolveTarsSwitches(summary)
      .filter(({ on }) => on)
      .map(toExportedTool);
  }
  const { tools, recorded } = summary.turnTools;
  return recorded || tools.length > 0 ? tools.map(toExportedTool) : null;
}

function toExportSummary(s: TraceSummary): TraceExportSummary {
  return {
    source: s.mirrored ? 'librechat' : 'tars',
    outcome: OUTCOMES[outcomeTone(s.statusCode, s.isAborted)],
    finish_reason: s.finishReason,
    sent_at: s.sentAt ?? null,
    tools: exportedTools(s),
    tool_calls: {
      total: s.toolCallTotal,
      success: s.toolSuccessCount,
      failed: s.toolFailDisplayCount,
      cancelled: s.toolCancelledCount,
    },
    tokens: {
      input: s.totalIn,
      output: s.totalOut,
      reasoning: s.totalReasoning || null,
      estimated: s.usageEstimated,
    },
    timing_ms: {
      total: s.totalDurationMs,
      model: s.modelDurationMs,
      tools: s.toolWaitDurationMs,
      other: s.otherWaitMs,
    },
    tokens_per_second: { prompt: s.promptTps, generation: s.tps },
  };
}

/** A trace the panel cannot read is the one most worth exporting, so only its summary is given up. */
function summaryOf(data: TTarsMessageTrace): TraceExportSummary | null {
  try {
    return toExportSummary(summarizeTrace(data));
  } catch (error) {
    console.error('[TraceExport] Could not summarize the trace', error);
    return null;
  }
}

/** One message's trace as a file for scripts and bug reports: the records as served, plus the summary. */
export const buildTraceExport = (data: TTarsMessageTrace): TraceExport => ({
  format: 'tars-message-trace',
  format_version: TRACE_EXPORT_VERSION,
  exported_at: new Date().toISOString(),
  summary: summaryOf(data),
  ...data,
});
