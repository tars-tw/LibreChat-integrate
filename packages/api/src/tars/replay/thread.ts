import { ContentTypes } from 'librechat-data-provider';
import { sanitizeUIResourceContent, stripMessageUIResourceMarkers } from '@librechat/data-schemas';
import type {
  TMessage,
  TTarsReplayFile,
  TTarsReplayPicks,
  TMessageContentParts,
} from 'librechat-data-provider';
import { tarsMessageText } from '../plugins/context';

type StoredMessage = Pick<
  TMessage,
  | 'messageId'
  | 'parentMessageId'
  | 'conversationId'
  | 'isCreatedByUser'
  | 'text'
  | 'content'
  | 'attachments'
  | 'files'
  | 'quotes'
  | 'manualSkills'
  | 'reasoningOverride'
> & { user?: string };

/** More than any trace holds: pwc_tars keeps a turn's last 20 messages. */
export const TARS_REPLAY_MAX_MESSAGES = 100;

const TARGET_FIELDS = 'messageId parentMessageId conversationId user';
const THREAD_FIELDS =
  'messageId parentMessageId conversationId isCreatedByUser text content attachments files quotes manualSkills reasoningOverride';

export type GetReplayMessages = (
  filter: { messageId: string } | { conversationId: string; user: string },
  select: string,
) => Promise<StoredMessage[]>;

/** One earlier message as it is copied; `content` only on a reply that called tools. */
export interface TarsReplayCopy {
  fromUser: boolean;
  text: string;
  content?: TMessageContentParts[];
  files?: TTarsReplayFile[];
  quotes?: string[];
}

/** What LibreChat still holds of the conversation an audited reply belongs to. */
export interface TarsReplayThread {
  /** The user whose conversation it is. */
  owner: string;
  question: { fileIds: string[]; picks: TTarsReplayPicks };
  /** The messages before the question, oldest first. */
  earlier: StoredMessage[];
}

export function fileIdsOf(
  files: readonly ({ file_id?: string } | null)[] | null | undefined,
): string[] {
  return [...new Set((files ?? []).flatMap((file) => (file?.file_id ? [file.file_id] : [])))];
}

type StoredPart = NonNullable<TMessage['content']>[number];

const toolCallOf = (part: StoredPart) =>
  part?.type === ContentTypes.TOOL_CALL ? part.tool_call : undefined;

/**
 * The reply's answer and tool calls, as the next turn's model was given them. Thinking, sign-in
 * links and everything else belonging to the original run stay behind.
 */
function replyContent(message: StoredMessage): TMessageContentParts[] {
  const parts = Array.isArray(message.content) ? message.content : [];
  return parts.flatMap((part) => {
    if (part?.type === ContentTypes.TEXT) {
      return [sanitizeUIResourceContent([part]) as TMessageContentParts[]].flat();
    }
    const call = toolCallOf(part);
    if (!call || typeof call !== 'object' || !('name' in call) || !call.name) {
      return [];
    }
    const { id, name, args } = call;
    const output = 'output' in call ? call.output : undefined;
    return [
      {
        type: ContentTypes.TOOL_CALL,
        tool_call: { id, name, args, type: 'tool_call', output: output ?? '', progress: 1 },
      } as TMessageContentParts,
    ];
  });
}

/**
 * The stored messages an audited reply followed, with what its question had attached.
 * Null when LibreChat no longer holds the conversation; pwc_tars keeps its audit copy regardless.
 * The caller must already have established that the reader may audit this message.
 */
export async function loadTarsReplayThread(
  messageId: string,
  getMessages: GetReplayMessages,
): Promise<TarsReplayThread | null> {
  const [reply] = await getMessages({ messageId }, TARGET_FIELDS);
  if (!reply?.conversationId || !reply.user) {
    return null;
  }
  const rows = await getMessages(
    { conversationId: reply.conversationId, user: reply.user },
    THREAD_FIELDS,
  );
  const byId = new Map(rows.map((row) => [row.messageId, row]));
  const question = byId.get(reply.parentMessageId ?? '');
  if (!question) {
    return null;
  }
  /** Up the one branch: a regenerated reply beside it was never part of this turn. */
  const thread: StoredMessage[] = [];
  let cursor = byId.get(question.parentMessageId ?? '');
  while (cursor && !thread.includes(cursor) && thread.length < TARS_REPLAY_MAX_MESSAGES) {
    thread.push(cursor);
    cursor = byId.get(cursor.parentMessageId ?? '');
  }
  return {
    owner: String(reply.user),
    question: {
      fileIds: fileIdsOf(question.files),
      picks: {
        quotes: question.quotes ?? [],
        manualSkills: question.manualSkills ?? [],
        /** A turn without a pick of its own ran at the level its branch last picked. */
        reasoning:
          [question, ...thread].find((row) => row.isCreatedByUser && row.reasoningOverride != null)
            ?.reasoningOverride ?? null,
      },
    },
    earlier: thread.reverse(),
  };
}

/** The earlier messages to copy; a file or tool result the reader left behind stays out. */
export function copyTarsReplayThread(
  thread: StoredMessage[],
  {
    tools,
    filesOf = () => [],
  }: { tools: boolean; filesOf?: (messageId: string) => TTarsReplayFile[] },
): TarsReplayCopy[] {
  return thread.flatMap((message): TarsReplayCopy[] => {
    const text = stripMessageUIResourceMarkers(tarsMessageText(message), false) ?? '';
    if (message.isCreatedByUser) {
      const files = filesOf(message.messageId);
      const quotes = message.quotes ?? [];
      return text || files.length > 0 || quotes.length > 0
        ? [
            {
              fromUser: true,
              text,
              ...(files.length > 0 && { files }),
              ...(quotes.length > 0 && { quotes }),
            },
          ]
        : [];
    }
    const content = tools ? replyContent(message) : [];
    if (content.some(toolCallOf)) {
      return [{ fromUser: false, text, content }];
    }
    return text ? [{ fromUser: false, text }] : [];
  });
}

export const countTarsReplayToolCalls = (copies: TarsReplayCopy[]): number =>
  copies.reduce((sum, { content }) => sum + (content?.filter(toolCallOf).length ?? 0), 0);
