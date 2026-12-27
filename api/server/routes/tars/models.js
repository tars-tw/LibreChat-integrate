const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  setTarsDefaultModel,
  fetchTarsModelProfiles,
  fetchTarsLiteLLMMirror,
  getTarsUserModelList,
  saveTarsModelAssignees,
  fetchTarsModelAssignees,
  fetchTarsModelPermissions,
  getTarsLiteLLMModelsVersion,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess, configMiddleware } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

/** Admins, and anyone whose role (own or an enabled group's) was given this page. */
const requireModelMenu = requireTarsMenuAccess('admin.model_management');

const router = express.Router();

router.use('/models', requireJwtAuth);
router.use('/model-profiles', requireJwtAuth);
router.use('/model-permissions', requireJwtAuth);

/**
 * @route GET /api/tars/models
 * @desc The model_profile names the signed-in user may pick — the whitelist the
 *       chat and agent model selectors filter by. pwc_tars applies
 *       sys_model_permission per user (admins get every model); an account with
 *       no pwc_tars link gets the global list. `models: null` means no
 *       restriction (TARS unconfigured). `labels` maps a model name to the
 *       display name an admin gave it, for the selectors to show; `defaultModel`
 *       is the one new chats and agents start on, absent while there is none.
 * @access Authenticated
 */
router.get('/models', async (req, res) => {
  try {
    return res.json(await getTarsUserModelList(req.user?.tarsId));
  } catch (error) {
    logger.error('[GET /api/tars/models] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model profiles');
  }
});

/**
 * @route GET /api/tars/models/version
 * @desc A digest of the gateway's model list, which an open page asks for every `refreshMs`
 *       (`tars.litellm.modelRefreshMs`) and re-reads its model lists when it changes.
 * @access Authenticated
 */
router.get('/models/version', configMiddleware, async (req, res) => {
  const refreshMs = req.config?.config?.tars?.litellm?.modelRefreshMs ?? 60000;
  try {
    return res.json({ version: await getTarsLiteLLMModelsVersion(), refreshMs });
  } catch (error) {
    logger.error('[GET /api/tars/models/version] Failed', error);
    return relayTarsError(res, error, 'Failed to read the TARS-LLM model list');
  }
});

/**
 * @route GET /api/tars/model-profiles
 * @desc Every pwc_tars model profile, disabled ones included (模型管理).
 * @access Menu grant (admin.model_management)
 */
router.get('/model-profiles', requireModelMenu, async (req, res) => {
  try {
    const profiles = await fetchTarsModelProfiles(req.user.tarsId);
    return res.json({ profiles });
  } catch (error) {
    logger.error('[GET /api/tars/model-profiles] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model profiles');
  }
});

/**
 * @route GET /api/tars/model-profiles/litellm
 * @desc Whether LiteLLM manages the models, a preview of pwc_tars's next copy of
 *       its model list, and LiteLLM's Admin UI address (`tars.litellm.adminUrl`).
 * @access Menu grant (admin.model_management)
 */
router.get('/model-profiles/litellm', requireModelMenu, configMiddleware, async (req, res) => {
  try {
    const adminUrl = req.config?.config?.tars?.litellm?.adminUrl;
    return res.json(await fetchTarsLiteLLMMirror(req.user.tarsId, { adminUrl }));
  } catch (error) {
    logger.error('[GET /api/tars/model-profiles/litellm] Failed', error);
    return relayTarsError(res, error, 'Failed to read the TARS-LLM model mirror');
  }
});

/**
 * @route POST /api/tars/model-profiles/litellm
 * @desc Copy LiteLLM's model list into pwc_tars now instead of at the next minute.
 * @access Menu grant (admin.model_management)
 */
router.post('/model-profiles/litellm', requireModelMenu, configMiddleware, async (req, res) => {
  try {
    const adminUrl = req.config?.config?.tars?.litellm?.adminUrl;
    return res.json(await fetchTarsLiteLLMMirror(req.user.tarsId, { run: true, adminUrl }));
  } catch (error) {
    logger.error('[POST /api/tars/model-profiles/litellm] Failed', error);
    return relayTarsError(res, error, 'Failed to mirror the TARS-LLM models');
  }
});

/**
 * @route PUT /api/tars/model-profiles/:id/default
 * @desc Mark, or unmark, the model new chats and agents start on (at most one).
 * @access Menu grant (admin.model_management)
 */
router.put('/model-profiles/:id/default', requireModelMenu, async (req, res) => {
  try {
    const profile = await setTarsDefaultModel(
      req.user.tarsId,
      req.params.id,
      req.body?.isDefault === true,
    );
    return res.json({ profile });
  } catch (error) {
    logger.error('[PUT /api/tars/model-profiles/:id/default] Failed', error);
    return relayTarsError(res, error, 'Failed to set the pwc_tars default model');
  }
});

/**
 * @route GET /api/tars/model-permissions
 * @desc Every model's direct assignees (sys_model_permission); a model left out
 *       has none and is open to everyone.
 * @access Menu grant (admin.model_management)
 */
router.get('/model-permissions', requireModelMenu, async (req, res) => {
  try {
    const permissions = await fetchTarsModelPermissions(req.user.tarsId);
    return res.json({ permissions });
  } catch (error) {
    logger.error('[GET /api/tars/model-permissions] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model permissions');
  }
});

/**
 * @route GET /api/tars/model-permissions/:id
 * @desc Who one model is open to: everyone, or its users/groups (disabled ones included).
 * @access Menu grant (admin.model_management)
 */
router.get('/model-permissions/:id', requireModelMenu, async (req, res) => {
  try {
    return res.json(await fetchTarsModelAssignees(req.user.tarsId, req.params.id));
  } catch (error) {
    logger.error('[GET /api/tars/model-permissions/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model permission');
  }
});

/**
 * @route PUT /api/tars/model-permissions/:id
 * @desc Overwrite who one model is open to; without `everyone` an empty list closes it.
 * @access Menu grant (admin.model_management)
 */
router.put('/model-permissions/:id', requireModelMenu, async (req, res) => {
  try {
    const result = await saveTarsModelAssignees(req.user.tarsId, req.params.id, req.body ?? {});
    return res.json({ result });
  } catch (error) {
    logger.error('[PUT /api/tars/model-permissions/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to save pwc_tars model permission');
  }
});

module.exports = router;
