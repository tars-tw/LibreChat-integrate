const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { fetchTarsToolMemorySettings, saveTarsToolMemorySettings } = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

const router = express.Router();

router.use('/tool-memory/settings', requireJwtAuth, requireTarsAdmin);

/**
 * @route GET /api/tars/tool-memory/settings
 * @desc Read Tool Memory runtime parameters, model options, and warm-up status from pwc_tars.
 * @access Admin (pwc_tars)
 */
router.get('/tool-memory/settings', async (req, res) => {
  try {
    const payload = await fetchTarsToolMemorySettings(req.user.tarsId);
    return res.json(payload);
  } catch (error) {
    logger.error('[GET /api/tars/tool-memory/settings] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch Tool Memory settings');
  }
});

/**
 * @route PUT /api/tars/tool-memory/settings
 * @desc Update Tool Memory parameters/models in pwc_tars and invalidate local sys_config cache.
 * @access Admin (pwc_tars)
 */
router.put('/tool-memory/settings', async (req, res) => {
  try {
    const payload = await saveTarsToolMemorySettings(req.user.tarsId, req.body ?? {});
    return res.json(payload);
  } catch (error) {
    logger.error('[PUT /api/tars/tool-memory/settings] Failed', error);
    return relayTarsError(res, error, 'Failed to update Tool Memory settings');
  }
});

module.exports = router;
