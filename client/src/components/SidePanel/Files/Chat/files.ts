import { fileOriginOf } from 'librechat-data-provider';
import type { FileOrigin, TFile, TMessage } from 'librechat-data-provider';
import { messageFiles } from '~/components/Chat/Session/rows';

/** The newest message of a chat that carries a file, and when it was sent. */
type Sent = { messageId: string; sentAt?: string };

export type ChatFileRef = Sent & { id: string };

/** A library file with where and when this chat used it; its own date moves on with every later
 *  use elsewhere. */
export type ChatFile = TFile & Sent;

export type ChatFileGroup = { origin: FileOrigin; files: ChatFile[] };

/** Every file a chat's messages carry, on any branch, newest first and each listed once. */
export function toChatFileRefs(messages: TMessage[]): ChatFileRef[] {
  const refs = new Map<string, ChatFileRef>();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    for (const { id } of messageFiles(message)) {
      if (!refs.has(id)) {
        refs.set(id, { id, messageId: message.messageId, sentAt: message.createdAt });
      }
    }
  }
  return [...refs.values()];
}

/** The chat's files as the library holds them, so one moved to the trash leaves this list too. */
export function pickChatFiles(refs: readonly ChatFileRef[], library: readonly TFile[]): ChatFile[] {
  const files: ChatFile[] = [];
  if (refs.length === 0) {
    return files;
  }
  const byId = new Map(library.map((file) => [file.file_id, file]));
  for (const { id, messageId, sentAt } of refs) {
    const file = byId.get(id);
    if (file != null) {
      files.push({ ...file, messageId, sentAt });
    }
  }
  return files;
}

/** The files whose name holds the query, in either case, as the full list searches them. */
export function matchFiles<T extends TFile>(files: readonly T[], query: string): readonly T[] {
  if (query === '') {
    return files;
  }
  const text = query.toLowerCase();
  return files.filter((file) => file.filename?.toLowerCase().includes(text) === true);
}

/** The files whose name holds the query, uploads ahead of what the AI made; an origin with none
 *  is left out. */
export function groupChatFiles(files: readonly ChatFile[], query: string): ChatFileGroup[] {
  const uploaded: ChatFile[] = [];
  const generated: ChatFile[] = [];
  for (const file of matchFiles(files, query)) {
    (fileOriginOf(file.context) === 'generated' ? generated : uploaded).push(file);
  }
  const groups: ChatFileGroup[] = [
    { origin: 'uploaded', files: uploaded },
    { origin: 'generated', files: generated },
  ];
  return groups.filter((group) => group.files.length > 0);
}
