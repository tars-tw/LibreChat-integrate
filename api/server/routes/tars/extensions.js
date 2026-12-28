const express = require('express');
const { recordTarsActionLog, createTarsFileExtensionHandlers } = require('@librechat/api');
const { getAppConfig, invalidateConfigCaches } = require('~/server/services/Config');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const handlers = createTarsFileExtensionHandlers({
  getAppConfig,
  invalidateConfigCaches,
  recordAudit: recordTarsActionLog,
  patchConfigFields: db.patchConfigFields,
  toggleConfigActive: db.toggleConfigActive,
  tombstoneConfigField: db.tombstoneConfigField,
  unsetConfigFieldTracked: db.unsetConfigFieldTracked,
});

router.use('/file-extensions', requireJwtAuth, requireTarsAdmin);

router.get('/file-extensions', handlers.list);
router.put('/file-extensions', handlers.save);
router.delete('/file-extensions/:extension', handlers.remove);

module.exports = router;
