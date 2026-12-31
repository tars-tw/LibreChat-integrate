import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { TARS_TRACE_EVENT, TARS_MESSAGE_STATUS } from 'librechat-data-provider';
import type {
  TEphemeralAgent,
  TReasoningOverride,
  TTarsToolMemoryConfig,
  TTarsMemoryAssistConfig,
  TTarsAgentKnowledgeBases,
} from 'librechat-data-provider';
import type {
  TarsMcpTitles,
  TarsTraceInput,
  TarsTraceUsage,
  TarsSkillPrimes,
  TarsTurnFile,
} from './trace';
import type { TarsMemoryUser, TarsMemoryAccessDeps, TarsTemporaryTurnFields } from './memory';
import type { TarsTurnSource, TarsTurnOutcome, TarsMessageInput } from './mirror';
import type { TarsPluginHistorySource } from './plugins/context';
import type { TarsAgentReader } from './snapshot';
import {
  createTarsMessage,
  buildTarsTurnFields,
  loadTarsMirrorHistory,
  createTarsConversation,
  deleteTarsConversation,
  syncTarsConversationName,
  resolveTarsMessageOutcome,
} from './mirror';
import {
  sumTarsUsage,
  resolveTarsUsage,
  tarsAppliedSkills,
  buildTarsMirrorTrace,
  resolveTarsTurnSwitches,
} from './trace';
import { tarsSwitchScope, tarsAgentKnowledgeBasesOf, listTarsScopedKnowledgeBases } from './scope';
import { isTemporaryChat, getTarsMemoryAudit, scheduleTarsMemoryUpdate } from './memory';
import { getTarsToolMemoryAudit, scheduleTarsToolMemoryLearn } from './toolMemory';
import { markTarsMessagesDeleted, markTarsConversationsDeleted } from './deletion';
import { savedTarsAgentId, takeTarsTurnToolUsage } from './usageReport';
import { getTarsToolAuditTrace } from './tools/auditTrace';
import { readTarsAgentFingerprint } from './snapshot';
import { withTarsVertexUsageModel } from './vertex';
import { takeTarsFailedToolCalls } from './failure';
import { tarsReplaySource } from './replay/source';
import { getTarsTurnFiles } from './files/turn';
import { isTarsConfigured } from './client';
import { deferTarsWrite } from './outbox';

/**
 * The name a temporary chat has in pwc_tars, in the product's language: LibreChat never titles
 * one, and the audit report shows it beside the titled conversations.
 */
export const TARS_TEMPORARY_CHAT_NAME = '臨時對話';
/** What an untitled conversation is called, here and in the stored conversation. */
const UNTITLED_CHAT_NAME = 'New Chat';

/**
 * Extracts completed tool calls and failed tool names from a mirrored execution trace
 * for Tool Memory SOP distillation.
 */
export function extractTarsTraceToolCalls(
  trace: ReadonlyArray<Record<string, unknown>> | undefined,
  failedCallIds?: ReadonlySet<string> | null,
): {
  toolCalls: Array<{ name: string; ok: boolean }>;
  failedToolCalls: Array<{ name: string }>;
} {
  if (!trace?.length) {
    return { toolCalls: [], failedToolCalls: [] };
  }
  const resultOkById = new Map<string, boolean>();
  for (const record of trace) {
    if (!record || typeof record !== 'object') {
      continue;
    }
    if (
      record.type === TARS_TRACE_EVENT.toolResult &&
      typeof record.id === 'string' &&
      typeof record.ok === 'boolean'
    ) {
      resultOkById.set(record.id, record.ok);
    }
  }
  const toolCalls: Array<{ name: string; ok: boolean }> = [];
  const failedToolCalls: Array<{ name: string }> = [];
  for (const record of trace) {
    if (!record || typeof record !== 'object') {
      continue;
    }
    if (record.type !== TARS_TRACE_EVENT.toolCall) {
      continue;
    }
    const rawName = textOf(record.name) || textOf(record.tool_name);
    const name = rawName.trim();
    if (!name) {
      continue;
    }
    const id = textOf(record.id) || textOf(record.tool_use_id);
    const ok = !(id && (resultOkById.get(id) === false || failedCallIds?.has(id) === true));
    toolCalls.push({ name, ok });
    if (!ok) {
      failedToolCalls.push({ name });
    }
  }
  return { toolCalls, failedToolCalls };
}

/** A string field, or '' when the caller handed anything else. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A list field, or none when the caller handed anything else. */
const listOf = <T>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value : []);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

/** The request fields a mirrored turn reads. */
export interface TarsMirrorRequest extends TarsTemporaryTurnFields {
  user?: TarsMemoryUser | null;
  /** The resolved app config, for the `tars` switches, the retention mode and the MCP titles. */
  config?:
    | (NonNullable<TarsTemporaryTurnFields['config']> & {
        config?: {
          tars?: {
            memoryAssist?: Partial<TTarsMemoryAssistConfig>;
            toolMemory?: Partial<TTarsToolMemoryConfig>;
            messageReplay?: { enabled?: boolean };
          };
        };
        mcpConfig?: TarsMcpTitles | null;
      })
    | null;
  body?: {
    isTemporary?: boolean;
    compact?: boolean;
    model?: string | null;
    files?: TarsTurnFile[] | null;
    promptPrefix?: string | null;
    endpoint?: string | null;
    agent_id?: string | null;
    ephemeralAgent?: TEphemeralAgent | null;
    isRegenerate?: boolean;
    parentMessageId?: string;
    reasoningOverride?: TReasoningOverride | null;
  } | null;
  ip?: string;
  /** Epoch ms the turn started; set by the chat controllers. */
  turnStartedAt?: number;
}

/** The agent the turn ran, as `client.options.agent` holds it. */
export interface TarsMirrorAgent {
  id?: string | null;
  name?: string | null;
  model?: string | null;
  /** The endpoint that serves the model; `provider` becomes the SDK's, which reads Azure as OpenAI. */
  endpoint?: string | null;
  model_parameters?: Record<string, unknown> | null;
  tools?: TarsTraceInput['availableTools'];
  /**
   * The same tools as definitions. Chat tools run event-driven, which leaves `tools`
   * empty, so a saved agent's tools are known only from these.
   */
  toolDefinitions?: ReadonlyArray<{ name?: string } | null> | null;
  tars_knowledge_bases?: TTarsAgentKnowledgeBases | null;
  /** Skills the turn was primed with, set when the agent is initialized. */
  manualSkillPrimes?: TarsSkillPrimes['manualSkillPrimes'];
  alwaysApplySkillPrimes?: TarsSkillPrimes['alwaysApplySkillPrimes'];
}

/** The title pwc_tars shows; an untitled temporary chat is named for what it is. */
function mirroredTitle(
  req: TarsMirrorRequest,
  title: string | null | undefined,
): string | null | undefined {
  const untitled = !title || title === UNTITLED_CHAT_NAME;
  return untitled && isTemporaryChat(req) ? TARS_TEMPORARY_CHAT_NAME : title;
}

/** Every tool the turn equipped, by name, whether as an instance or as a definition. */
function equippedToolNames(agent: TarsMirrorAgent | null | undefined): string[] {
  const names = new Set<string>();
  for (const tool of [...listOf(agent?.tools), ...listOf(agent?.toolDefinitions?.slice())]) {
    const name = typeof tool === 'string' ? tool : tool?.name;
    if (typeof name === 'string' && name !== '') {
      names.add(name);
    }
  }
  return [...names];
}

/**
 * What 知識庫檢索 could search on the turn, for the trace's request row: the scope the
 * tools ran in (a saved agent's picks, narrowed by the chat's selection, else the chat's
 * 專用腦), which they listed moments ago, so this is normally a cache hit. Undefined
 * when the switch was off or the list cannot be read.
 */
async function listTurnKnowledgeBases(
  tarsId: string,
  agent: TarsMirrorAgent | null | undefined,
  toolNames: string[],
  ephemeralAgent: TEphemeralAgent | null | undefined,
  domainId: string | null | undefined,
): Promise<TarsTraceInput['knowledgeBases']> {
  if (!resolveTarsTurnSwitches(ephemeralAgent, toolNames).knowledge) {
    return undefined;
  }
  try {
    const picks = tarsAgentKnowledgeBasesOf(agent, ephemeralAgent?.tars_rag_selection);
    const bases = await listTarsScopedKnowledgeBases(
      tarsId,
      tarsSwitchScope(picks, 'rag_agent', domainId),
    );
    return bases.map(({ id, name }) => ({ id, name }));
  } catch (error) {
    logger.warn('[mirrorChatToTars] Could not list the knowledge bases the turn reached', error);
    return undefined;
  }
}

export interface TarsChatMirrorInput {
  conversationId?: string | null;
  /** The link captured before generation; the agent's own convo save wipes it. */
  existingTarsConversationId?: string | null;
  title?: string | null;
  model?: string | null;
  domainId?: string | null;
  query?: string | null;
  messageId?: string | null;
  /** The message the query follows, whose branch is the turn's history; the request's own when absent. */
  parentMessageId?: string | null;
  turn?: TarsTurnSource;
  /** LibreChat's own token count, used when the provider reported no usage. */
  tokenEstimate?: { promptTokens?: number | null; completionTokens?: number | null } | null;
  /**
   * The turn's usage already reached pwc_tars segment by segment (a turn that paused for
   * human review, see `reportTarsCollectedUsage`), so the message carries none of its own.
   */
  usageReported?: boolean;
  agent?: TarsMirrorAgent | null;
  attachments?: TarsTraceInput['attachments'];
  outcome?: TarsTurnOutcome | null;
}

/** The LibreChat storage a mirrored turn reads and writes. */
export interface TarsChatMirrorDeps {
  getConvo: (
    userId: string,
    conversationId: string,
  ) => Promise<{ tarsConversationId?: string | null } | null>;
  /** Resolves null when `noUpsert` finds no conversation to update. */
  saveConvo: (
    ctx: { userId: string },
    data: { conversationId: string; tarsConversationId: string; tarsReplayOf?: string },
    options: { context: string; noUpsert?: boolean },
  ) => Promise<unknown>;
  getMessages: TarsPluginHistorySource['getMessages'];
  /** Resolves the role that decides whether this user's memory may be updated. */
  getRoleByName?: TarsMemoryAccessDeps['getRoleByName'];
  /** Reads the saved agent a turn ran, to record which of its settings did. */
  getAgent?: TarsAgentReader;
}

/**
 * Conversation fields a turn save must keep although the turn's options do not
 * carry them. Each save unsets every stored field its options leave out, and the
 * pwc_tars link is not an option: when that save landed after the mirror
 * re-asserted the link, the conversation lost it, so its next turn opened a
 * second pwc_tars conversation and deleting it no longer reached pwc_tars. A replay's
 * source is kept likewise, or its later turns would count as the reader's own.
 */
export const TARS_PRESERVED_CONVERSATION_FIELDS: readonly string[] = [
  'tarsConversationId',
  'tarsReplayOf',
];

/**
 * A mirrored turn as it is sent to pwc_tars, and kept for a retry when sending fails:
 * plain data, everything already worked out but the pwc_tars conversation it joins.
 */
export interface TarsMirrorDelivery {
  tarsId: string;
  userId: string;
  /** LibreChat's conversation id. */
  conversationId: string;
  /** The link captured before generation; the agent's own convo save wipes it. */
  existingTarsConversationId?: string | null;
  title?: string | null;
  /** The audited message this conversation replays, kept on it with the link. */
  replayOf?: string | null;
  /** The user message the turn answers, to tell whether the user deleted it meanwhile. */
  questionId?: string | null;
  /** For the pwc_tars conversation a conversation's first turn creates. */
  newConversation: {
    domainId?: string | null;
    modelName: string | null;
    systemInstruction: string | null;
  };
  message: Omit<TarsMessageInput, 'conversationId'>;
}

/** The linked pwc_tars conversation, created on the first turn; null when pwc_tars gave no id. */
async function linkTarsConversation(
  deps: Pick<TarsChatMirrorDeps, 'getConvo'>,
  delivery: TarsMirrorDelivery,
): Promise<string | null> {
  const { tarsId, userId, conversationId, title } = delivery;
  const tarsConversationId =
    delivery.existingTarsConversationId ||
    (await deps.getConvo(userId, conversationId))?.tarsConversationId;
  if (tarsConversationId) {
    // An adopted conversation was named by whoever created it — a long-term-memory
    // upload names it `長期記憶對話_MMDD` — so push LibreChat's title once it exists.
    // Deduplicated inside, so this is one request per conversation, not per turn.
    // pwc_tars refuses to rename a conversation deleted meanwhile, which must not lose the turn.
    if (title) {
      await syncTarsConversationName(tarsId, tarsConversationId, title).catch((error) =>
        logger.warn('[mirrorChatToTars] Could not rename the pwc_tars conversation', error),
      );
    }
    return tarsConversationId;
  }
  return createTarsConversation(tarsId, {
    name: title || UNTITLED_CHAT_NAME,
    ...delivery.newConversation,
  });
}

/**
 * Records a turn whose conversation the user has deleted: the audit report keeps what was said,
 * marked deleted. The conversation goes first and the message arrives already deleted, so a
 * failure halfway leaves nothing that reads as kept, and the whole can be sent again.
 */
async function mirrorDeletedTurn(
  { tarsId, message }: TarsMirrorDelivery,
  tarsConversationId: string,
): Promise<void> {
  await deleteTarsConversation(tarsId, tarsConversationId);
  await createTarsMessage(tarsId, {
    ...message,
    conversationId: tarsConversationId,
    status: TARS_MESSAGE_STATUS.deleted,
  });
}

/**
 * What the user deleted while the turn was on its way to pwc_tars, when the deletion found
 * nothing there to mark yet. A deleted question shows by its answer having moved up to another
 * parent. A stopped reply is saved by the Stop, perhaps later than this looks, so its absence
 * says nothing. A failed read only loses the mark.
 */
async function findDeletionMeanwhile(
  deps: Pick<TarsChatMirrorDeps, 'getConvo' | 'getMessages'>,
  { userId, conversationId, questionId, message }: TarsMirrorDelivery,
): Promise<'conversation' | 'message' | null> {
  try {
    if ((await deps.getConvo(userId, conversationId)) == null) {
      return 'conversation';
    }
    const { messageId, status } = message;
    if (!messageId || status === TARS_MESSAGE_STATUS.interrupted) {
      return null;
    }
    const rows = await deps.getMessages(
      {
        conversationId,
        user: userId,
        messageId: { $in: questionId ? [messageId, questionId] : [messageId] },
      },
      'messageId parentMessageId',
    );
    const saved = rows.find((row) => row.messageId === messageId);
    if (saved == null) {
      return 'message';
    }
    const questionDeleted =
      !!questionId &&
      saved.parentMessageId !== questionId &&
      !rows.some((row) => row.messageId === questionId);
    return questionDeleted ? 'message' : null;
  } catch (error) {
    logger.warn('[mirrorChatToTars] Could not check whether the turn was deleted', error);
    return null;
  }
}

/**
 * Sends a mirrored turn: links (or creates) its pwc_tars conversation, keeps the link on
 * the LibreChat conversation and posts the message. A turn or conversation the user deleted
 * meanwhile is recorded all the same, marked deleted. Throws as the calls do; returns whether
 * the turn still stands, so false for a deleted one or when pwc_tars gave no conversation id.
 */
export async function deliverTarsMirror(
  deps: Pick<TarsChatMirrorDeps, 'getConvo' | 'saveConvo' | 'getMessages'>,
  delivery: TarsMirrorDelivery,
): Promise<boolean> {
  const { tarsId, message } = delivery;
  const tarsConversationId = await linkTarsConversation(deps, delivery);
  if (!tarsConversationId) {
    return false;
  }
  // Always re-assert the mapping: the agent's per-turn convo save wipes it, so without
  // re-saving each turn the next turn would create a duplicate pwc_tars conversation.
  // Never an upsert: a conversation deleted while the turn waited (a kept mirror waits
  // minutes) would come back as an empty chat holding only the link.
  const linked = await deps.saveConvo(
    { userId: delivery.userId },
    {
      conversationId: delivery.conversationId,
      tarsConversationId,
      ...(delivery.replayOf && { tarsReplayOf: delivery.replayOf }),
    },
    {
      context: 'api/server/services/Tars/mirror.js - link pwc_tars conversation',
      noUpsert: true,
    },
  );
  if (linked === null) {
    await mirrorDeletedTurn(delivery, tarsConversationId);
    return false;
  }
  await createTarsMessage(tarsId, { ...message, conversationId: tarsConversationId });
  const deleted = await findDeletionMeanwhile(deps, delivery);
  if (deleted === 'conversation') {
    await markTarsConversationsDeleted(tarsId, [tarsConversationId]);
  } else if (deleted === 'message' && message.messageId) {
    await markTarsMessagesDeleted(tarsId, [message.messageId]);
  }
  return deleted == null;
}

/**
 * Sends a kept mirror again (the outbox's `mirror` handler). The user may have deleted the
 * conversation while it waited, so it is read first: a deleted one is recorded as deleted
 * rather than brought back here by the link save. Returns false then.
 */
export async function redeliverTarsMirror(
  deps: Pick<TarsChatMirrorDeps, 'getConvo' | 'saveConvo' | 'getMessages'>,
  delivery: TarsMirrorDelivery,
): Promise<boolean> {
  const convo = await deps.getConvo(delivery.userId, delivery.conversationId);
  if (convo == null) {
    const tarsConversationId = await linkTarsConversation(deps, delivery);
    if (tarsConversationId) {
      await mirrorDeletedTurn(delivery, tarsConversationId);
    }
    return false;
  }
  return deliverTarsMirror(deps, {
    ...delivery,
    existingTarsConversationId: convo.tarsConversationId || delivery.existingTarsConversationId,
  });
}

/** What the resume route holds once it finishes a turn that paused for human review. */
export interface TarsResumedTurn {
  conversationId?: string | null;
  conversation?: {
    title?: string | null;
    model?: string | null;
    domain_id?: string | null;
    tarsConversationId?: string | null;
  } | null;
  userMessage?: {
    text?: string | null;
    files?: TarsTurnSource['files'];
    parentMessageId?: string | null;
  } | null;
  responseMessage?:
    | (NonNullable<TarsTurnSource['response']> & {
        messageId?: string | null;
        model?: string | null;
        unfinished?: boolean;
        attachments?: TarsTraceInput['attachments'];
      })
    | null;
  client?: { options?: { agent?: TarsMirrorAgent | null } | null } | null;
  outcome?: TarsTurnOutcome | null;
}

/**
 * The mirror of a turn that paused for human review, which the paused request never sent;
 * null for a response without an id. Its usage already reached pwc_tars
 * segment by segment (`reportTarsCollectedUsage`), so the message carries none of its own.
 * Never throws: the resume route calls it inline while finishing the turn.
 */
export function toTarsResumedTurnMirror(
  finished: TarsResumedTurn | null | undefined,
): TarsChatMirrorInput | null {
  try {
    const response = finished?.responseMessage;
    if (finished == null || !response?.messageId) {
      return null;
    }
    const { conversation, userMessage } = finished;
    return {
      conversationId: finished.conversationId,
      existingTarsConversationId: conversation?.tarsConversationId,
      title: conversation?.title,
      model: conversation?.model ?? response.model,
      domainId: conversation?.domain_id,
      query: userMessage?.text,
      messageId: response.messageId,
      parentMessageId: userMessage?.parentMessageId,
      turn: { response, files: userMessage?.files, unfinished: response.unfinished === true },
      usageReported: true,
      agent: finished.client?.options?.agent,
      attachments: response.attachments,
      outcome: finished.outcome,
    };
  } catch (error) {
    logger.error('[mirrorChatToTars] Could not read the resumed turn to mirror', error);
    return null;
  }
}

/**
 * Best-effort, one-way mirror of a finished, stopped or failed LibreChat chat turn into
 * the pwc_tars DB (LibreChat → pwc_tars). Lazily creates the linked pwc_tars conversation
 * on the first turn and stores the mapping (`tarsConversationId`) on the LibreChat
 * conversation, then appends the query/response as a pwc_tars message. Keeps the
 * pwc_tars-side conversation name in step with LibreChat's generated title.
 * The turn's execution trace (tool calls, model text, usage) rides along so the
 * pwc_tars audit report can show its timeline; `outcome` refines the status and
 * error message pwc_tars records (see `resolveTarsMessageOutcome`).
 *
 * The returned function never throws — any failure is logged and swallowed so chat
 * is unaffected, which is what lets callers fire it without awaiting.
 */
export function createTarsChatMirror(deps: TarsChatMirrorDeps) {
  /** The earlier turns of the thread; a failed read only loses the history. */
  const loadHistory = async (
    req: TarsMirrorRequest,
    conversationId: string,
    parentMessageId: string | undefined,
  ) => {
    try {
      return await loadTarsMirrorHistory({
        conversationId,
        parentMessageId,
        userId: req.user?.id,
        isRegenerate: req.body?.isRegenerate === true,
        getMessages: deps.getMessages,
      });
    } catch (error) {
      logger.warn('[mirrorChatToTars] Failed to read the conversation history', error);
      return [];
    }
  };

  return async function mirrorChatToTars(
    req: TarsMirrorRequest,
    input: TarsChatMirrorInput,
  ): Promise<void> {
    const finishedAt = Date.now();
    try {
      const { conversationId, turn = {}, agent, outcome } = input;
      /** Taken before any early return, so a turn that is not mirrored still clears them. */
      const failedToolCalls = takeTarsFailedToolCalls(textOf(req.user?.id), conversationId);
      // A saved agent's conversation may carry no model of its own; the agent ran one.
      const modelParameters = isRecord(agent?.model_parameters) ? agent.model_parameters : null;
      const model =
        textOf(input.model) ||
        textOf(
          modelParameters && withTarsVertexUsageModel(modelParameters as { model?: string }).model,
        ) ||
        textOf(agent?.model) ||
        textOf(req.body?.model) ||
        null;
      const tarsId = textOf(req.user?.tarsId);
      const userId = textOf(req.user?.id);
      const content = turn.response?.content;
      const { status, errorMessage } = resolveTarsMessageOutcome(
        { error: turn.errorText, incomplete: turn.unfinished, ...outcome },
        content,
      );
      const turnFiles = listOf(turn.files ?? req.body?.files);
      const fileNames = turnFiles.map((file) => textOf(file?.filename)).filter(Boolean);
      // A message of attachments alone has no text; pwc_tars needs a query, so it
      // is named by its files, as LibreChat titles such a conversation.
      const query = textOf(input.query) || fileNames.join(', ');
      // A manual compaction (no query of its own) is not mirrored; `reportTarsCollectedUsage`
      // reports its usage, judged by the same test. A temporary chat is: it hides from the
      // user's own history, not from the audit report.
      const unmirrored = req.body?.compact === true;
      if (!isTarsConfigured() || !tarsId || !userId || !conversationId || !query || unmirrored) {
        return;
      }

      const startedAt =
        typeof req.turnStartedAt === 'number' && Number.isFinite(req.turnStartedAt)
          ? req.turnStartedAt
          : undefined;
      // A failed turn the provider reported no usage for was refused before any
      // output (a 400 on a bad parameter or input), so it billed nothing: no
      // estimate stands in, as pwc_tars records 0 for its own such messages.
      const turnUsage = input.usageReported
        ? []
        : resolveTarsUsage(
            turn.usage,
            status === TARS_MESSAGE_STATUS.failed ? null : input.tokenEstimate,
          );
      const agentId = savedTarsAgentId(agent?.id, textOf(req.body?.agent_id));
      const toolUsage = input.usageReported
        ? new Map<string, TarsTraceUsage>()
        : takeTarsTurnToolUsage(req, tarsId, {
            messageId: input.messageId,
            conversationId,
            model,
            domainId: input.domainId,
            agentId,
          });
      const turnFields = buildTarsTurnFields(turn);
      const toolNames = equippedToolNames(agent);
      const replayOf = tarsReplaySource(req);
      const [history, agentFingerprint] = await Promise.all([
        loadHistory(
          req,
          conversationId,
          textOf(input.parentMessageId) || req.body?.parentMessageId,
        ),
        readTarsAgentFingerprint(agentId, startedAt, deps.getAgent),
      ]);
      const message: TarsMirrorDelivery['message'] = {
        requestId: randomUUID(),
        agentId,
        messageId: input.messageId,
        query,
        modelName: model,
        ipAddr: req.ip,
        ...turnFields,
        ...sumTarsUsage([...turnUsage, ...toolUsage.values()]),
        responseLatency: startedAt ? (finishedAt - startedAt) / 1000 : undefined,
        history,
        status,
        errorMessage,
        trace: buildTarsMirrorTrace({
          query,
          content,
          startedAt,
          finishedAt,
          model,
          endpoint: req.body?.endpoint,
          provider: textOf(agent?.endpoint) || null,
          agentId: req.body?.agent_id,
          /** An ephemeral agent's name is its model's, so only a saved one's is kept. */
          agentName: agentId ? textOf(agent?.name).trim() : null,
          agentFingerprint,
          mcpConfig: req.config?.mcpConfig,
          domainId: input.domainId,
          ephemeralAgent: req.body?.ephemeralAgent,
          isRegenerate: req.body?.isRegenerate,
          replayOf,
          turnFiles,
          modelParameters,
          reasoningOverride: req.body?.reasoningOverride,
          availableTools: toolNames,
          appliedSkills: tarsAppliedSkills(agent),
          usage: turnUsage,
          threadFiles: getTarsTurnFiles(req),
          memoryContext: await getTarsMemoryAudit(req),
          toolMemory: getTarsToolMemoryAudit(req, agentId),
          knowledgeBases: await listTurnKnowledgeBases(
            tarsId,
            agent,
            toolNames,
            req.body?.ephemeralAgent,
            input.domainId,
          ),
          toolAuditTrace: getTarsToolAuditTrace(req),
          failedToolCalls,
          toolUsage,
          attachments: input.attachments,
        }),
      };
      const delivery: TarsMirrorDelivery = {
        tarsId,
        userId,
        conversationId,
        existingTarsConversationId: input.existingTarsConversationId,
        title: mirroredTitle(req, input.title),
        replayOf,
        questionId: turn.response?.parentMessageId,
        newConversation: {
          domainId: input.domainId,
          modelName: model,
          systemInstruction: req.body?.promptPrefix ?? null,
        },
        message,
      };
      let delivered: boolean;
      try {
        delivered = await deliverTarsMirror(deps, delivery);
      } catch (error) {
        // pwc_tars down or slow: keep the turn and send it again later.
        if (await deferTarsWrite('mirror', delivery, error)) {
          return;
        }
        throw error;
      }
      if (!delivered) {
        return;
      }
      /**
       * Only a finished turn teaches anything; a stopped or failed one may be half an answer. A
       * replay never does: its question and history are someone else's, not this user's.
       */
      if (
        status === TARS_MESSAGE_STATUS.success &&
        req.body?.compact !== true &&
        replayOf == null
      ) {
        await scheduleTarsMemoryUpdate(req, {
          conversationId,
          query: textOf(input.query),
          response: turnFields.response,
          history,
          model,
          messageId: input.messageId,
          domainId: input.domainId,
          config: req.config?.config?.tars?.memoryAssist,
          getRoleByName: deps.getRoleByName,
        });
        const { toolCalls: traceToolCalls, failedToolCalls: traceFailedToolCalls } =
          extractTarsTraceToolCalls(message.trace, failedToolCalls);
        await scheduleTarsToolMemoryLearn(req, {
          agentId,
          conversationId,
          messageId: input.messageId,
          query: textOf(input.query),
          response: turnFields.response,
          history,
          model,
          domainId: input.domainId,
          toolCalls: traceToolCalls,
          failedToolCalls: traceFailedToolCalls,
          yamlConfig: req.config?.config?.tars?.toolMemory,
        });
      }
    } catch (error) {
      logger.error('[mirrorChatToTars] Failed to mirror conversation to pwc_tars', error);
    }
  };
}
