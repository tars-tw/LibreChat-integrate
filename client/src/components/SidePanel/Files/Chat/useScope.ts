import { useCallback, useState } from 'react';
import { atom, useAtom, useAtomValue } from 'jotai';
import { useIsSubmitting } from '@librechat/chat/react';
import { hasConcreteConversationId } from '@librechat/chat';
import { useOpenConversation } from '~/hooks/Conversations/useOpenConversationId';
import { navigationGenerationAtom } from '~/store/navigation';

/** Whose files the panel lists: the open chat's, or every file. */
export type FilesScope = 'chat' | 'all';

/**
 * The chat the reader switched to every file in, and the visit they did it on. Held outside the
 * panel, which unmounts whenever another sidebar panel opens, and tied to the visit so that
 * opening any chat starts from that chat's own files again.
 */
const everyFileAtom = atom<{ chatId: string; visit: number } | null>(null);

/**
 * The open chat's files by default; every file while no saved chat is open, or once the reader
 * asks for them.
 */
export default function useScope(): {
  /** The saved chat on screen, absent on a new chat and away from chats. */
  chatId: string | undefined;
  scope: FilesScope;
  setScope: (scope: FilesScope) => void;
} {
  const openId = useOpenConversation();
  const chatId = hasConcreteConversationId(openId) ? openId : undefined;
  const isSending = useIsSubmitting(0);
  const visit = useAtomValue(navigationGenerationAtom);
  const [everyFile, setEveryFile] = useAtom(everyFileAtom);

  /** A new chat gets its id from its first message. The reader may still be picking from the
   *  list it was sent under, so that list stays until the panel closes or another chat opens. */
  const [shown, setShown] = useState({ chatId, startedHere: false });
  if (shown.chatId !== chatId) {
    setShown({ chatId, startedHere: shown.chatId == null && isSending });
  }

  const asked = everyFile?.chatId === chatId && everyFile?.visit === visit;
  const setScope = useCallback(
    (scope: FilesScope) => {
      if (chatId == null) {
        return;
      }
      setShown({ chatId, startedHere: false });
      setEveryFile(scope === 'all' ? { chatId, visit } : null);
    },
    [chatId, visit, setEveryFile],
  );

  return {
    chatId,
    scope: chatId == null || shown.startedHere || asked ? 'all' : 'chat',
    setScope,
  };
}
