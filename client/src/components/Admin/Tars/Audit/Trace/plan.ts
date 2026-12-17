import { Constants, EModelEndpoint, ReasoningEffort } from 'librechat-data-provider';
import type { ReplayPlan } from '~/components/Tars/Replay/state';
import type { TraceSummary } from './summary';
import { savedAgentIdOf, serverLabel } from './turn';
import { historyContentText } from './layout';
import { stringList } from './values';

const EFFORTS: ReadonlySet<string> = new Set(Object.values(ReasoningEffort).filter(Boolean));

/** The reasoning level under the name the endpoint's settings use; none when nobody picked one. */
function reasoningSetting(
  endpoint: string,
  effort: string | null | undefined,
): ReplayPlan['settings'] {
  if (!effort || !EFFORTS.has(effort)) {
    return {};
  }
  if (endpoint === EModelEndpoint.google) {
    return { thinkingLevel: effort };
  }
  return endpoint === EModelEndpoint.anthropic ? { effort } : { reasoning_effort: effort };
}

function chatSettings(
  summary: TraceSummary,
  agentId: string | null,
): ReplayPlan['settings'] | null {
  if (agentId) {
    return { endpoint: EModelEndpoint.agents, agent_id: agentId };
  }
  const endpoint = summary.requestRow?.payload?.endpoint;
  const model = summary.provenanceRow?.payload?.model_name ?? summary.message.model_name;
  return endpoint && model
    ? { endpoint, model, ...reasoningSetting(endpoint, summary.rawPayload.reasoning_effort) }
    : null;
}

function agentDrift(agent: TraceSummary['agent']): ReplayPlan['agentDrift'] {
  if (!agent?.at_run) {
    return 'unknown';
  }
  return agent.changed_since ? 'changed' : null;
}

const hasFiles = ({ rawPayload, longTermRow, provenanceRow }: TraceSummary): boolean =>
  (rawPayload.upload_files?.length ?? 0) > 0 ||
  (longTermRow?.payload?.documents?.length ?? 0) > 0 ||
  (provenanceRow?.payload?.data_files?.length ?? 0) > 0;

const SAMPLING_KEYS = [
  'temperature',
  'topP',
  'top_p',
  'topK',
  'top_k',
  'frequencyPenalty',
  'frequency_penalty',
  'presencePenalty',
  'presence_penalty',
];
const OUTPUT_LIMIT_KEYS = [
  'maxTokens',
  'max_tokens',
  'max_completion_tokens',
  'maxOutputTokens',
  'max_output_tokens',
];
/** LibreChat fills in the output limit for these, so theirs does not say that somebody set one. */
const FILLED_LIMIT_ENDPOINTS: ReadonlySet<string> = new Set([
  EModelEndpoint.google,
  EModelEndpoint.anthropic,
]);

/** A saved agent brings its own parameters; a chat's are recorded only when somebody set them. */
function leftOut(
  { requestRow, provenanceRow }: TraceSummary,
  agentId: string | null,
): ReplayPlan['leftOut'] {
  if (agentId != null) {
    return [];
  }
  const { temperature, model_kwargs: sent } = provenanceRow?.payload ?? {};
  const keys = FILLED_LIMIT_ENDPOINTS.has(requestRow?.payload?.endpoint ?? '')
    ? SAMPLING_KEYS
    : [...SAMPLING_KEYS, ...OUTPUT_LIMIT_KEYS];
  return temperature != null || keys.some((key) => sent?.[key] != null) ? ['parameters'] : [];
}

/** Only user and assistant text turns are kept; system/tool rows cannot be re-imported as chat history. */
function earlierMessages({ conversationHistory }: TraceSummary): ReplayPlan['history'] {
  if (!Array.isArray(conversationHistory)) {
    return [];
  }
  return conversationHistory.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') {
      return [];
    }
    const { role, content } = entry;
    const text = historyContentText(content).trim();
    return text && (role === 'user' || role === 'assistant') ? [{ role, text }] : [];
  });
}

function recalledMemory({ memoryRow }: TraceSummary): ReplayPlan['memory'] {
  const records = memoryRow?.payload?.records;
  if (!Array.isArray(records)) {
    return [];
  }
  return records.flatMap((record) => {
    if (!record || typeof record !== 'object' || typeof record.content !== 'string') {
      return [];
    }
    return record.content.trim()
      ? [{ memory_type: record.memory_type ?? null, content: record.content }]
      : [];
  });
}

/** The skills the user picked for the turn; quotes and the reasoning pick are not in the trace. */
const pickedSkills = ({ provenanceRow }: TraceSummary): string[] =>
  (provenanceRow?.payload?.applied_skills ?? []).flatMap((skill) =>
    skill?.trigger === 'manual' && skill.name ? [skill.name] : [],
  );

/**
 * What a new chat needs to run this turn again; null when it cannot: pwc_tars's own chat has other
 * switches, a deleted agent is gone, and a trace cut short may not say what was on.
 */
export function replayPlanOf(summary: TraceSummary): ReplayPlan | null {
  const { requestRow, rawPayload, names, queryText } = summary;
  const agentId = savedAgentIdOf(requestRow);
  const settings = chatSettings(summary, agentId);
  const recorded = agentId != null || rawPayload.ephemeral_agent != null;
  if (!summary.mirrored || !settings || !recorded || !queryText?.trim()) {
    return null;
  }
  if (agentId != null && names?.agent === null) {
    return null;
  }

  const switches = rawPayload.ephemeral_agent;
  const boundServers = summary.turnTools.tools
    .filter(({ kind }) => kind === 'mcp' || kind === 'workflow')
    .flatMap((tool) => tool.names);
  const servers = (agentId ? boundServers : stringList(switches?.mcp)).filter(
    (name) => name !== Constants.mcp_clear,
  );
  const baseIds = stringList(requestRow?.payload?.knowledge_base_ids);
  const baseNames = stringList(requestRow?.payload?.knowledge_base_names);
  return {
    messageId: summary.message.id,
    settings,
    prompt: queryText,
    picks: { quotes: [], manualSkills: pickedSkills(summary), reasoning: null },
    /** The server list is spelled out, so the reader's own last choice does not stand in for it. */
    switches: agentId ? null : { ...switches, mcp: servers },
    ragSelection: (agentId && switches?.tars_rag_selection) || null,
    servers: [...new Set(servers)].map((id) => ({ id, name: serverLabel(names, id) })),
    knowledgeBases: agentId
      ? baseIds.map((id, index) => ({ id, name: baseNames[index] ?? id }))
      : [],
    agentDrift: agentId ? agentDrift(summary.agent) : null,
    history: earlierMessages(summary),
    memory: recalledMemory(summary),
    leftOut: leftOut(summary, agentId),
    hasFiles: hasFiles(summary),
  };
}
