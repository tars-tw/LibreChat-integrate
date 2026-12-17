import { useEffect, useRef } from 'react';
import { useStore } from 'jotai';
import {
  getReasoningStateKey,
  pendingQuotesByConvoId,
  pendingManualSkillsByConvoId,
  pendingReasoningOverrideFamily,
} from '@librechat/chat/react';
import type { TConversation } from 'librechat-data-provider';
import type { createStore } from 'jotai';
import type { ReplayPlan } from './state';
import { useGetAgentByIdQuery } from '~/data-provider';
import { useAgentsMapContext } from '~/Providers';

/** The composer a replay opens in: the chat's own, not a comparison's second column. */
const COMPOSER_INDEX = 0;

/** Takes a replay's picks out of a composer the reader left without sending. */
export function dropPicks(store: ReturnType<typeof createStore>, conversationId: string): void {
  store.set(pendingQuotesByConvoId(conversationId), []);
  store.set(pendingManualSkillsByConvoId(conversationId), []);
  const key = getReasoningStateKey(conversationId, COMPOSER_INDEX);
  store.set(pendingReasoningOverrideFamily(key), undefined);
}

/**
 * Puts what the replayed question was sent with into the composer, once: its quotes and skills at
 * once, its reasoning level when the composer knows which model it is for. A level set before then
 * is cleared as belonging to the model the chat is switching away from.
 */
export default function usePicks(
  plan: ReplayPlan | null,
  conversationId: string,
  conversation: TConversation | null,
): void {
  const store = useStore();
  const agentsMap = useAgentsMapContext();
  const agentId = plan?.settings.agent_id;
  const { data: agent } = useGetAgentByIdQuery(agentId);
  const staged = useRef<string | null>(null);
  const leveled = useRef<string | null>(null);

  const settled = agentId
    ? conversation?.agent_id === agentId && (agent ?? agentsMap?.[agentId]) != null
    : conversation?.endpoint === plan?.settings.endpoint &&
      conversation?.model === plan?.settings.model;

  useEffect(() => {
    if (!plan || staged.current === plan.messageId) {
      return;
    }
    staged.current = plan.messageId;
    const { quotes, manualSkills } = plan.picks;
    if (quotes.length > 0) {
      store.set(pendingQuotesByConvoId(conversationId), quotes);
    }
    if (manualSkills.length > 0) {
      store.set(pendingManualSkillsByConvoId(conversationId), manualSkills);
    }
  }, [plan, conversationId, store]);

  useEffect(() => {
    if (!plan?.picks.reasoning || !settled || leveled.current === plan.messageId) {
      return;
    }
    leveled.current = plan.messageId;
    const key = getReasoningStateKey(conversationId, COMPOSER_INDEX);
    store.set(pendingReasoningOverrideFamily(key), plan.picks.reasoning);
  }, [plan, settled, conversationId, store]);
}
