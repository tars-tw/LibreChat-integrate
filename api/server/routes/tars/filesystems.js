const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { isTarsFileProtocol } = require('librechat-data-provider');
const {
  fetchTarsFileSystems,
  createTarsFileSystem,
  updateTarsFileSystem,
  deleteTarsFileSystem,
  fileSystemTestErrorReply,
  testTarsFileSystemConnection,
  getTarsFileServerTimeoutSeconds,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

const router = express.Router();

router.use('/data-sources/file-systems', requireJwtAuth, requireTarsAdmin);

const toIdList = (value) => {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  if (typeof value !== 'string' || value === '') {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/**
 * Shapes a request body into a document-group input. The credentials stay
 * blank when the form left them so the pwc_tars layer can substitute the
 * stored ones.
 */
const fileSystemInput = (body) => ({
  name: (body.name ?? '').trim(),
  description: body.description ?? '',
  protocol: body.protocol,
  host: (body.host ?? '').trim(),
  port: body.port != null && body.port !== '' ? Number(body.port) : undefined,
  path: (body.path ?? '').trim(),
  hostName: (body.hostName ?? '').trim(),
  account: (body.account ?? '').trim(),
  password: body.password ?? '',
  enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
  allowedKmIds: toIdList(body.allowedKmIds),
});

/**
 * @route GET /api/tars/data-sources/file-systems
 * @desc Every document group, credentials stripped.
 * @access Admin (pwc_tars)
 */
router.get('/data-sources/file-systems', async (req, res) => {
  try {
    const fileSystems = await fetchTarsFileSystems();
    return res.json({ fileSystems });
  } catch (error) {
    logger.error('[GET /api/tars/data-sources/file-systems] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars document groups');
  }
});

/**
 * @route POST /api/tars/data-sources/file-systems
 * @desc Create a document group.
 * @access Admin (pwc_tars)
 */
router.post('/data-sources/file-systems', async (req, res) => {
  const input = fileSystemInput(req.body ?? {});
  if (!input.name || !input.host || !isTarsFileProtocol(input.protocol)) {
    return res.status(400).json({ error: 'name, host and a supported protocol are required' });
  }

  try {
    const fileSystem = await createTarsFileSystem(req.user.tarsId, input);
    return res.status(201).json({ fileSystem });
  } catch (error) {
    logger.error('[POST /api/tars/data-sources/file-systems] Failed', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars document group');
  }
});

/**
 * @route POST /api/tars/data-sources/file-systems/test
 * @desc Open the connection and list the files the share holds.
 * @access Admin (pwc_tars)
 */
router.post('/data-sources/file-systems/test', async (req, res) => {
  const input = fileSystemInput(req.body ?? {});
  if (!input.host || !isTarsFileProtocol(input.protocol)) {
    return res.status(400).json({ error: 'host and a supported protocol are required' });
  }

  try {
    const result = await testTarsFileSystemConnection({
      ...input,
      fileSystemId: req.body?.fileSystemId,
      listExports: req.body?.listExports === true,
      oneLevel: req.body?.oneLevel === true,
    });
    return res.json(result);
  } catch (error) {
    logger.error('[POST /api/tars/data-sources/file-systems/test] Failed', error);
    const { status, error: message } = fileSystemTestErrorReply(
      error,
      'Failed to connect to the file server',
    );
    /** The form names how long it waited, which an admin sets in sys_config. */
    const timeoutSeconds = status === 504 ? await getTarsFileServerTimeoutSeconds() : undefined;
    return res
      .status(status)
      .json({ error: message, ...(timeoutSeconds ? { timeoutSeconds } : {}) });
  }
});

/**
 * @route PUT /api/tars/data-sources/file-systems/:fileSystemId
 * @desc Edit a document group. Blank credentials keep the stored ones.
 * @access Admin (pwc_tars)
 */
router.put('/data-sources/file-systems/:fileSystemId', async (req, res) => {
  const input = fileSystemInput(req.body ?? {});
  if (!input.name || !input.host || !isTarsFileProtocol(input.protocol)) {
    return res.status(400).json({ error: 'name, host and a supported protocol are required' });
  }

  try {
    const fileSystem = await updateTarsFileSystem(req.user.tarsId, req.params.fileSystemId, input);
    return res.json({ fileSystem });
  } catch (error) {
    logger.error('[PUT /api/tars/data-sources/file-systems/:fileSystemId] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars document group');
  }
});

/**
 * @route DELETE /api/tars/data-sources/file-systems/:fileSystemId
 * @access Admin (pwc_tars)
 */
router.delete('/data-sources/file-systems/:fileSystemId', async (req, res) => {
  try {
    await deleteTarsFileSystem(req.user.tarsId, req.params.fileSystemId);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/data-sources/file-systems/:fileSystemId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars document group');
  }
});

module.exports = router;
