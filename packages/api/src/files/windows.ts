import type { Providers } from '@librechat/agents';
import type { TextFallbackFile } from './encode/fallback';
import type { FileTextCandidate } from './budget';
import type { TurnCaller } from '~/agents/scope';
import {
  isLongFilesEnabled,
  hasFileTextContext,
  isUsableContextWindow,
  smallestContextWindow,
} from './budget';
import { isTextFallbackCandidate, usesDocumentTextFallback } from './encode/fallback';

/** An attachment as the window split reads it. */
export type WindowedFile = FileTextCandidate & TextFallbackFile;

type WindowedFiles = readonly (WindowedFile | null | undefined)[] | null | undefined;

/** An agent and the context window its run prunes to. */
export interface WindowedAgent {
  id?: string | null;
  maxContextTokens?: number | null;
}

/** A message whose attachments the split sizes. */
export interface WindowedMessage {
  messageId?: string | null;
  files?: WindowedFiles;
}

/** What the split needs to know about a turn; the client builds it once per call. */
export interface FileWindowContext {
  req?: TurnCaller | null;
  provider: Providers;
  endpoint?: string | null;
  /** The agents that read the shared history: the primary agent, chain, handoff and added
   *  conversation. Subagents start from their own task and are not readers. */
  readers: Iterable<WindowedAgent | null | undefined>;
  /** Each agent's own File Context, which goes into its instructions. */
  attachmentsByAgentId?: Map<string, WindowedFiles> | Record<string, WindowedFiles> | null;
  /** The delivery path this turn resolves for a file (`getAttachmentDeliveryPath`). */
  deliveryPathOf: (file: WindowedFile) => string | null | undefined;
  /** Each message's attachments as this turn loaded them. A stored message's `files` are refs
   *  without extracted text, and the text and document paths are each handed a subset, so both
   *  paths count parts from this list. */
  attachmentsByMessageId?: ReadonlyMap<string, WindowedFiles> | null;
}

function filesOf(context: FileWindowContext, message?: WindowedMessage | null): WindowedFile[] {
  const loaded =
    message?.messageId != null ? context.attachmentsByMessageId?.get(message.messageId) : undefined;
  return (loaded ?? message?.files ?? []).filter((file): file is WindowedFile => file != null);
}

/** How many parts of a message's attachment text reach the model: its text files, and its
 *  documents sent as text where the endpoint takes no file parts. */
function countMessageParts(context: FileWindowContext, files: readonly WindowedFile[]): number {
  if (files.length === 0) {
    return 0;
  }
  const hasText = files.some((file) => {
    const deliveryPath = context.deliveryPathOf(file);
    return (deliveryPath == null || deliveryPath === 'text') && hasFileTextContext(file);
  });
  const hasDocuments =
    usesDocumentTextFallback(context.req, {
      provider: context.provider,
      endpoint: context.endpoint ?? undefined,
    }) && files.some((file) => isTextFallbackCandidate(file, context.deliveryPathOf(file)));
  return Number(hasText) + Number(hasDocuments);
}

function hasOwnFileText(context: FileWindowContext, agentId: string): boolean {
  const byAgentId = context.attachmentsByAgentId;
  const files = byAgentId instanceof Map ? byAgentId.get(agentId) : byAgentId?.[agentId];
  return files?.some((file) => file != null && hasFileTextContext(file)) ?? false;
}

function readerIdsOf(context: FileWindowContext): Set<string> {
  const ids = new Set<string>();
  for (const reader of context.readers) {
    if (reader?.id) {
      ids.add(reader.id);
    }
  }
  return ids;
}

/** One agent's share of its window: the parts it cannot prune split it equally. */
function shareOf(window: number, messageParts: number, hasOwnText: boolean): number {
  return window / Math.max(1, messageParts + Number(hasOwnText));
}

/**
 * The window each part of a message's attachment text is fitted to under `fileConfig.longFiles`.
 * The parts a turn cannot prune — the message's text files, its documents sent as text, and a
 * reading agent's own File Context in its instructions — split each reader's window equally,
 * and the message, which every reader receives, takes the smallest share any reader leaves it.
 * Sized from a whole window each, they could together take several times `contextRatio`.
 */
export function resolveMessageFileWindow(
  context: FileWindowContext,
  message?: WindowedMessage | null,
): number | undefined {
  /* Skip scanning attachments while the feature is off, and tolerate callers without req. */
  if (!isLongFilesEnabled(context.req?.config?.fileConfig)) {
    return undefined;
  }
  const messageParts = countMessageParts(context, filesOf(context, message));
  const shares: number[] = [];
  for (const reader of context.readers) {
    if (reader != null && isUsableContextWindow(reader.maxContextTokens)) {
      const hasOwnText = reader.id != null && hasOwnFileText(context, reader.id);
      shares.push(shareOf(reader.maxContextTokens, messageParts, hasOwnText));
    }
  }
  return smallestContextWindow(shares);
}

/**
 * Each agent's endpoint with `contextTokens` set to the window its own File Context is fitted
 * to: a reader shares its window with `message`'s parts, as in {@link resolveMessageFileWindow};
 * any other agent keeps its whole window.
 */
export function scopedFileWindows<T extends { contextTokens?: number | null }>(
  context: FileWindowContext,
  message: WindowedMessage | null | undefined,
  endpointsByAgentId: ReadonlyMap<string, T>,
): Map<string, T> {
  if (!isLongFilesEnabled(context.req?.config?.fileConfig)) {
    return new Map(endpointsByAgentId);
  }
  const messageParts = countMessageParts(context, filesOf(context, message));
  const readerIds = readerIdsOf(context);
  const windows = new Map<string, T>();
  for (const [agentId, agentEndpoint] of endpointsByAgentId) {
    const window = agentEndpoint.contextTokens;
    if (!isUsableContextWindow(window) || !hasOwnFileText(context, agentId)) {
      windows.set(agentId, agentEndpoint);
      continue;
    }
    const parts = readerIds.has(agentId) ? messageParts : 0;
    windows.set(agentId, { ...agentEndpoint, contextTokens: shareOf(window, parts, true) });
  }
  return windows;
}
