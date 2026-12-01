import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import {
  Tools,
  isAgentsEndpoint,
  tarsSourceLinkScope,
  isTarsSourceAgentScope,
} from 'librechat-data-provider';
import type { TAttachment, TMessage } from 'librechat-data-provider';
import { useGetMessagesByConvoId, useTarsSourceAccessQuery } from '~/data-provider';
import { messageAttachmentsMapAtom } from '~/hooks/SSE/atoms';
import { useMessageContext } from '~/Providers';

/** Where an answer lists the files it drew on; only names after it are linked. */
const SOURCES_KEYWORD = '資料來源';
/** How many links one answer asks the relay about (its cap). */
const MAX_LINKS = 200;

type SourceLinks = ReadonlyMap<string, string>;

/** Whether an answer lists its sources, the only text the links are added to. */
export const hasTarsSourcesKeyword = (text: string): boolean => text.includes(SOURCES_KEYWORD);

function addLinks(links: Map<string, string>, attachments: TAttachment[] | undefined): void {
  for (const attachment of attachments ?? []) {
    if (attachment.type !== Tools.tars_trace) {
      continue;
    }
    for (const source of attachment[Tools.tars_trace]?.step?.sources ?? []) {
      if (source.url && !links.has(source.filename)) {
        links.set(source.filename, source.url);
      }
    }
  }
}

/**
 * The saved agent an answer came from, or null for a chat without one. An answer still
 * streaming is not in the cache yet, so its own search's link tells.
 */
function answerAgentOf(current: TMessage | undefined, firstLink: string | undefined) {
  if (!current) {
    const scope = tarsSourceLinkScope(firstLink);
    return scope && isTarsSourceAgentScope(scope) ? scope : null;
  }
  return isAgentsEndpoint(current.endpoint) ? (current.model ?? null) : null;
}

/**
 * The cited files an answer may link, by file name: what its own searches
 * found, then what the answers above it found (its parent chain, never a
 * sibling branch), so a follow-up that answers from an earlier search keeps
 * the links. The nearest search wins a name. Only links minted where this
 * answer was written count: the same saved agent, or a chat without one.
 */
export function collectTarsSourceLinks(
  messages: readonly TMessage[] | undefined,
  messageId: string,
  liveAttachments?: TAttachment[],
): Map<string, string> {
  const links = new Map<string, string>();
  addLinks(links, liveAttachments);
  const byId = new Map((messages ?? []).map((message) => [message.messageId, message]));
  const current = byId.get(messageId);
  const seen = new Set<string>();
  for (let message = current; message && !seen.has(message.messageId); ) {
    seen.add(message.messageId);
    addLinks(links, message.attachments);
    message = message.parentMessageId ? byId.get(message.parentMessageId) : undefined;
  }
  const agentId = answerAgentOf(current, links.values().next().value);
  for (const [filename, url] of links) {
    const scope = tarsSourceLinkScope(url);
    const fits = scope != null && (isTarsSourceAgentScope(scope) ? scope === agentId : !agentId);
    if (!fits) {
      links.delete(filename);
    }
  }
  return links;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escapeLinkText = (value: string): string => value.replace(/([\\[\]])/g, '\\$1');

const stemOf = (filename: string): string => {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
};

/**
 * The answer with each cited file named after its last 資料來源 turned into
 * that file's download link. A name counts written in full or without its
 * extension, exactly; a stem two files share names neither and stays text.
 */
export function linkTarsSources(text: string, links: SourceLinks): string {
  const at = text.lastIndexOf(SOURCES_KEYWORD);
  if (at < 0 || links.size === 0) {
    return text;
  }
  const targets = new Map<string, string>(links);
  const shared = new Set<string>();
  for (const [filename, url] of links) {
    const stem = stemOf(filename);
    if (links.has(stem)) {
      continue;
    }
    const known = targets.get(stem);
    if (known != null && known !== url) {
      shared.add(stem);
    }
    targets.set(stem, url);
  }
  shared.forEach((stem) => targets.delete(stem));
  const names = [...targets.keys()].filter(Boolean).sort((a, b) => b.length - a.length);
  if (names.length === 0) {
    return text;
  }
  const pattern = new RegExp(names.map(escapeRegExp).join('|'), 'g');
  const tail = text
    .slice(at)
    .replace(pattern, (name) => `[${escapeLinkText(name)}](${targets.get(name)})`);
  return text.slice(0, at) + tail;
}

/**
 * An answer's text with the files under its 資料來源 linked for download, only
 * those the signed-in user may download now (file, document group and
 * knowledge-base settings, then the agent's 參考資料下載 switch; the relay
 * decides). Text without searched files comes back untouched, and so does an
 * answer while the decision is pending. Reads the conversation from the chat's
 * caches, so it is only mounted for an answer that has a 資料來源.
 */
export default function useTarsSourceLinks(text: string): string {
  const { messageId, conversationId } = useMessageContext();
  const { data: messages } = useGetMessagesByConvoId(conversationId ?? '', { enabled: false });
  const attachmentsMap = useAtomValue(messageAttachmentsMapAtom);
  const liveAttachments = attachmentsMap[messageId];

  const links = useMemo(
    () => collectTarsSourceLinks(messages, messageId, liveAttachments),
    [messages, messageId, liveAttachments],
  );
  const urls = useMemo(() => [...new Set(links.values())].slice(0, MAX_LINKS), [links]);
  const { data: allowed } = useTarsSourceAccessQuery(urls);

  return useMemo(() => {
    if (!allowed || allowed.size === 0) {
      return text;
    }
    const permitted = new Map([...links].filter(([, url]) => allowed.has(url)));
    return linkTarsSources(text, permitted);
  }, [allowed, text, links]);
}
