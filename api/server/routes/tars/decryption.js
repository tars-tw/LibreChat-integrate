const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  fetchTarsFileDecryptionConfig,
  saveTarsFileDecryptionConfig,
  fetchTarsFileDecryptionVariables,
  testTarsFileDecryptionHealth,
  testTarsFileDecryptionUpload,
  fetchTarsFileDecryptionLogs,
  fetchTarsFileDecryptionUserSettings,
  saveTarsFileDecryptionUserSettings,
  clearTarsFileDecryptionUserSettings,
  getTarsDecryptionPolicy,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin, configMiddleware } = require('~/server/middleware');
const { createTarsUpload } = require('./upload');
const { relayTarsError } = require('./relay');

const router = express.Router();
const upload = createTarsUpload({ fileSize: 100 * 1024 * 1024 });

/** Parses a positive integer query param, falling back when missing or invalid (e.g. NaN). */
const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// All admin & personal file-decryption endpoints require an authenticated session.
router.use('/file-decryption', requireJwtAuth);

/** The non-secret rules, so the browser can tell an encrypted image from one it cannot decode. */
router.get('/file-decryption/policy', configMiddleware, async (req, res) => {
  try {
    const data = await getTarsDecryptionPolicy(req.config?.config?.tars?.fileDecryption);
    return res.json({ data });
  } catch (error) {
    logger.error('[GET /api/tars/file-decryption/policy] Failed', error);
    return res.status(500).json({ error: 'Failed to read the file decryption policy' });
  }
});

router.get('/file-decryption/config', requireTarsAdmin, async (req, res) => {
  try {
    const data = await fetchTarsFileDecryptionConfig(req.user.tarsId);
    return res.json({ data });
  } catch (error) {
    logger.error('[GET /api/tars/file-decryption/config] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch file decryption configuration');
  }
});

router.put('/file-decryption/config', requireTarsAdmin, async (req, res) => {
  try {
    const data = await saveTarsFileDecryptionConfig(req.user.tarsId, req.body ?? {});
    return res.json({ data, message: 'Saved' });
  } catch (error) {
    logger.error('[PUT /api/tars/file-decryption/config] Failed', error);
    return relayTarsError(res, error, 'Failed to save file decryption configuration');
  }
});

router.get('/file-decryption/variables', requireTarsAdmin, async (req, res) => {
  try {
    const data = await fetchTarsFileDecryptionVariables(req.user.tarsId);
    return res.json({ data });
  } catch (error) {
    logger.error('[GET /api/tars/file-decryption/variables] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch decryption template variables');
  }
});

router.post('/file-decryption/test-health', requireTarsAdmin, async (req, res) => {
  try {
    const data = await testTarsFileDecryptionHealth(req.user.tarsId, req.body ?? {});
    return res.json({ data });
  } catch (error) {
    logger.error('[POST /api/tars/file-decryption/test-health] Failed', error);
    return relayTarsError(res, error, 'Decryption health check failed');
  }
});

router.post(
  '/file-decryption/test-decrypt',
  requireTarsAdmin,
  upload.single('file'),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'A test file is required' });
    }
    try {
      const data = await testTarsFileDecryptionUpload(
        req.user.tarsId,
        {
          buffer: req.file.buffer,
          filename: req.file.originalname,
          mimetype: req.file.mimetype,
        },
        typeof req.body?.config === 'string' ? req.body.config : undefined,
      );
      return res.json({ data });
    } catch (error) {
      logger.error('[POST /api/tars/file-decryption/test-decrypt] Failed', error);
      return relayTarsError(res, error, 'Test decryption failed');
    }
  },
);

router.get('/file-decryption/logs', requireTarsAdmin, async (req, res) => {
  try {
    const data = await fetchTarsFileDecryptionLogs(req.user.tarsId, {
      page: parsePositiveInt(req.query.page, 1),
      page_size: parsePositiveInt(req.query.page_size, 20),
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      source_channel:
        typeof req.query.source_channel === 'string' ? req.query.source_channel : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    return res.json({ data });
  } catch (error) {
    logger.error('[GET /api/tars/file-decryption/logs] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch decryption logs');
  }
});

// Returns an inert non-configurable state for non-TARS accounts so the settings form hides cleanly.
router.get('/file-decryption/user-settings', async (req, res) => {
  if (!req.user?.tarsId) {
    return res.json({
      data: {
        user_id: '',
        custom_user_id: '',
        has_secret: false,
        updated_at: null,
        is_enabled: false,
        token_mode: 'shared',
        user_id_mode: 'fixed',
        can_configure: false,
        requires_token: false,
        allows_token: false,
        requires_user_id: false,
        allows_user_id: false,
      },
    });
  }
  try {
    const data = await fetchTarsFileDecryptionUserSettings(req.user.tarsId);
    return res.json({ data });
  } catch (error) {
    logger.error('[GET /api/tars/file-decryption/user-settings] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch personal decryption settings');
  }
});

router.put('/file-decryption/user-settings', async (req, res) => {
  if (!req.user?.tarsId) {
    return res.status(403).json({ error: 'TARS account required' });
  }
  try {
    const data = await saveTarsFileDecryptionUserSettings(req.user.tarsId, req.body ?? {});
    return res.json({ data, message: 'Saved' });
  } catch (error) {
    logger.error('[PUT /api/tars/file-decryption/user-settings] Failed', error);
    return relayTarsError(res, error, 'Failed to save personal decryption settings');
  }
});

router.delete('/file-decryption/user-settings', async (req, res) => {
  if (!req.user?.tarsId) {
    return res.status(403).json({ error: 'TARS account required' });
  }
  try {
    const data = await clearTarsFileDecryptionUserSettings(req.user.tarsId);
    return res.json({ data, message: 'Cleared' });
  } catch (error) {
    logger.error('[DELETE /api/tars/file-decryption/user-settings] Failed', error);
    return relayTarsError(res, error, 'Failed to clear personal decryption settings');
  }
});

module.exports = router;
