import { useCallback, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { hasConcreteConversationId } from '@librechat/chat';
import { useOpenConversation } from '~/hooks/Conversations/useOpenConversationId';
import store from '~/store';

/** Whose files the panel lists: the open chat's, or every file. */
export type FilesScope = 'chat' | 'all';

/**
 * Every file by default, since a file attached here often comes from another chat; the open
 * chat's own once the reader asks for them. The choice ends when another chat opens and when the
 * panel does, by its icon or with the sidebar, so each opening starts from every file.
 */
export default function useScope(): {
  /** The saved chat on screen, absent on a new chat and away from chats. */
  chatId: string | undefined;
  scope: FilesScope;
  setScope: (scope: FilesScope) => void;
} {
  const openId = useOpenConversation();
  const chatId = hasConcreteConversationId(openId) ? openId : undefined;
  const [narrowedTo, setNarrowedTo] = useState<string>();
  if (narrowedTo != null && narrowedTo !== chatId) {
    setNarrowedTo(undefined);
  }

  /** A collapsed sidebar keeps its panel mounted. The list changes on the way back in, not while
   *  it is still sliding out of view. */
  const isExpanded = useRecoilValue<boolean>(store.sidebarExpanded);
  const [wasExpanded, setWasExpanded] = useState(isExpanded);
  if (wasExpanded !== isExpanded) {
    setWasExpanded(isExpanded);
    if (isExpanded) {
      setNarrowedTo(undefined);
    }
  }

  const setScope = useCallback(
    (scope: FilesScope) => setNarrowedTo(scope === 'chat' ? chatId : undefined),
    [chatId],
  );

  return { chatId, scope: chatId != null && narrowedTo === chatId ? 'chat' : 'all', setScope };
}
