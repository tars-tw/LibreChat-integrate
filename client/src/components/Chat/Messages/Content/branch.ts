import { useCallback, useContext } from 'react';
import { useSetRecoilState } from 'recoil';
import { isEphemeralAgentId, parseEphemeralAgentId } from 'librechat-data-provider';
import type { TModelSpec, TEndpointsConfig } from 'librechat-data-provider';
import type { UseColumnBranch } from '@librechat/chat/components';
import type { ConvoGenerator } from '~/common';
import { useBranchMessageMutation, useGetEndpointsQuery } from '~/data-provider';
import useGetConversation from '~/hooks/Conversations/useGetConversation';
import { getConvoSwitchLogic, switchesInPlace } from '~/utils';
import useSelectMention from '~/hooks/Input/useSelectMention';
import { ChatContext } from '~/Providers/ChatContext';
import store from '~/store';

const noModelSpecs: TModelSpec[] = [];
const noEndpoints: TEndpointsConfig = {};
const noNewConversation: ConvoGenerator = () => undefined;

/**
 * Carries on the chat with the model of the column a branch was taken from, alone. The model
 * picker's own switch moves the open conversation onto that model in place (never into a new
 * chat, whatever the Modular Chat preference), and the compared model is dropped as its close
 * button drops it, so the next turn is no longer sent to both. A saved agent's column, a pane
 * other than the main chat's, or a chat that cannot switch in place keeps its setup.
 */
function useContinueWithColumn(): (agentId: string) => void {
  const chat = useContext(ChatContext);
  const getConversation = useGetConversation(0);
  const { data: endpointsConfig = noEndpoints } = useGetEndpointsQuery();
  const setAddedConvo = useSetRecoilState(store.conversationByIndex(1));
  const { onSelectEndpoint } = useSelectMention({
    modelSpecs: noModelSpecs,
    modularChat: true,
    returnHandlers: true,
    endpointsConfig,
    getConversation,
    newConversation: chat?.newConversation ?? noNewConversation,
  });

  return useCallback(
    (agentId: string) => {
      const column = isEphemeralAgentId(agentId) ? parseEphemeralAgentId(agentId) : undefined;
      const conversation = getConversation();
      if (!column || chat?.index !== 0 || !conversation) {
        return;
      }
      const sameModel =
        conversation.endpoint === column.endpoint && conversation.model === column.model;
      if (!sameModel) {
        const logic = getConvoSwitchLogic({
          newEndpoint: column.endpoint,
          modularChat: true,
          conversation,
          endpointsConfig,
        });
        if (!switchesInPlace(logic)) {
          return;
        }
        onSelectEndpoint?.(column.endpoint, { model: column.model });
      }
      setAddedConvo(null);
    },
    [chat, endpointsConfig, getConversation, onSelectEndpoint, setAddedConvo],
  );
}

/**
 * Branches the conversation from one agent's column through this app's server, then carries on
 * the chat with that column's model alone. Both run from the mutation's own callbacks, since the
 * new branch can replace the column, and its button, before a per-call callback would fire.
 */
export const useColumnBranch: UseColumnBranch = (conversationId, outcome) => {
  const continueWithColumn = useContinueWithColumn();
  const { mutate, isLoading } = useBranchMessageMutation(conversationId, {
    onError: outcome.onError,
    onSuccess: (_message, { agentId }) => {
      outcome.onSuccess();
      continueWithColumn(agentId);
    },
  });
  return { branch: mutate, pending: isLoading };
};
