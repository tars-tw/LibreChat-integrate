import {
  FileContext,
  ContentTypes,
  mergeFileConfig,
  hasModelReadableText,
  isCustomFileType,
  getEndpointFileConfig,
  resolveUseResponsesApi,
  getCustomEndpointProvider,
  isSpeechProviderConfigured,
  resolveTurnLLMDeliveryPath,
  hasInferredLLMDeliveryPath,
  resolveUploadLLMDeliveryPath,
  DEFAULT_EXTENSION_PREVIEW_TOKENS,
} from 'librechat-data-provider';
import type {
  TurnDeliveryRouting,
  TurnDeliveryFile,
  TurnFileConsumers,
  TDefaultLLMDeliveryPath,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { collectModelBoundHistoricalFileIdState } from '~/middleware/modelBoundContent';
import { registerRuntimeDeliveryRouting } from '~/protection/metadata';

/** The app config a turn's attachment routing reads. */
export type TurnDeliveryConfig = Pick<AppConfig, 'fileConfig' | 'speech' | 'endpoints'>;

/** The fields of an agent that route its attachments. */
export interface TurnDeliveryAgent {
  provider: string;
  /** The endpoint name initialization records before it swaps `provider` for the backing
   *  client; an agent loaded without one is routed by its provider. */
  endpoint?: string | null;
  /** The Responses API setting the turn runs on, once initialization has decided it. */
  model_parameters?: { useResponsesApi?: boolean } | null;
}

/**
 * Settles how the agent running a turn receives its attachments.
 *
 * Read once, after initialization has resolved the backing provider and the Responses API
 * decision: the file policy is the one configured under the endpoint's own name, the media
 * dialect is the one its config declares rather than the client family it runs as, and the
 * Responses setting is the one the model call uses. Every reader of a turn route consumes the
 * returned value, so delivery, steering and child run-file encoding cannot answer differently.
 */
export function resolveTurnDeliveryRouting({
  agent,
  config,
}: {
  agent: TurnDeliveryAgent;
  config?: TurnDeliveryConfig;
}): TurnDeliveryRouting {
  const endpoint = agent.endpoint ?? agent.provider;
  const fileConfig = mergeFileConfig(config?.fileConfig);
  return registerRuntimeDeliveryRouting({
    fileConfig,
    endpointConfig: getEndpointFileConfig({ fileConfig, endpoint }),
    endpoint,
    endpointProvider: getCustomEndpointProvider(config?.endpoints?.custom, endpoint),
    useResponsesApi: resolveUseResponsesApi(agent.model_parameters?.useResponsesApi),
    sttConfigured: isSpeechProviderConfigured(config?.speech?.stt),
  });
}

/** A record as one turn reads it: `previewTokens` is materialized with the route, never stored. */
type PreviewedTurnFile = TurnDeliveryFile & { previewTokens?: number };

/**
 * How much of an admin-defined format the model reads directly. Its text goes to every turn, and a
 * measurement file can hold millions of tokens, so a turn whose code execution has the complete
 * file sends the opening alone. Undefined sends the text whole, fitted like any long attachment.
 */
function resolvePreviewTokens(
  file: TurnDeliveryFile,
  path: TDefaultLLMDeliveryPath | undefined,
  routing: TurnDeliveryRouting | undefined,
  consumers: TurnFileConsumers | undefined,
): number | undefined {
  if (
    path !== 'text' ||
    consumers?.executeCode !== true ||
    !isCustomFileType(file.metadata?.routingMimeType ?? file.type)
  ) {
    return undefined;
  }
  return routing?.fileConfig?.extensionPreviewTokens ?? DEFAULT_EXTENSION_PREVIEW_TOKENS;
}

/** One attachment as an agent's turn receives it: its route, and how much of its text is sent. */
export function resolveTurnFile<T extends PreviewedTurnFile>(
  file: T,
  routing: TurnDeliveryRouting | undefined,
  consumers: TurnFileConsumers | undefined,
): T {
  if (routing == null || !hasInferredLLMDeliveryPath(file)) {
    return file;
  }
  const path = resolveTurnLLMDeliveryPath(routing, file, consumers);
  const previewTokens = resolvePreviewTokens(file, path, routing, consumers);
  const sameRoute = path == null || path === file.llmDeliveryPath;
  if (sameRoute && previewTokens === file.previewTokens) {
    return file;
  }
  return {
    ...file,
    ...(!sameRoute && { llmDeliveryPath: path }),
    ...(previewTokens !== file.previewTokens && { previewTokens }),
  };
}

/** A stored record the turn may have received from a user's message rather than from a tool. */
export type AttachableTurnFile = PreviewedTurnFile & {
  file_id?: string;
  context?: string | null;
};

/**
 * Code outputs are stored without a delivery route, which leaves them to the sandbox that wrote
 * them and keeps them out of the prompt. Once the user attaches one to a message it is theirs,
 * so it is routed like an upload of its type and, being inferred, re-resolved on every turn.
 * Outputs only listed on the reply that produced them are not attached and stay the tool's.
 */
function routeAttachedCodeOutput<T extends AttachableTurnFile>(
  file: T,
  routing: TurnDeliveryRouting | undefined,
  attachedFileIds: ReadonlySet<string> | undefined,
): T {
  if (
    file.llmDeliveryPath != null ||
    file.context !== FileContext.execute_code ||
    file.file_id == null ||
    attachedFileIds?.has(file.file_id) !== true
  ) {
    return file;
  }
  const mimeType = file.metadata?.routingMimeType ?? file.type ?? '';
  return { ...file, llmDeliveryPath: resolveUploadLLMDeliveryPath({ mimeType, ...routing }) };
}

/**
 * Materialize the exact turn route before admission without mutating stored records.
 * `attachedFileIds` names the files a user's message carries, which decides whether a code
 * output reaches the model (see {@link routeAttachedCodeOutput}).
 */
export function applyTurnDelivery<T extends AttachableTurnFile>(
  files: T[],
  {
    routing,
    consumers,
    attachedFileIds,
  }: {
    routing?: TurnDeliveryRouting;
    consumers?: TurnFileConsumers;
    attachedFileIds?: ReadonlySet<string>;
  },
): T[] {
  if (routing == null && !attachedFileIds?.size) {
    return files;
  }
  let changed = false;
  const result = files.map((file) => {
    const attached = routeAttachedCodeOutput(file, routing, attachedFileIds);
    const resolved = resolveTurnFile(attached, routing, consumers);
    changed ||= resolved !== file;
    return resolved;
  });
  return changed ? result : files;
}

type FileRefs = readonly ({ file_id?: string | null } | null | undefined)[] | null | undefined;

/** A stored message as far as its user-attached files go. */
export interface AttachingMessage {
  files?: FileRefs;
  content?: unknown;
}

/**
 * File ids the user attached to these messages: each message's own files and those a steer
 * sent mid-run, as opposed to the outputs listed on replies.
 */
export function collectAttachedFileIds(
  messages: readonly (AttachingMessage | null | undefined)[],
): Set<string> {
  const ids = new Set<string>();
  const add = (refs: FileRefs) => {
    for (const ref of Array.isArray(refs) ? refs : []) {
      if (typeof ref?.file_id === 'string' && ref.file_id.length > 0) {
        ids.add(ref.file_id);
      }
    }
  };
  for (const message of messages) {
    add(message?.files);
    if (!Array.isArray(message?.content)) {
      continue;
    }
    for (const part of message.content as ({ type?: string; files?: FileRefs } | null)[]) {
      if (part?.type === ContentTypes.STEER) {
        add(part.files);
      }
    }
  }
  return ids;
}

/**
 * Checkpoints replay already encoded content; current tools and policy cannot remove it.
 * A referenced inferred tool file carrying extracted text may have been delivered as fallback.
 * Charge that text conservatively even if fallback was since disabled. Explicit destinations
 * and records predating routing keep their existing accounting; no stored record is changed.
 * An admin-defined format is charged as the excerpt: text long enough for the difference to
 * refuse the resume was admitted only because the turn sent no more than that.
 */
export function applyCheckpointDelivery<T extends PreviewedTurnFile>(files: T[]): T[] {
  return files.map((file) => {
    if (
      !hasInferredLLMDeliveryPath(file) ||
      file.llmDeliveryPath !== 'none' ||
      !hasModelReadableText(file)
    ) {
      return file;
    }
    const isCustom = isCustomFileType(file.metadata?.routingMimeType ?? file.type);
    return {
      ...file,
      llmDeliveryPath: 'text',
      ...(isCustom && { previewTokens: DEFAULT_EXTENSION_PREVIEW_TOKENS }),
    };
  });
}

/**
 * A primary agent's tool route cannot decide whether a handoff receives text. Keep
 * owner-hydrated candidates until each receiver resolves them, then add only text absent
 * from the shared prompt to its scoped context. The existing scoped-context pipeline owns
 * endpoint filtering, aggregate admission, inspection and extraction for these copies.
 *
 * A file the conversation leaves out is no candidate, whoever would receive it. It has to be
 * said here: left out of the replay, it is no longer among the shared prompt files, which is
 * the only other thing that keeps a file from being offered to a receiver as text.
 */
export function resolveScopedTurnAttachments<T extends PreviewedTurnFile & { file_id: string }>({
  agents,
  sharedConversationAgentIds,
  resendFiles,
  messages,
  historicalFiles,
  requestAttachments,
  sharedRunAttachmentIds,
  attachmentsByAgentId,
  excluded,
}: {
  agents: readonly {
    agentId: string;
    agent: {
      deliveryRouting?: TurnDeliveryRouting;
      fileConsumers?: TurnFileConsumers;
    };
  }[];
  /** Only the primary/handoff graph shares root conversation files. */
  sharedConversationAgentIds: readonly string[];
  resendFiles?: boolean;
  messages: Parameters<typeof collectModelBoundHistoricalFileIdState>[0];
  historicalFiles?: ReadonlyMap<string, T>;
  requestAttachments: readonly T[];
  sharedRunAttachmentIds: ReadonlySet<string>;
  attachmentsByAgentId?: Map<string, T[]> | Record<string, T[]>;
  /** Files the conversation leaves out of later turns. */
  excluded?: readonly string[] | null;
}): Map<string, T[]> {
  const leftOut = new Set(excluded ?? []);
  const withheld = (fileId: string): boolean =>
    sharedRunAttachmentIds.has(fileId) || leftOut.has(fileId);
  const candidates = new Map<string, T>();
  for (const fileId of collectModelBoundHistoricalFileIdState(resendFiles === false ? [] : messages)
    .fileIds) {
    const file = historicalFiles?.get(fileId);
    if (file && !withheld(fileId)) candidates.set(fileId, file);
  }
  for (const file of requestAttachments) {
    if (!withheld(file.file_id)) candidates.set(file.file_id, file);
  }
  const sharedAgents = new Set(sharedConversationAgentIds);
  const result = new Map<string, T[]>();
  for (const { agentId, agent } of agents) {
    const scoped =
      attachmentsByAgentId instanceof Map
        ? (attachmentsByAgentId.get(agentId) ?? [])
        : (attachmentsByAgentId?.[agentId] ?? []);
    const files = new Map(scoped.map((file) => [file.file_id, file]));
    for (const [fileId, file] of sharedAgents.has(agentId) ? candidates : []) {
      if (files.has(fileId)) continue;
      const resolved = resolveTurnFile(file, agent.deliveryRouting, agent.fileConsumers);
      if (resolved.llmDeliveryPath === 'text' && hasModelReadableText(resolved)) {
        files.set(fileId, resolved);
      }
    }
    result.set(agentId, [...files.values()]);
  }
  return result;
}
