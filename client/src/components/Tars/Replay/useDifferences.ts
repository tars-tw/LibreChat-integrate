import { TARS_MCP_SERVER_PREFIX } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { ReplayPlan } from './state';
import { useMCPServersQuery, useTarsChatKnowledgeBasesQuery } from '~/data-provider';
import useMissingSkills from './useMissingSkills';
import { useLocalize } from '~/hooks';

const DRIFT_KEYS: Record<NonNullable<ReplayPlan['agentDrift']>, TranslationKeys> = {
  changed: 'com_ui_tars_replay_agent_changed',
  unknown: 'com_ui_tars_replay_agent_unknown',
};

/** What will not be as it was for this reader: a changed agent, servers, knowledge bases or skills they lack. */
export default function useDifferences(plan: ReplayPlan): string[] {
  const localize = useLocalize();
  const separator = localize('com_ui_tars_audit_trace_list_separator');
  const { data: servers } = useMCPServersQuery({ enabled: plan.servers.length > 0 });
  const { data: chatList } = useTarsChatKnowledgeBasesQuery({
    enabled: plan.knowledgeBases.length > 0,
  });

  /** A saved agent's Workflow servers are left out of this list even where the agent may use them. */
  const missingServers = servers
    ? plan.servers.filter(
        ({ id }) =>
          !(id in servers) && (plan.switches != null || id.startsWith(TARS_MCP_SERVER_PREFIX)),
      )
    : [];
  const missingBases = chatList
    ? plan.knowledgeBases.filter(({ id }) => !chatList.some((base) => base.id === id))
    : [];
  const missingSkills = useMissingSkills(plan.picks.manualSkills);
  const names = (items: { name: string }[]) => items.map(({ name }) => name).join(separator);

  const driftKey = plan.agentDrift ? DRIFT_KEYS[plan.agentDrift] : undefined;

  return [
    driftKey && localize(driftKey),
    missingServers.length > 0 &&
      localize('com_ui_tars_replay_missing_servers', { names: names(missingServers) }),
    missingBases.length > 0 &&
      localize('com_ui_tars_replay_missing_knowledge', { names: names(missingBases) }),
    missingSkills.length > 0 &&
      localize('com_ui_tars_replay_missing_skills', { names: missingSkills.join(separator) }),
  ].filter((line): line is string => typeof line === 'string');
}
