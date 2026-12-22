import { useCallback } from 'react';
import { useStore } from 'jotai';
import { QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import { getBranchSiblingIndexesForTarget } from '@librechat/chat';
import type { TMessage } from 'librechat-data-provider';
import { siblingIdxFamily, siblingKey } from '~/components/Chat/Messages/Thread/state';
import useDrawerViewport from '~/hooks/Nav/useDrawerViewport';
import useSidebarToggle from '~/hooks/Nav/useSidebarToggle';
import visitMessage from './visit';

/** Takes the reader to a message of the open chat: shows the branch it is on, closes the sidebar
 *  where that covers the chat, then goes to it. */
export default function useVisit(chatId: string | undefined): (messageId: string) => void {
  const store = useStore();
  const queryClient = useQueryClient();
  const coversChat = useDrawerViewport();
  const { setSidebarOpen } = useSidebarToggle();
  return useCallback(
    (messageId) => {
      const messages = queryClient.getQueryData<TMessage[]>([QueryKeys.messages, chatId]);
      const branches = getBranchSiblingIndexesForTarget(messages, messageId, chatId);
      for (const { parentMessageId, siblingIdx } of branches) {
        store.set(siblingIdxFamily(siblingKey(parentMessageId)), siblingIdx);
      }
      if (coversChat) {
        setSidebarOpen(false, () => void visitMessage(messageId));
        return;
      }
      void visitMessage(messageId);
    },
    [store, chatId, coversChat, queryClient, setSidebarOpen],
  );
}
