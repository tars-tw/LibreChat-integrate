const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  createTarsUser,
  updateTarsUser,
  deleteTarsUser,
  fetchTarsUsersForAdmin,
  bulkUpdateTarsUsers,
  bulkDeleteTarsUsers,
  bulkImportTarsUsers,
  sendTarsHeartbeat,
  fetchTarsAdWhitelist,
  resetTarsUserPassword,
  unlockTarsUserLogin,
  fetchTarsUserPrepareData,
  downloadTarsUserImportTemplate,
  recordTarsActionLog,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const tarsSharing = require('~/server/services/tarsSharing');
const workflowTransfer = require('~/server/services/workflowTransfer');
const { relayTarsError } = require('./relay');
const { createTarsUpload } = require('./upload');

const router = express.Router();
router.use('/users', requireJwtAuth);

const upload = createTarsUpload();

/**
 * @route GET /api/tars/users
 * @desc List every pwc_tars account with online state and resolved role names.
 * @access Admin (pwc_tars)
 */
router.get('/users', requireTarsAdmin, async (req, res) => {
  try {
    const users = await fetchTarsUsersForAdmin(req.user.tarsId);
    return res.json({ users });
  } catch (error) {
    logger.error('[GET /api/tars/users] Failed to fetch pwc_tars users', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars users');
  }
});

/**
 * @route GET /api/tars/users/prepare-data
 * @desc Roles, user groups and SSO status for the user admin editors.
 * @access Admin (pwc_tars)
 */
router.get('/users/prepare-data', requireTarsAdmin, async (req, res) => {
  try {
    const data = await fetchTarsUserPrepareData(req.user.tarsId);
    return res.json(data);
  } catch (error) {
    logger.error('[GET /api/tars/users/prepare-data] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars user data');
  }
});

/**
 * @route GET /api/tars/users/ad-whitelist
 * @desc LDAP whitelist usernames available when creating an AD-backed account.
 * @access Admin (pwc_tars)
 */
router.get('/users/ad-whitelist', requireTarsAdmin, async (req, res) => {
  try {
    const usernames = await fetchTarsAdWhitelist(req.user.tarsId);
    return res.json({ usernames });
  } catch (error) {
    logger.error('[GET /api/tars/users/ad-whitelist] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars AD whitelist');
  }
});

/**
 * @route GET /api/tars/users/import-template
 * @desc Proxy the pwc_tars bulk-import `.xlsx` template to the browser.
 * @access Admin (pwc_tars)
 */
router.get('/users/import-template', requireTarsAdmin, async (req, res) => {
  try {
    const { buffer, contentType } = await downloadTarsUserImportTemplate(req.user.tarsId);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'attachment; filename="Bulk_User_Import_Template.xlsx"');
    return res.send(buffer);
  } catch (error) {
    logger.error('[GET /api/tars/users/import-template] Failed', error);
    return relayTarsError(res, error, 'Failed to download pwc_tars import template');
  }
});

/**
 * @route POST /api/tars/users/export-log
 * @desc Record the account-list export in the pwc_tars audit trail. The rows
 *       are turned into a CSV in the browser, so pwc_tars never sees the export
 *       and this is the only thing that puts it on the record.
 * @access Admin (pwc_tars)
 */
router.post('/users/export-log', requireTarsAdmin, async (req, res) => {
  const count = Number.parseInt(req.body?.count, 10);
  if (!Number.isFinite(count) || count < 1) {
    return res.status(400).json({ error: 'A positive row count is required' });
  }

  try {
    await recordTarsActionLog(req.user.tarsId, {
      action_type: 'EXPORT',
      module: 'user-settings',
      target_type: 'csv',
      target_name: '人員清單',
      description: `匯出 ${count} 筆使用者資料`,
      page_url: typeof req.body?.page_url === 'string' ? req.body.page_url : undefined,
    });
    return res.json({ success: true });
  } catch (error) {
    logger.error('[POST /api/tars/users/export-log] Failed', error);
    return relayTarsError(res, error, 'Failed to record the pwc_tars export');
  }
});

/**
 * @route POST /api/tars/users/heartbeat
 * @desc Mark the caller's pwc_tars account active, which the user list shows as online.
 *       Every signed-in tab beats on an interval, so this is open to any account.
 * @access Authenticated
 */
router.post('/users/heartbeat', async (req, res) => {
  try {
    await sendTarsHeartbeat(req.user.tarsId);
    return res.sendStatus(204);
  } catch (error) {
    logger.error('[POST /api/tars/users/heartbeat] Failed', error);
    return relayTarsError(res, error, 'Failed to send the pwc_tars heartbeat');
  }
});

/**
 * @route POST /api/tars/users/import
 * @desc Forward a filled-in template to pwc_tars, relaying its per-row errors.
 * @access Admin (pwc_tars)
 */
router.post('/users/import', requireTarsAdmin, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'A file is required' });
  }

  try {
    const { ok, status, body } = await bulkImportTarsUsers(
      {
        buffer: req.file.buffer,
        filename: req.file.originalname,
        mimetype: req.file.mimetype,
      },
      req.user.tarsId,
    );
    if (ok) {
      tarsSharing.requestSync();
      workflowTransfer.requestSweep();
    }
    return res.status(ok ? 200 : status).json(body);
  } catch (error) {
    logger.error('[POST /api/tars/users/import] Failed', error);
    return relayTarsError(res, error, 'Failed to import pwc_tars users');
  }
});

/**
 * @route PUT /api/tars/users/bulk
 * @desc Apply the same role / group / status change to many accounts.
 * @access Admin (pwc_tars)
 */
router.put('/users/bulk', requireTarsAdmin, async (req, res) => {
  const { ids, updates } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids must be a non-empty array' });
  }

  try {
    const users = await bulkUpdateTarsUsers(req.user.tarsId, ids, updates ?? {});
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.json({ users });
  } catch (error) {
    logger.error('[PUT /api/tars/users/bulk] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars users');
  }
});

/**
 * @route POST /api/tars/users/bulk-delete
 * @desc Delete many accounts at once.
 * @access Admin (pwc_tars)
 */
router.post('/users/bulk-delete', requireTarsAdmin, async (req, res) => {
  const { ids } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids must be a non-empty array' });
  }

  try {
    const deletedCount = await bulkDeleteTarsUsers(req.user.tarsId, ids);
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.json({ success: true, deletedCount });
  } catch (error) {
    logger.error('[POST /api/tars/users/bulk-delete] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars users');
  }
});

/**
 * @route POST /api/tars/users
 * @desc Create a pwc_tars account (local or AD-backed).
 * @access Admin (pwc_tars)
 */
router.post('/users', requireTarsAdmin, async (req, res) => {
  try {
    const user = await createTarsUser(req.user.tarsId, req.body ?? {});
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.status(201).json({ user });
  } catch (error) {
    logger.error('[POST /api/tars/users] Failed to create pwc_tars user', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars user');
  }
});

/**
 * @route POST /api/tars/users/:id/reset-password
 * @desc Set a new password for an account.
 * @access Admin (pwc_tars)
 */
router.post('/users/:id/reset-password', requireTarsAdmin, async (req, res) => {
  const { password } = req.body ?? {};
  if (!password) {
    return res.status(400).json({ error: 'password is required' });
  }

  try {
    await resetTarsUserPassword(req.user.tarsId, req.params.id, password);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[POST /api/tars/users/:id/reset-password] Failed', error);
    return relayTarsError(res, error, 'Failed to reset pwc_tars password');
  }
});

/**
 * @route POST /api/tars/users/:id/unlock-login
 * @desc Lift the sign-in lock pwc_tars puts on an account after too many wrong passwords.
 * @access Admin (pwc_tars)
 */
router.post('/users/:id/unlock-login', requireTarsAdmin, async (req, res) => {
  try {
    const user = await unlockTarsUserLogin(req.user.tarsId, req.params.id);
    return res.json({ user });
  } catch (error) {
    logger.error('[POST /api/tars/users/:id/unlock-login] Failed', error);
    return relayTarsError(res, error, 'Failed to unlock pwc_tars user');
  }
});

/**
 * @route PUT /api/tars/users/:id
 * @desc Update an account's email, display name, role, groups or status.
 * @access Admin (pwc_tars)
 */
router.put('/users/:id', requireTarsAdmin, async (req, res) => {
  try {
    const user = await updateTarsUser(req.user.tarsId, req.params.id, req.body ?? {});
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.json({ user });
  } catch (error) {
    logger.error('[PUT /api/tars/users/:id] Failed to update pwc_tars user', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars user');
  }
});

/**
 * @route DELETE /api/tars/users/:id
 * @desc Delete an account.
 * @access Admin (pwc_tars)
 */
router.delete('/users/:id', requireTarsAdmin, async (req, res) => {
  try {
    await deleteTarsUser(req.user.tarsId, req.params.id);
    tarsSharing.requestSync();
    workflowTransfer.requestSweep();
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/users/:id] Failed to delete pwc_tars user', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars user');
  }
});

module.exports = router;
