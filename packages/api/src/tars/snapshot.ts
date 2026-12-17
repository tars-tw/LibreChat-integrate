import { createHash } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { SkillsScope, TARS_TOOL_SWITCHES, resolveAgentSkillsScope } from 'librechat-data-provider';
import type {
  GraphEdge,
  TTarsTraceAgent,
  AgentSubagentsConfig,
  AgentInstructionsPrompt,
  TTarsAgentKnowledgeBases,
} from 'librechat-data-provider';

/** The settings of a saved agent the audit report shows, as one version of it holds them. */
export interface TarsAgentSettings {
  description?: string | null;
  instructions?: string | null;
  /** A linked prompt; the run then uses its text and ignores `instructions`. */
  instructionsPrompt?: AgentInstructionsPrompt | null;
  provider?: string | null;
  model?: string | null;
  recursion_limit?: number | null;
  skills?: string[] | null;
  skills_enabled?: boolean | null;
  skills_scope?: SkillsScope | null;
  tools?: string[] | null;
  tars_knowledge_bases?: TTarsAgentKnowledgeBases | null;
  edges?: GraphEdge[] | null;
  subagents?: AgentSubagentsConfig | null;
  updatedAt?: Date | string | null;
}

/** A saved agent with its version history, oldest first. */
export interface TarsAgentHistory extends TarsAgentSettings {
  id: string;
  versions?: TarsAgentSettings[] | null;
}

const SETTING_FIELDS = [
  'description',
  'instructions',
  'instructionsPrompt',
  'provider',
  'model',
  'recursion_limit',
  'skills',
  'skills_enabled',
  'skills_scope',
  'tools',
  'tars_knowledge_bases',
  'edges',
  'subagents',
  'updatedAt',
] as const;

/** The fields to read for {@link TarsAgentSettings}, without the version history. */
export const TARS_AGENT_SETTING_FIELDS: string = ['id', ...SETTING_FIELDS].join(' ');

/** Reads one agent by id (`getAgent` of data-schemas). */
export type TarsAgentReader = (
  filter: { id: string },
  projection: string,
) => Promise<TarsAgentSettings | null>;

/** The fields to read for {@link TarsAgentHistory}; a version's avatar, tool options and the like are left out. */
export const TARS_AGENT_HISTORY_FIELDS: string = [
  'id',
  ...SETTING_FIELDS,
  ...SETTING_FIELDS.map((field) => `versions.${field}`),
].join(' ');

const timeOf = (value: Date | string | null | undefined): number =>
  value == null ? Number.NaN : new Date(value).getTime();

const isUnset = (value: unknown): boolean =>
  value == null || value === '' || (Array.isArray(value) && value.length === 0);

/** Plain data with its keys in order and nothing unset, so equal settings read the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value == null || typeof value !== 'object') {
    return value;
  }
  return Object.entries(value)
    .map(([key, entry]) => [key, canonical(entry)] as const)
    .filter(([, entry]) => !isUnset(entry))
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * A digest of an agent's settings, the same for every version that holds them; when each was
 * saved does not count. LibreChat's versions have no id, and a restore saves none, so this is
 * what ties a turn to the version it ran.
 */
export function tarsAgentFingerprint(settings: TarsAgentSettings): string {
  const { updatedAt: _updatedAt, ...held } = Object.fromEntries(
    SETTING_FIELDS.map((field) => [field, settings[field]]),
  );
  /** Through JSON first, so a stored id or date reads as its text. */
  const plain: unknown = JSON.parse(JSON.stringify(held));
  return createHash('sha256')
    .update(JSON.stringify(canonical(plain)))
    .digest('hex');
}

/**
 * The fingerprint of the settings a finished turn ran with. Undefined when the agent was saved
 * after the turn began, since what is stored may no longer be what ran, or could not be read.
 */
export async function readTarsAgentFingerprint(
  agentId: string | null | undefined,
  startedAt: number | undefined,
  getAgent: TarsAgentReader | undefined,
): Promise<string | undefined> {
  if (!agentId || startedAt == null || !getAgent) {
    return undefined;
  }
  try {
    const agent = await getAgent({ id: agentId }, TARS_AGENT_SETTING_FIELDS);
    return agent && timeOf(agent.updatedAt) <= startedAt ? tarsAgentFingerprint(agent) : undefined;
  } catch (error) {
    logger.warn('[tars-audit] Could not read the settings of the agent a turn ran', error);
    return undefined;
  }
}

/** An agent's settings as found for a turn. */
export interface TarsAgentSettingsFound {
  settings: TarsAgentSettings;
  /** False when nothing in the history is known to be what ran and the current settings stand in. */
  atRun: boolean;
  changedSince: boolean;
  /** The number LibreChat's version history shows; null unless the fingerprint matched a version. */
  version: number | null;
}

/**
 * The agent's settings when a turn ran. With the fingerprint recorded with the turn, the last
 * version saved by then that matches it, whatever was restored in between. An older turn has
 * none and goes by time alone: the current settings when nothing changed since, else the last
 * version saved by then. That is wrong between a restore and the next edit, so it gets no number.
 */
export function tarsAgentSettingsAt(
  agent: TarsAgentHistory,
  ranAt: string | null | undefined,
  fingerprint?: string | null,
): TarsAgentSettingsFound {
  const ran = timeOf(ranAt);
  const versions = agent.versions ?? [];
  const current = tarsAgentFingerprint(agent);
  const lastVersion = (holds: (version: TarsAgentSettings) => boolean): number => {
    for (let index = versions.length - 1; index >= 0; index--) {
      const version = versions[index];
      if (version && timeOf(version.updatedAt) <= ran && holds(version)) {
        return index;
      }
    }
    return -1;
  };
  /** Time alone is a guess, so only a fingerprint match is given a number. */
  const numberOf = (index: number): number | null => (fingerprint && index >= 0 ? index + 1 : null);
  const unchanged = timeOf(agent.updatedAt) <= ran;

  if (fingerprint ? fingerprint === current : unchanged) {
    const index = lastVersion((version) => tarsAgentFingerprint(version) === current);
    /** Saved again since with nothing changed: the version says when these settings were made. */
    const settings = unchanged || index < 0 ? agent : versions[index];
    return { settings, atRun: true, changedSince: false, version: numberOf(index) };
  }
  const index = lastVersion(
    (version) => !fingerprint || tarsAgentFingerprint(version) === fingerprint,
  );
  if (index < 0) {
    return { settings: agent, atRun: false, changedSince: false, version: null };
  }
  const settings = versions[index];
  return {
    settings,
    atRun: true,
    changedSince: tarsAgentFingerprint(settings) !== current,
    version: numberOf(index),
  };
}

const listOf = <T>(value: T | T[] | null | undefined): T[] => {
  if (value == null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

/** The agents these settings hand the conversation to, or may start as subagents. */
export function tarsLinkedAgentIds(
  agentId: string,
  { edges, subagents }: TarsAgentSettings,
): { handoffs: string[]; subagents: string[] } {
  const handoffs = listOf(edges)
    .filter((edge) => edge.edgeType !== 'direct' && listOf(edge.from).includes(agentId))
    .flatMap((edge) => listOf(edge.to));
  return {
    handoffs: [...new Set(handoffs)],
    subagents: subagents?.enabled === true ? [...new Set(listOf(subagents.agent_ids))] : [],
  };
}

/** The skills these settings pick, by id; none unless the agent is limited to a selection. */
export function tarsPickedSkillIds({
  skills,
  skills_enabled,
  skills_scope,
}: TarsAgentSettings): string[] {
  const scope = resolveAgentSkillsScope(
    skills ?? undefined,
    skills_enabled ?? undefined,
    skills_scope ?? undefined,
  );
  return scope === SkillsScope.selected ? listOf(skills) : [];
}

/**
 * The settings as the audit report shows them. The instructions are left out: they only go
 * into the fingerprint, and the version number says where to read them.
 */
export function toTarsTraceAgent(
  agentId: string,
  { settings, atRun, changedSince, version }: TarsAgentSettingsFound,
  names: Record<'agents' | 'skills' | 'knowledgeBases', ReadonlyMap<string, string>>,
): TTarsTraceAgent {
  const linked = tarsLinkedAgentIds(agentId, settings);
  const agentNames = (ids: string[]) => ids.map((id) => names.agents.get(id) ?? id);
  const knowledgeBases = TARS_TOOL_SWITCHES.flatMap((id) => {
    const picks = listOf(settings.tars_knowledge_bases?.[id]);
    return picks.length
      ? [{ switch: id, names: picks.map((pick) => names.knowledgeBases.get(pick) ?? pick) }]
      : [];
  });
  const updatedAt = timeOf(settings.updatedAt);
  return {
    at_run: atRun,
    changed_since: changedSince,
    version,
    updated_at: Number.isNaN(updatedAt) ? null : new Date(updatedAt).toISOString(),
    description: settings.description?.trim() || null,
    provider: settings.provider ?? null,
    model: settings.model ?? null,
    recursion_limit: settings.recursion_limit ?? null,
    skills_scope: resolveAgentSkillsScope(
      settings.skills ?? undefined,
      settings.skills_enabled ?? undefined,
      settings.skills_scope ?? undefined,
    ),
    skills: tarsPickedSkillIds(settings).map((id) => names.skills.get(id) ?? id),
    tools: listOf(settings.tools),
    knowledge_bases: knowledgeBases,
    handoffs: agentNames(linked.handoffs),
    subagents: agentNames(linked.subagents),
  };
}
