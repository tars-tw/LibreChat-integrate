import { Bot } from 'lucide-react';
import type { TraceSummary } from '../summary';
import {
  agentToolRows,
  agentSettingRows,
  agentVersionNote,
  agentVersionLabel,
  TURN_TOOL_LABEL_KEYS,
} from '../turn';
import { IdText, Row, Note, Names, Group, Section, useSeparators } from '../Parts';
import { fmtTimestamp } from '../time';
import { useLocalize } from '~/hooks';
import ModelPath from '../ModelPath';

/** The saved agent's settings when the turn ran, from its version history. */
export default function TraceAgent({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const { SEP } = useSeparators();
  const { agent } = summary;
  if (!agent) {
    return null;
  }
  const note = agentVersionNote(agent);
  const version = agentVersionLabel(localize, agent);
  const toolRows = agentToolRows(localize, agent, summary.names);

  return (
    <Section icon={Bot} title={localize('com_ui_tars_audit_trace_agent_settings')}>
      <div className="space-y-1">
        {version && (
          <Row label={localize('com_ui_agent_version')}>
            {version} {note && <Note>{localize(note)}</Note>}
          </Row>
        )}
        <Row label={localize('com_ui_tars_audit_trace_agent_updated_at')}>
          {fmtTimestamp(agent.updated_at)} {!version && note && <Note>{localize(note)}</Note>}
        </Row>
        {agentSettingRows(localize, agent, SEP).map(({ label, value, isModel }) => (
          <Row key={label} label={label}>
            {isModel ? (
              <ModelPath provider={agent.provider} model={agent.model} />
            ) : (
              <IdText>{value}</IdText>
            )}
          </Row>
        ))}
      </div>
      {toolRows.length > 0 && (
        <Group label={localize('com_ui_tools')}>
          {toolRows.map(({ server, label, tools }) => (
            <Row key={server ?? ''} label={<IdText>{label}</IdText>}>
              <Names names={tools} />
            </Row>
          ))}
        </Group>
      )}
      {agent.knowledge_bases.length > 0 && (
        <Group label={localize('com_ui_tars_audit_trace_agent_knowledge')}>
          {agent.knowledge_bases.map(({ switch: id, names }) => (
            <Row key={id} label={localize(TURN_TOOL_LABEL_KEYS[id])}>
              <IdText>{names.join(SEP)}</IdText>
            </Row>
          ))}
        </Group>
      )}
    </Section>
  );
}
