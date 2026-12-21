import { isAgentsEndpoint, isEphemeralAgentId } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { MentionOption } from '~/common';

/** The saved agent a chat on `endpoint` runs, or `null` for a model chat (通用腦). */
export function savedAgentOf(endpoint?: string | null, agentId?: string | null): string | null {
  return isAgentsEndpoint(endpoint) && agentId != null && !isEphemeralAgentId(agentId)
    ? agentId
    : null;
}

/**
 * Whether switching `conversation` to `endpoint` leaves it on the saved agent it runs. A pick
 * that changes it, in either direction (通用腦 to an agent, an agent to 通用腦, one agent to
 * another), starts another conversation rather than carrying the open one over, as leaving an
 * agent from the brain menu always has. With no agent picked, the agents endpoint keeps the
 * conversation's own, as `getConvoSwitchLogic` does.
 */
export function keepsSavedAgent(
  conversation: Pick<TConversation, 'endpoint' | 'agent_id'> | null | undefined,
  endpoint: string,
  agentId?: string | null,
): boolean {
  const current = savedAgentOf(conversation?.endpoint, conversation?.agent_id);
  const next = savedAgentOf(endpoint, agentId || conversation?.agent_id);
  return current === next;
}

/** The agent an @ mention picks, as `useSelectMention` hands it on. */
export const mentionAgentId = (option: MentionOption): string | undefined =>
  isAgentsEndpoint(option.type) ? option.value : undefined;
