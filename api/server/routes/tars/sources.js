const express = require('express');
const {
  canViewTarsAgent,
  createTarsSourcePermit,
  createTarsSourceFileHandler,
  createTarsSourceAccessHandler,
} = require('@librechat/api');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { checkPermission } = require('~/server/services/PermissionService');
const { requireJwtAuth } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const permit = createTarsSourcePermit({
  findAgent: (agentId) => db.getAgent({ id: agentId }, { tools: 1, tars_source_download: 1 }),
  canViewAgent: (user, agent) =>
    canViewTarsAgent(user, agent._id, { hasCapability, checkPermission }),
});

router.use(requireJwtAuth);

/**
 * @route POST /api/tars/kb-files/access
 * @desc Which of an answer's cited-file links the signed-in user may download now.
 * @access Private
 */
router.post('/access', createTarsSourceAccessHandler({ permit }));

/**
 * @route GET /api/tars/kb-files/:scope/:knowledgeBaseId/:documentId
 * @desc Relay a knowledge-base file cited in an answer to a user who may download it now
 *       (file > document group > knowledge base > the agent's 參考資料下載).
 * @access Private, and a signed link (`?sig=`) minted when the knowledge search ran
 */
router.get('/:scope/:knowledgeBaseId/:documentId', createTarsSourceFileHandler({ permit }));

module.exports = router;
