const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  fetchTarsAuditReport,
  fetchTarsMessageTrace,
  sendTarsAuditError,
  nameTarsMessageTrace,
  fetchTarsAuditFilterOptions,
  TARS_AGENT_HISTORY_FIELDS,
  createTarsAuditDocumentHandler,
  createTarsReplayHandlers,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess, configMiddleware } = require('~/server/middleware');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { createImportBatchBuilder } = require('~/server/utils/import/importBatchBuilder');
const { getSkillDbMethods } = require('~/server/services/Endpoints/agents/skillDeps');
const { getRetentionExpiry } = require('~/server/services/Files/retention');
const { getFileStrategy } = require('~/server/utils/getFileStrategy');
const db = require('~/models');
const { relayTarsError } = require('./relay');

/** Admins, and anyone whose role (own or an enabled group's) was given this page. */
const requireMessageAudit = requireTarsMenuAccess('audit.messages');

const router = express.Router();

/** The audit report names agents, and their knowledge bases, from LibreChat's own store;
 *  pwc_tars holds only their ids. */
const agentDirectory = {
  findAgents: (ids) =>
    db.getAgents(ids ? { id: { $in: ids } } : {}, 'id name tars_knowledge_bases tools'),
  findAgentHistory: async (id) =>
    (await db.getAgents({ id }, TARS_AGENT_HISTORY_FIELDS))[0] ?? null,
  findSkills: async (ids) =>
    (await getSkillDbMethods().listSkillsByAccess({ accessibleIds: ids, limit: 100 })).skills,
};

/** Only string ids survive; pwc_tars builds SQL `IN` clauses from these. */
const toIdList = (value) =>
  Array.isArray(value) ? value.filter((id) => id != null && id !== '').map(String) : [];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

router.use('/audit/messages', requireJwtAuth);
router.use('/audit/memory-documents', requireJwtAuth);

/**
 * @route GET /api/tars/audit/messages/options
 * @desc Users, agents and knowledge bases for the audit filter bar.
 * @access Menu grant (audit.messages)
 */
router.get('/audit/messages/options', requireMessageAudit, async (req, res) => {
  try {
    const options = await fetchTarsAuditFilterOptions(req.user.tarsId, agentDirectory);
    return res.json(options);
  } catch (error) {
    logger.error('[GET /api/tars/audit/messages/options] Failed', error);
    return relayTarsError(res, error, 'Failed to load audit filter options');
  }
});

/**
 * @route POST /api/tars/audit/messages
 * @desc Message audit report for a date range. POST because the filter set —
 *       multi-select user, agent and knowledge-base ids plus a free-text keyword — does
 *       not fit a query string, matching the pwc_tars endpoint it fronts.
 * @access Menu grant (audit.messages)
 */
router.post('/audit/messages', requireMessageAudit, async (req, res) => {
  const { start_date: startDate, end_date: endDate } = req.body ?? {};

  /** Checked here so an obvious typo never costs a full table scan upstream. */
  if (!DATE_PATTERN.test(startDate ?? '') || !DATE_PATTERN.test(endDate ?? '')) {
    return res.status(400).json({ error: 'A start and end date in YYYY-MM-DD form are required' });
  }
  if (startDate > endDate) {
    return res.status(400).json({ error: 'The start date must not be after the end date' });
  }

  try {
    const report = await fetchTarsAuditReport(
      req.user.tarsId,
      {
        start_date: startDate,
        end_date: endDate,
        filter_user_ids: toIdList(req.body?.filter_user_ids),
        knowledge_base_ids: toIdList(req.body?.knowledge_base_ids),
        agent_ids: toIdList(req.body?.agent_ids),
        query_filter: (req.body?.query_filter ?? '').trim(),
      },
      agentDirectory,
    );
    return res.json(report);
  } catch (error) {
    logger.error('[POST /api/tars/audit/messages] Failed', error);
    return relayTarsError(res, error, 'Failed to run the message audit report');
  }
});

/**
 * @route GET /api/tars/audit/messages/:messageId/trace
 * @desc One message's execution trace for the audit timeline. The app config names its MCP servers.
 * @access Menu grant (audit.messages)
 */
router.get(
  '/audit/messages/:messageId/trace',
  requireMessageAudit,
  configMiddleware,
  async (req, res) => {
    try {
      const trace = await fetchTarsMessageTrace(req.user.tarsId, req.params.messageId);
      return res.json(
        await nameTarsMessageTrace(req.user.tarsId, trace, {
          directory: agentDirectory,
          mcpConfig: req.config?.mcpConfig,
        }),
      );
    } catch (error) {
      logger.error('[GET /api/tars/audit/messages/:messageId/trace] Failed', error);
      return sendTarsAuditError(res, error, 'message_not_found');
    }
  },
);

const replay = createTarsReplayHandlers({
  createBuilder: (req) =>
    createImportBatchBuilder(
      req.user.id,
      req.config?.interfaceConfig,
      req.config?.filters,
      req.config?.messageFilter?.pii,
    ),
  getMessages: db.getMessages,
  readTrace: (req, messageId) => fetchTarsMessageTrace(req.user.tarsId, messageId),
  files: {
    findFiles: (fileIds) => db.getFiles({ file_id: { $in: fileIds } }),
    readText: async (fileId) =>
      (await db.getFiles({ file_id: fileId }, null, { text: 1 }))?.[0]?.text,
    getStorage: getStrategyFunctions,
    chooseSource: (req, isImage) => getFileStrategy(req.config, { isImage }),
    findFileById: db.findFileById,
    createFile: db.createFile,
    getRetentionExpiry,
  },
});

/**
 * @route GET /api/tars/audit/messages/:messageId/replay
 * @desc How much of the conversation and attachments of an audited turn can still be copied.
 * @access Menu grant (audit.messages)
 */
router.get(
  '/audit/messages/:messageId/replay',
  requireMessageAudit,
  configMiddleware,
  replay.describe,
);

/**
 * @route POST /api/tars/audit/messages/replay
 * @desc Copies the messages an audited turn followed, and its attachments, to the caller.
 * @access Menu grant (audit.messages)
 */
router.post('/audit/messages/replay', requireMessageAudit, configMiddleware, replay.create);

const sendAuditDocument = createTarsAuditDocumentHandler({
  findFile: async (fileId) => (await db.getFiles({ file_id: fileId }))?.[0] ?? null,
  readText: async (file) => (await db.getFiles({ _id: file._id }, null, { text: 1 }))?.[0]?.text,
  getDownloadStream: (source) => getStrategyFunctions(source).getDownloadStream,
});

/**
 * @route GET /api/tars/audit/memory-documents/:documentId
 * @desc A file an audited trace names: a LibreChat attachment by its `file_id`,
 *       else a pwc_tars long-term-memory document. Storage reads the app config.
 * @access Menu grant (audit.messages)
 */
router.get(
  '/audit/memory-documents/:documentId',
  requireMessageAudit,
  configMiddleware,
  sendAuditDocument,
);

module.exports = router;
