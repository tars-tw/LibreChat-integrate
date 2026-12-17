import { TARS_REPLAY_SETTINGS } from 'librechat-data-provider';
import { logger, stripMessageUIResourceMarkers } from '@librechat/data-schemas';
import type {
  TTarsConfig,
  TTarsReplayFile,
  TTarsMessageTrace,
  TTarsReplayMessage,
  TMessageContentParts,
  TTarsReplaySettings,
} from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { GetReplayMessages, TarsReplayCopy } from './thread';
import type { TarsReplayFileDeps } from './files';
import {
  copyTarsReplayThread,
  loadTarsReplayThread,
  countTarsReplayToolCalls,
  TARS_REPLAY_MAX_MESSAGES,
} from './thread';
import {
  copyTarsReplayFiles,
  countTarsReplayFiles,
  planTarsReplayFiles,
  tarsReplayFilesConfig,
} from './files';
import { isConversationImportError } from '~/conversations/import';
import { isContentFilterError } from '~/middleware/contentFilter';
import { isReplayId, isTarsMessageReplayEnabled } from './source';
import { sendTarsAuditError } from '../audit';

const MAX_TITLE_CHARS = 200;

/** The part of LibreChat's import builder a replay needs; it holds the content policy and retention. */
export interface TarsReplayBuilder {
  startConversation: (endpoint: string) => void;
  saveMessage: (message: {
    text: string;
    content?: TMessageContentParts[];
    files?: TTarsReplayFile[];
    quotes?: string[];
    sender: string;
    isCreatedByUser: boolean;
    isUserSubmitted: boolean;
    model?: string;
  }) => void;
  finishConversation: (
    title: string,
    createdAt: Date,
    settings: TTarsReplaySettings & { tarsReplayOf: string },
  ) => { conversation: { conversationId: string } };
  saveBatch: () => Promise<void>;
}

/** The app config the route loads ahead of both handlers. */
export type TarsReplayHttpRequest = Request & {
  user?: { id?: string; tenantId?: string };
  config?: { config?: { tars?: Partial<TTarsConfig> } };
};

export interface TarsReplayDeps<TRequest extends TarsReplayHttpRequest> {
  createBuilder: (req: TRequest) => TarsReplayBuilder;
  getMessages: GetReplayMessages;
  /** The message's audit trace; rejects unless the caller may read it. */
  readTrace: (req: TRequest, messageId: string) => Promise<TTarsMessageTrace>;
  files: TarsReplayFileDeps<TRequest>;
}

type Handler<TRequest> = (req: TRequest, res: Response) => Promise<Response | void>;

export interface TarsReplayHandlers<TRequest extends Request> {
  describe: Handler<TRequest>;
  create: Handler<TRequest>;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

function readMessages(value: unknown): TTarsReplayMessage[] | null {
  if (!Array.isArray(value) || value.length > TARS_REPLAY_MAX_MESSAGES) {
    return null;
  }
  const valid = value.every(
    (item) => (item?.role === 'user' || item?.role === 'assistant') && isText(item.text),
  );
  return valid ? (value as TTarsReplayMessage[]) : null;
}

function readSettings(value: unknown): TTarsReplaySettings | null {
  const source = (value ?? {}) as Record<string, unknown>;
  if (!isText(source.endpoint)) {
    return null;
  }
  const settings: TTarsReplaySettings = { endpoint: source.endpoint };
  for (const key of TARS_REPLAY_SETTINGS) {
    const setting = source[key];
    if (isText(setting)) {
      settings[key] = setting;
    }
  }
  return settings;
}

const fromTrace = ({ role, text }: TTarsReplayMessage): TarsReplayCopy =>
  role === 'user'
    ? { fromUser: true, text }
    : { fromUser: false, text: stripMessageUIResourceMarkers(text, false) ?? '' };

export function createTarsReplayHandlers<TRequest extends TarsReplayHttpRequest>({
  createBuilder,
  getMessages,
  readTrace,
  files,
}: TarsReplayDeps<TRequest>): TarsReplayHandlers<TRequest> {
  /** Reading the trace is what establishes that the caller may audit this message. */
  async function loadSource(req: TRequest, messageId: string) {
    const trace = await readTrace(req, messageId);
    const thread = await loadTarsReplayThread(messageId, getMessages);
    const plan = await planTarsReplayFiles({
      trace,
      thread,
      findFiles: files.findFiles,
      maxTotalBytes: tarsReplayFilesConfig(req.config?.config?.tars).maxTotalBytes,
    });
    return { thread, plan };
  }

  const plannedFilesOf =
    (plan: Awaited<ReturnType<typeof planTarsReplayFiles>>) =>
    (messageId: string): TTarsReplayFile[] =>
      (plan.earlier.get(messageId) ?? [])
        .flatMap((id) => plan.files.get(id) ?? [])
        .map(({ file_id, filename, type, filepath, bytes }) => ({
          file_id,
          filename,
          type: type ?? '',
          filepath: filepath ?? '',
          bytes: bytes ?? 0,
        }));

  /** What the audited turn's earlier conversation still holds, for the reader to choose from. */
  async function describe(req: TRequest, res: Response): Promise<Response | void> {
    try {
      const { thread, plan } = await loadSource(req, req.params.messageId);
      const copies = copyTarsReplayThread(thread?.earlier ?? [], {
        tools: true,
        filesOf: plannedFilesOf(plan),
      });
      return res.json({
        available: thread != null,
        messages: copies.length,
        textMessages: copies.filter(({ text }) => text).length,
        toolCalls: countTarsReplayToolCalls(copies),
        files: countTarsReplayFiles(plan),
        picks: thread?.question.picks ?? null,
      });
    } catch (error) {
      logger.error('[tars/replay] Could not read the earlier conversation', error);
      return sendTarsAuditError(res, error, 'message_not_found');
    }
  }

  /**
   * Starts a conversation of the caller's own holding the messages an audited turn followed, so
   * the turn can be asked again in context, and copies its files to the caller. The messages come
   * from LibreChat's own copy; when that is gone, the trace's text stands in. Without earlier
   * messages only the question's files are copied, for a new chat to open with. Nothing here
   * reaches pwc_tars: only a turn that runs is mirrored, so the copied messages are not counted a
   * second time in the audit report.
   */
  async function create(req: TRequest, res: Response): Promise<Response | void> {
    const withFiles = req.body?.files === true;
    const messages = readMessages(req.body?.messages);
    const settings = readSettings(req.body?.settings);
    const title = isText(req.body?.title) ? req.body.title.slice(0, MAX_TITLE_CHARS) : '';
    const tarsReplayOf = req.body?.replayOf;
    const empty = messages?.length === 0 && !withFiles;
    if (!messages || empty || !settings || !isReplayId(tarsReplayOf)) {
      return res.status(400).json({
        error: 'Messages or files, an endpoint and the replayed message are required',
      });
    }
    let source: Awaited<ReturnType<typeof loadSource>>;
    try {
      source = await loadSource(req, tarsReplayOf);
    } catch (error) {
      logger.error('[tars/replay] Could not read the earlier conversation', error);
      return sendTarsAuditError(res, error, 'message_not_found');
    }
    const { thread, plan } = source;
    const withHistory = messages.length > 0;
    const withTools = req.body?.tools === true;
    const hasEarlier =
      withHistory &&
      (thread?.earlier.length
        ? copyTarsReplayThread(thread.earlier, {
            tools: withTools,
            ...(withFiles && { filesOf: plannedFilesOf(plan) }),
          }).length > 0
        : messages.length > 0);
    try {
      const wanted = new Set([
        ...plan.question,
        ...(hasEarlier ? [...plan.earlier.values()].flat() : []),
      ]);
      const { copies: copied, failed } = await copyTarsReplayFiles(
        req,
        withFiles ? [...wanted].flatMap((id) => plan.files.get(id) ?? []) : [],
        tarsReplayFilesConfig(req.config?.config?.tars),
        files,
      );
      const copiesOf = (ids: string[] = []) => ids.flatMap((id) => copied.get(id) ?? []);
      const reply = {
        files: copiesOf(plan.question),
        fileCount: copied.size,
        missingFiles: failed,
      };
      if (!hasEarlier) {
        return res.status(201).json({ conversationId: null, messages: 0, toolCalls: 0, ...reply });
      }

      const copies = thread?.earlier.length
        ? copyTarsReplayThread(thread.earlier, {
            tools: withTools,
            filesOf: (messageId) => copiesOf(plan.earlier.get(messageId)),
          })
        : messages.map(fromTrace);
      if (copies.length === 0) {
        return res.status(201).json({ conversationId: null, messages: 0, toolCalls: 0, ...reply });
      }
      const builder = createBuilder(req);
      builder.startConversation(settings.endpoint);
      for (const { fromUser, text, content, files: attached, quotes } of copies) {
        builder.saveMessage({
          text,
          ...(content && { content }),
          ...(attached && { files: attached }),
          ...(quotes && { quotes }),
          sender: fromUser ? 'User' : 'AI',
          isCreatedByUser: fromUser,
          isUserSubmitted: true,
          ...(!fromUser && { model: settings.agent_id ?? settings.model }),
        });
      }
      const { conversation } = builder.finishConversation(title, new Date(), {
        ...settings,
        tarsReplayOf,
      });
      await builder.saveBatch();
      return res.status(201).json({
        conversationId: conversation.conversationId,
        messages: copies.length,
        toolCalls: countTarsReplayToolCalls(copies),
        ...reply,
      });
    } catch (error) {
      if (isContentFilterError(error) || isConversationImportError(error)) {
        return res.status(error.statusCode).json(error.body);
      }
      logger.error('[tars/replay] Could not copy the earlier conversation', error);
      return res.status(500).json({ error: 'Could not copy the earlier conversation' });
    }
  }

  const whenEnabled =
    (handler: Handler<TRequest>): Handler<TRequest> =>
    async (req, res) =>
      isTarsMessageReplayEnabled(req.config?.config?.tars)
        ? handler(req, res)
        : res.status(404).json({ error: 'Replaying messages is turned off' });

  return { describe: whenEnabled(describe), create: whenEnabled(create) };
}
