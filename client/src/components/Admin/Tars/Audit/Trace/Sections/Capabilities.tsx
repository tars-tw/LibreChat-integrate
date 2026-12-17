import { useState } from 'react';
import { MCPIcon } from '@librechat/client';
import {
  Globe,
  Table2,
  Layers,
  Puzzle,
  Wrench,
  BookOpen,
  Database,
  Workflow,
  FileOutput,
  ChevronDown,
  FolderSearch,
  ChartColumn,
  WandSparkles,
  SquareChevronRight,
  MessageCircleQuestion,
} from 'lucide-react';
import type { TarsSwitchKind } from '../switches';
import type { TraceSummary } from '../summary';
import type { TurnToolKind } from '../turn';
import { Mono, Note, Names, TurnToolChip, CapabilityChip, useSeparators } from '../Parts';
import { tarsSwitchLabel, resolveTarsSwitches } from '../switches';
import { turnToolNames, TURN_TOOL_LABEL_KEYS } from '../turn';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** The icons of the chat's own tools menu. */
const TURN_TOOL_ICONS: Record<TurnToolKind, React.ElementType> = {
  web_search: Globe,
  sql_agent: Database,
  rag_agent: BookOpen,
  chart_agent: ChartColumn,
  file_agent: FileOutput,
  spreadsheet: Table2,
  execute_code: SquareChevronRight,
  file_search: FolderSearch,
  skills: WandSparkles,
  artifacts: Layers,
  plugin: Puzzle,
  workflow: Workflow,
  mcp: MCPIcon,
  other: Wrench,
};

const TARS_SWITCH_ICONS: Record<TarsSwitchKind, React.ElementType> = {
  database: Database,
  webSearch: Globe,
  knowledge: BookOpen,
  fileGenerate: FileOutput,
  suggested: MessageCircleQuestion,
  mcp: MCPIcon,
  langflow: Workflow,
};

/** Past this many, the tools the turn never used wait behind their count. */
const MAX_UNUSED_SHOWN = 3;

/** Which switches the turn ran with, each with what it reached. */
export default function TraceCapabilities({ summary }: { summary: TraceSummary }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-1.5">
      {summary.mirrored ? <TurnTools summary={summary} /> : <TarsSwitches summary={summary} />}
      <SystemVersion summary={summary} />
    </div>
  );
}

/** A LibreChat turn: only what it had on, as the chat's tools menu names it. */
function TurnTools({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);
  const { tools, recorded } = summary.turnTools;
  const unusedCount = tools.filter(({ use }) => use === 'unused').length;
  const folds = unusedCount > MAX_UNUSED_SHOWN;
  const shown = folds && !expanded ? tools.filter(({ use }) => use !== 'unused') : tools;

  return (
    <>
      {shown.map((tool) => (
        <TurnToolChip
          key={`${tool.kind}-${tool.use}`}
          icon={TURN_TOOL_ICONS[tool.kind]}
          label={localize(TURN_TOOL_LABEL_KEYS[tool.kind])}
          use={tool.use}
          note={
            tool.names.length > 0 && <Names names={turnToolNames(localize, summary.names, tool)} />
          }
        />
      ))}
      {folds && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="text-text-secondary hover:bg-surface-hover focus-visible:ring-ring-primary inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs focus-visible:ring-2 focus-visible:outline-none"
        >
          {localize('com_ui_tars_audit_trace_tools_unused_count', { count: unusedCount })}
          <ChevronDown
            className={cn('size-3.5 shrink-0 transition-transform', expanded && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      )}
      {!recorded && <Note>{localize('com_ui_tars_audit_trace_tools_unrecorded')}</Note>}
      {recorded && tools.length === 0 && (
        <Note>{localize('com_ui_tars_audit_trace_tools_none')}</Note>
      )}
    </>
  );
}

/** The pwc_tars version that ran it. */
function SystemVersion({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const version = summary.requestRow?.payload?.system_version;

  return version ? (
    <span className="text-text-tertiary ml-auto text-xs">
      {localize('com_ui_tars_audit_trace_system_version')} <Mono>{version}</Mono>
    </span>
  ) : null;
}

/** pwc_tars's own chat: every switch it has, green only once the run used it. */
function TarsSwitches({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const { SEP } = useSeparators();

  return (
    <>
      {resolveTarsSwitches(summary).map(({ kind, on, use, names }) => {
        const label = tarsSwitchLabel(localize, kind);
        return on ? (
          <TurnToolChip
            key={kind}
            icon={TARS_SWITCH_ICONS[kind]}
            label={label}
            use={use}
            note={names.join(SEP)}
          />
        ) : (
          <CapabilityChip key={kind} icon={TARS_SWITCH_ICONS[kind]} label={label} active={on} />
        );
      })}
    </>
  );
}
