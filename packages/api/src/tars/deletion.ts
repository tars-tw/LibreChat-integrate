import { logger } from '@librechat/data-schemas';
import { TarsRequestError, isTarsConfigured, tarsFetch } from './client';
import { deleteTarsConversations } from './mirror';
import { deferTarsWrite } from './outbox';

/** One mirrored turn to mark deleted, as it is sent to pwc_tars and kept for a retry. */
export interface TarsMessageDeletion {
  tarsId: string;
  /** LibreChat's response messageId, which the chat mirror also uses as the pwc_tars message id. */
  messageId: string;
}

/** The message a user deletes, as the delete route passes it on. */
export interface DeletedMessageScope {
  user: string;
  conversationId: string;
  messageId: string;
}

/** The LibreChat storage that tells which mirrored turns a deleted message belongs to. */
export interface TarsMessageDeletionDeps {
  getConvo: (
    userId: string,
    conversationId: string,
  ) => Promise<{ tarsConversationId?: string | null } | null>;
  getMessages: (
    filter: {
      user: string;
      conversationId: string;
      $or: Array<{ messageId: string } | { parentMessageId: string }>;
    },
    select: string,
  ) => Promise<Array<{ messageId: string; isCreatedByUser?: boolean }>>;
}

/**
 * The pwc_tars rows a deleted message belongs to. pwc_tars keeps a question and its answer as one
 * row under the answer's id, so a deleted question stands for every answer it got (a regenerate
 * adds one). Read before the deletion, which moves the answers up to the question's own parent.
 * A conversation the chat mirror never linked (an imported one) has none.
 */
async function findMirroredTurns(
  deps: TarsMessageDeletionDeps,
  { user, conversationId, messageId }: DeletedMessageScope,
): Promise<string[]> {
  const convo = await deps.getConvo(user, conversationId);
  if (!convo?.tarsConversationId) {
    return [];
  }
  const rows = await deps.getMessages(
    { user, conversationId, $or: [{ messageId }, { parentMessageId: messageId }] },
    'messageId isCreatedByUser',
  );
  const deleted = rows.find((row) => row.messageId === messageId);
  if (!deleted) {
    return [];
  }
  if (!deleted.isCreatedByUser) {
    return [messageId];
  }
  return rows.filter((row) => !row.isCreatedByUser).map((row) => row.messageId);
}

/**
 * Soft-deletes a mirrored turn in pwc_tars (`DELETE /api/message/delete_message/:id`): the audit
 * report keeps its content and shows it as deleted. A row pwc_tars does not find is done with,
 * since it answers the same for one already deleted. Throws on any other failure.
 */
export async function deliverTarsMessageDeletion(
  { tarsId, messageId }: TarsMessageDeletion,
  baseUrl?: string,
): Promise<void> {
  try {
    await tarsFetch(`/api/message/delete_message/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
      asUser: tarsId,
      baseUrl,
    });
  } catch (error) {
    if (error instanceof TarsRequestError && error.status === 404) {
      return;
    }
    throw error;
  }
}

/** Marks turns deleted in pwc_tars, keeping what fails for a retry. Never throws. */
export async function markTarsMessagesDeleted(tarsId: string, messageIds: string[]): Promise<void> {
  await Promise.all(
    messageIds.map(async (messageId) => {
      const deletion: TarsMessageDeletion = { tarsId, messageId };
      try {
        await deliverTarsMessageDeletion(deletion);
      } catch (error) {
        if (!(await deferTarsWrite('message_deletion', deletion, error))) {
          logger.error('[tarsDeletion] Failed to mark a message deleted in pwc_tars', error);
        }
      }
    }),
  );
}

/** Conversations to mark deleted, as they are sent to pwc_tars and kept for a retry. */
export interface TarsConversationDeletion {
  tarsId: string;
  /** pwc_tars's own conversation ids (`tarsConversationId`). */
  conversationIds: string[];
}

/** Soft-deletes the conversations and their messages in pwc_tars; safe to repeat. Throws as the call does. */
export function deliverTarsConversationDeletion({
  tarsId,
  conversationIds,
}: TarsConversationDeletion): Promise<void> {
  return deleteTarsConversations(tarsId, conversationIds);
}

/**
 * Marks conversations deleted in pwc_tars, where the audit report keeps showing them. What fails
 * is kept for a retry, so a deletion made while pwc_tars was down still shows. Never throws.
 */
export async function markTarsConversationsDeleted(
  tarsId: string,
  conversationIds: string[],
): Promise<void> {
  const deletion: TarsConversationDeletion = { tarsId, conversationIds };
  try {
    await deliverTarsConversationDeletion(deletion);
  } catch (error) {
    if (!(await deferTarsWrite('conversation_deletion', deletion, error))) {
      logger.error('[tarsDeletion] Failed to mark conversations deleted in pwc_tars', error);
    }
  }
}

/**
 * Wraps LibreChat's message deletion so the audit report shows the turn as deleted. Only a
 * deletion that went through is passed on, and the user does not wait for pwc_tars; a refused
 * or failed one leaves the audit record as it was. Accounts without a pwc_tars id, or a server
 * without pwc_tars, delete as before.
 */
export function withTarsMessageDeletion<TReason, TArgs extends unknown[]>(
  deps: TarsMessageDeletionDeps,
  tarsId: string | null | undefined,
  remove: (scope: DeletedMessageScope, ...args: TArgs) => Promise<TReason | undefined>,
): (scope: DeletedMessageScope, ...args: TArgs) => Promise<TReason | undefined> {
  if (!tarsId || !isTarsConfigured()) {
    return remove;
  }
  return async (scope, ...args) => {
    let messageIds: string[] = [];
    try {
      messageIds = await findMirroredTurns(deps, scope);
    } catch (error) {
      logger.error('[tarsDeletion] Failed to find the pwc_tars rows of a message', error);
    }
    const refused = await remove(scope, ...args);
    if (refused == null) {
      void markTarsMessagesDeleted(tarsId, messageIds);
    }
    return refused;
  };
}
