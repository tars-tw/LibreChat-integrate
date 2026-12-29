const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const {
  isTarsConfigured,
  createTarsChatMirror,
  deleteTarsConversation,
  mirrorTarsMessageFeedback,
  toTarsResumedTurnMirror,
  withTarsMessageDeletion,
  markTarsConversationsDeleted,
  deleteTarsConversationMemories,
} = require('@librechat/api');
const {
  getAgent,
  getConvo,
  saveConvo,
  getMessage,
  getMessages,
  getRoleByName,
} = require('~/models');

let chatMirror;

/**
 * Mirrors a finished, stopped or failed chat turn into pwc_tars; never rejects (see
 * `createTarsChatMirror`). Built on first use with `?.` because upstream specs mock
 * `@librechat/api` without it, and a throw here would break the chat controller.
 */
function mirrorChatToTars(req, input) {
  chatMirror ??= createTarsChatMirror?.({
    getAgent,
    getConvo,
    saveConvo,
    getMessages,
    getRoleByName,
  });
  return chatMirror?.(req, input);
}

/**
 * Mirrors a turn that paused for human review once the resume route finishes it (see
 * `toTarsResumedTurnMirror`). Never rejects.
 */
function mirrorResumedTurnToTars(req, finished) {
  const input = toTarsResumedTurnMirror?.(finished);
  return input ? mirrorChatToTars(req, input) : undefined;
}

/**
 * Best-effort mirror of a LibreChat conversation deletion into pwc_tars. Given the
 * linked `tarsConversationId` (resolved before the LibreChat doc is removed),
 * soft-deletes the pwc_tars conversation. Never throws.
 */
async function mirrorDeleteToTars(req, tarsConversationId) {
  try {
    const tarsId = req?.user?.tarsId;
    if (!isTarsConfigured() || !tarsId || !tarsConversationId) {
      return;
    }
    await deleteTarsConversation(tarsId, tarsConversationId);
  } catch (error) {
    logger.error('[mirrorDeleteToTars] Failed to delete pwc_tars conversation', error);
  }
}

/**
 * Collects the linked pwc_tars conversation ids for the LibreChat conversations that
 * a delete operation will remove (matching `filter`, scoped to the user). Must be
 * called BEFORE the LibreChat docs are deleted. Returns [] for non-tars users.
 */
async function collectTarsConversationIds(userId, filter = {}) {
  try {
    const Conversation = mongoose.models.Conversation;
    if (!Conversation) {
      return [];
    }
    const rows = await Conversation.find(
      { ...filter, user: userId, tarsConversationId: { $exists: true, $ne: null } },
      'tarsConversationId',
    ).lean();
    return rows.map((row) => row.tarsConversationId).filter(Boolean);
  } catch (error) {
    logger.error('[collectTarsConversationIds] Failed to collect pwc_tars conversation ids', error);
    return [];
  }
}

/**
 * Mirrors LibreChat conversation deletions into pwc_tars, whose audit report keeps showing
 * them; one pwc_tars cannot take is sent again later (see `markTarsConversationsDeleted`).
 * Never throws.
 */
async function mirrorDeleteManyToTars(req, tarsConversationIds) {
  try {
    const tarsId = req?.user?.tarsId;
    if (!isTarsConfigured() || !tarsId || !tarsConversationIds?.length) {
      return;
    }
    await markTarsConversationsDeleted(tarsId, tarsConversationIds);
  } catch (error) {
    logger.error('[mirrorDeleteManyToTars] Failed to delete pwc_tars conversations', error);
  }
}

/**
 * Clears what deleted conversations left in pwc_tars's memory. Takes LibreChat's own ids,
 * which memory is stored under, not the linked `tarsConversationId`. Never throws; `?.`
 * because upstream specs mock `@librechat/api` without it.
 */
function forgetTarsConversations(req, conversationIds) {
  return deleteTarsConversationMemories?.(req?.user?.tarsId, conversationIds);
}

/**
 * LibreChat's own message deletion, which also marks the turn deleted in pwc_tars so the audit
 * report shows it (see `withTarsMessageDeletion`). `?.` because upstream specs mock
 * `@librechat/api` without it.
 */
function deleteMessageWithTars(req, deleteMessage) {
  return (
    withTarsMessageDeletion?.({ getConvo, getMessages }, req?.user?.tarsId, deleteMessage) ??
    deleteMessage
  );
}

/**
 * The message's feedback before a change, which the pwc_tars feedback mirror compares
 * against. Read only for pwc_tars-linked users; never throws.
 */
async function getTarsFeedbackBaseline(req, messageId) {
  if (!isTarsConfigured() || !req?.user?.tarsId) {
    return null;
  }
  try {
    return (await getMessage({ user: req.user.id, messageId }))?.feedback ?? null;
  } catch (error) {
    logger.error('[getTarsFeedbackBaseline] Failed to read the previous feedback', error);
    return null;
  }
}

/**
 * Best-effort mirror of a LibreChat like/dislike (and the chosen tag / comment) into pwc_tars
 * `message_feedback`, keyed by the linked pwc_tars conversation. Never throws.
 */
async function mirrorFeedbackToTars(req, { conversationId, messageId, previous, feedback }) {
  try {
    await mirrorTarsMessageFeedback(
      { tarsId: req?.user?.tarsId, messageId, previous, feedback },
      async () => (await getConvo(req.user.id, conversationId))?.tarsConversationId,
    );
  } catch (error) {
    logger.error('[mirrorFeedbackToTars] Failed to send feedback to pwc_tars', error);
  }
}

module.exports = {
  mirrorChatToTars,
  mirrorResumedTurnToTars,
  mirrorFeedbackToTars,
  getTarsFeedbackBaseline,
  mirrorDeleteToTars,
  mirrorDeleteManyToTars,
  deleteMessageWithTars,
  forgetTarsConversations,
  collectTarsConversationIds,
};
