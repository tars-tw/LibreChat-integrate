const express = require('express');
const { PermissionBits } = require('librechat-data-provider');
const {
  getAgentListAccess,
  createTarsEdaHandlers,
  getTarsEdaMaxUploadBytes,
  resolveTarsChatPromptAgent,
} = require('@librechat/api');
const { checkPermission, findAccessibleResources } = require('~/server/services/PermissionService');
const { requireJwtAuth, configMiddleware } = require('~/server/middleware');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { createTarsUpload } = require('./upload');
const { getAgent, getAgents } = require('~/models');

const router = express.Router();

/**
 * The tools of a saved agent the caller may view (owner, shared to them or their group,
 * public, or a role that manages all agents): the same rule that lists an agent's prompts
 * in chat. An agent's schematic data is reached only through this.
 */
const findAgentTools = async (req, agentId) => {
  let found = null;
  const agent = await resolveTarsChatPromptAgent(req.user, agentId, {
    getAgent: async (search) => (found = await getAgent(search)),
    hasCapability,
    checkPermission,
  });
  return agent ? (found?.tools ?? []) : null;
};

/**
 * The saved agents the caller may view that carry any of the tools, by the same access the
 * agent list uses (a role that manages all agents sees its tenant's). The list itself cannot
 * answer this: it hides each agent's tools.
 */
const listAgentsWithTools = async (req, toolNames) => {
  const { accessibleIds } = await getAgentListAccess(req.user, PermissionBits.VIEW, {
    hasCapability,
    findAccessibleResources,
  });
  const scope =
    accessibleIds === null
      ? { tenantId: req.user.tenantId ?? null }
      : { _id: { $in: accessibleIds } };
  return getAgents({ ...scope, tools: { $in: toolNames } }, { id: 1, name: 1, tools: 1 });
};

const handlers = createTarsEdaHandlers({ findAgentTools, listAgentsWithTools });

/** Reads the upload limit per request, since `tars.eda.maxUploadBytes` comes from the app config. */
const uploadFiles = (req, res, next) =>
  createTarsUpload({ fileSize: getTarsEdaMaxUploadBytes(req.config?.config?.tars) }).array('files')(
    req,
    res,
    next,
  );

/** `configMiddleware` resolves `tars.eda.enabled`, which switches the API off with the screens. */
router.use('/eda', requireJwtAuth, configMiddleware);

/**
 * Every route takes the data's owner as `agent_id` (a saved agent the caller may view) or
 * `domain_id` (a brain); the by-id routes take `agent_id` for a row an agent owns.
 * @route GET /api/tars/eda/agents
 * @desc The saved agents the caller may view that carry a schematic tool, with their screens.
 * @route GET /api/tars/eda/records?domain_id=
 * @desc A brain's or an agent's schematic-to-netlist conversions.
 * @route GET /api/tars/eda/records/:id/download
 * @desc One conversion's result zip.
 * @route DELETE /api/tars/eda/records/:id
 * @desc Deletes one conversion and its zip.
 * @route GET /api/tars/eda/files?domain_id=
 * @desc A brain's schematic library.
 * @route POST /api/tars/eda/files?domain_id=
 * @desc Adds files to the library.
 * @route GET /api/tars/eda/files/:id/download
 * @route DELETE /api/tars/eda/files/:id
 * @route POST /api/tars/eda/rules/:command?domain_id=
 * @desc Runs one rules command of the engine for the user.
 * @route GET /api/tars/eda/truth-file?domain_id=&document=&page=&stamp=
 * @desc A corrected page the user kept as the truth.
 * @access A linked account, on a brain that shows the screen (pwc_tars checks each record and
 *         file) or on an agent the caller may view that carries the screen's tool
 */
router.get('/eda/agents', handlers.listAgentOwners);
router.get('/eda/records', handlers.listRecords);
router.get('/eda/records/:id/download', handlers.downloadRecord);
router.delete('/eda/records/:id', handlers.removeRecord);
router.get('/eda/files', handlers.listFiles);
router.post('/eda/files', uploadFiles, handlers.uploadFiles);
router.get('/eda/files/:id/download', handlers.downloadFile);
router.delete('/eda/files/:id', handlers.removeFile);
router.post('/eda/rules/:command', handlers.runRuleCommand);
router.get('/eda/truth-file', handlers.downloadTruthFile);

module.exports = router;
