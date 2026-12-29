const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  importTarsAdData,
  importTarsLicense,
  fetchTarsLdapTree,
  deleteTarsAdData,
  saveTarsSsoConfig,
  fetchTarsSsoConfigs,
  updateTarsSsoConfig,
  deleteTarsSsoConfig,
  fetchTarsSystemLogo,
  uploadTarsSystemLogo,
  removeTarsSystemLogo,
  fetchTarsSyncSchedule,
  saveTarsSyncSchedule,
  deleteTarsSyncSchedule,
  fetchTarsAdSyncSummary,
  testTarsLdapConnection,
  fetchTarsSystemSettings,
  provisionTarsAdAccounts,
  fetchTarsWhitelistAccounts,
  fetchTarsWhitelistUsersDetail,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const workflowTransfer = require('~/server/services/workflowTransfer');
const tarsSharing = require('~/server/services/tarsSharing');
const { relayTarsError } = require('./relay');
const { createTarsUpload } = require('./upload');

const router = express.Router();

const upload = createTarsUpload();

const toUploadFile = (file) => ({
  buffer: file.buffer,
  filename: file.originalname,
  mimetype: file.mimetype,
});

/**
 * @route GET /api/tars/settings/logo
 * @desc Proxy the pwc_tars system logo so the browser never calls pwc_tars.
 *       Public: the login page renders it before anyone is authenticated.
 * @access Public
 */
router.get('/settings/logo', async (req, res) => {
  try {
    const logo = await fetchTarsSystemLogo();
    if (!logo) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', logo.contentType);
    res.setHeader('Cache-Control', 'no-cache');
    return res.send(logo.buffer);
  } catch (error) {
    logger.error('[GET /api/tars/settings/logo] Failed to fetch pwc_tars system logo', error);
    return res.status(404).end();
  }
});

/**
 * @route GET /api/tars/settings/license-status
 * @desc pwc_tars licence status and validity window, so the login page can prompt
 *       for a licence file before anyone is authenticated.
 * @access Public
 */
router.get('/settings/license-status', async (req, res) => {
  try {
    const settings = await fetchTarsSystemSettings();
    return res.json(settings);
  } catch (error) {
    logger.error('[GET /api/tars/settings/license-status] Failed', error);
    return res.status(503).json({ error: 'Failed to fetch pwc_tars licence status' });
  }
});

/**
 * @route POST /api/tars/settings/license
 * @desc Upload a `.key` licence file; pwc_tars decrypts and applies it. Mirrors
 *       pwc_tars's own `/api/settings/import_license`, which has no auth
 *       requirement, so a user without a valid session can clear a login block
 *       caused by a missing/expired licence.
 * @access Public
 */
router.post('/settings/license', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'A file is required' });
  }

  try {
    const license = await importTarsLicense(toUploadFile(req.file));
    return res.json(license);
  } catch (error) {
    logger.error('[POST /api/tars/settings/license] Failed', error);
    return res.status(400).json({ error: error?.message ?? 'Failed to import pwc_tars licence' });
  }
});

router.use('/settings', requireJwtAuth);

/**
 * @route GET /api/tars/settings
 * @desc pwc_tars licence status and validity window.
 * @access Admin (pwc_tars)
 */
router.get('/settings', requireTarsAdmin, async (req, res) => {
  try {
    const settings = await fetchTarsSystemSettings();
    return res.json(settings);
  } catch (error) {
    logger.error('[GET /api/tars/settings] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars system settings');
  }
});

/**
 * @route POST /api/tars/settings/logo
 * @desc Upload the system logo through pwc_tars' own settings endpoint.
 * @access Admin (pwc_tars)
 */
router.post('/settings/logo', requireTarsAdmin, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'A file is required' });
  }

  try {
    await uploadTarsSystemLogo(
      req.user.tarsId,
      req.user.username ?? req.user.name ?? 'unknown',
      toUploadFile(req.file),
    );
    return res.json({ success: true });
  } catch (error) {
    logger.error('[POST /api/tars/settings/logo] Failed', error);
    return relayTarsError(res, error, 'Failed to upload pwc_tars system logo');
  }
});

/**
 * @route DELETE /api/tars/settings/logo
 * @desc Remove the stored system logo.
 * @access Admin (pwc_tars)
 */
router.delete('/settings/logo', requireTarsAdmin, async (req, res) => {
  try {
    await removeTarsSystemLogo(req.user.tarsId);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/settings/logo] Failed', error);
    return relayTarsError(res, error, 'Failed to remove pwc_tars system logo');
  }
});

/**
 * @route GET /api/tars/settings/sso
 * @desc Every stored LDAP configuration.
 * @access Admin (pwc_tars)
 */
router.get('/settings/sso', requireTarsAdmin, async (req, res) => {
  try {
    const configs = await fetchTarsSsoConfigs(req.user.tarsId);
    return res.json({ configs });
  } catch (error) {
    logger.error('[GET /api/tars/settings/sso] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars SSO configurations');
  }
});

/**
 * @route POST /api/tars/settings/sso
 * @desc Create an LDAP configuration.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso', requireTarsAdmin, async (req, res) => {
  try {
    await saveTarsSsoConfig(req.user.tarsId, req.body ?? {});
    return res.status(201).json({ success: true });
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso] Failed', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars SSO configuration');
  }
});

/**
 * @route PUT /api/tars/settings/sso/:id
 * @desc Update an LDAP configuration.
 * @access Admin (pwc_tars)
 */
router.put('/settings/sso/:id', requireTarsAdmin, async (req, res) => {
  try {
    await updateTarsSsoConfig(req.user.tarsId, req.params.id, req.body ?? {});
    return res.json({ success: true });
  } catch (error) {
    logger.error('[PUT /api/tars/settings/sso/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars SSO configuration');
  }
});

/**
 * @route DELETE /api/tars/settings/sso/:id
 * @desc Delete an LDAP configuration.
 * @access Admin (pwc_tars)
 */
router.delete('/settings/sso/:id', requireTarsAdmin, async (req, res) => {
  try {
    await deleteTarsSsoConfig(req.params.id);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/settings/sso/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars SSO configuration');
  }
});

/**
 * @route POST /api/tars/settings/sso/test
 * @desc Test an LDAP bind, using either a stored config or draft values.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/test', requireTarsAdmin, async (req, res) => {
  try {
    const message = await testTarsLdapConnection(req.body ?? {});
    return res.json({ message });
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/test] Failed', error);
    return relayTarsError(res, error, 'LDAP connection failed');
  }
});

/**
 * @route POST /api/tars/settings/sso/tree
 * @desc Browse the LDAP directory tree.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/tree', requireTarsAdmin, async (req, res) => {
  try {
    const { nodes, summary } = await fetchTarsLdapTree(req.body ?? {});
    return res.json({ nodes, summary });
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/tree] Failed', error);
    return relayTarsError(res, error, 'Failed to read the LDAP directory');
  }
});

/**
 * @route POST /api/tars/settings/sso/whitelist
 * @desc Resolve whitelist usernames against the directory.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/whitelist', requireTarsAdmin, async (req, res) => {
  try {
    const users = await fetchTarsWhitelistUsersDetail(req.body ?? {});
    return res.json({ users });
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/whitelist] Failed', error);
    return relayTarsError(res, error, 'Failed to resolve the LDAP whitelist');
  }
});

/**
 * @route POST /api/tars/settings/sso/whitelist/accounts
 * @desc The pwc_tars account and groups behind each whitelist entry (no directory lookup).
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/whitelist/accounts', requireTarsAdmin, async (req, res) => {
  try {
    const { config_id: configId, users: usernames } = req.body ?? {};
    if (!configId || !Array.isArray(usernames)) {
      return res.status(400).json({ error: 'config_id and users are required' });
    }
    return res.json(await fetchTarsWhitelistAccounts(req.user.tarsId, configId, usernames));
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/whitelist/accounts] Failed', error);
    return relayTarsError(res, error, 'Failed to read whitelist accounts');
  }
});

/**
 * @route POST /api/tars/settings/sso/:id/provision
 * @desc Create the missing accounts of whitelist entries and change their hand-made groups.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/:id/provision', requireTarsAdmin, async (req, res) => {
  try {
    const result = await provisionTarsAdAccounts(req.user.tarsId, req.params.id, req.body ?? {});
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.json(result);
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/:id/provision] Failed', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars accounts or change their groups');
  }
});

/**
 * @route POST /api/tars/settings/sso/:id/import
 * @desc Sync accounts and groups from AD into pwc_tars.
 * @access Admin (pwc_tars)
 */
router.post('/settings/sso/:id/import', requireTarsAdmin, async (req, res) => {
  try {
    const message = await importTarsAdData(req.params.id, req.body?.enableUsers !== false);
    return res.json({ message });
  } catch (error) {
    logger.error('[POST /api/tars/settings/sso/:id/import] Failed', error);
    return relayTarsError(res, error, 'Failed to import AD data');
  }
});

/**
 * @route GET /api/tars/settings/sso/:id/summary
 * @desc Counts of what this configuration already imported, checked before its group source changes.
 * @access Admin (pwc_tars)
 */
router.get('/settings/sso/:id/summary', requireTarsAdmin, async (req, res) => {
  try {
    const summary = await fetchTarsAdSyncSummary(req.params.id);
    return res.json(summary);
  } catch (error) {
    logger.error('[GET /api/tars/settings/sso/:id/summary] Failed', error);
    return relayTarsError(res, error, 'Failed to read AD import summary');
  }
});

/**
 * @route DELETE /api/tars/settings/sso/:id/import
 * @desc Remove everything this configuration synced from AD.
 * @access Admin (pwc_tars)
 */
router.delete('/settings/sso/:id/import', requireTarsAdmin, async (req, res) => {
  try {
    const message = await deleteTarsAdData(req.params.id);
    return res.json({ message });
  } catch (error) {
    logger.error('[DELETE /api/tars/settings/sso/:id/import] Failed', error);
    return relayTarsError(res, error, 'Failed to remove AD-synced data');
  }
});

/**
 * @route GET /api/tars/settings/sso/:id/schedule
 * @desc The configuration's sync schedule.
 * @access Admin (pwc_tars)
 */
router.get('/settings/sso/:id/schedule', requireTarsAdmin, async (req, res) => {
  try {
    const schedule = await fetchTarsSyncSchedule(req.params.id);
    return res.json({ schedule });
  } catch (error) {
    logger.error('[GET /api/tars/settings/sso/:id/schedule] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch the sync schedule');
  }
});

/**
 * @route PUT /api/tars/settings/sso/:id/schedule
 * @desc Save the sync schedule.
 * @access Admin (pwc_tars)
 */
router.put('/settings/sso/:id/schedule', requireTarsAdmin, async (req, res) => {
  try {
    await saveTarsSyncSchedule(req.params.id, req.body ?? {});
    return res.json({ success: true });
  } catch (error) {
    logger.error('[PUT /api/tars/settings/sso/:id/schedule] Failed', error);
    return relayTarsError(res, error, 'Failed to save the sync schedule');
  }
});

/**
 * @route DELETE /api/tars/settings/sso/:id/schedule
 * @desc Clear the sync schedule.
 * @access Admin (pwc_tars)
 */
router.delete('/settings/sso/:id/schedule', requireTarsAdmin, async (req, res) => {
  try {
    await deleteTarsSyncSchedule(req.params.id);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/settings/sso/:id/schedule] Failed', error);
    return relayTarsError(res, error, 'Failed to clear the sync schedule');
  }
});

module.exports = router;
