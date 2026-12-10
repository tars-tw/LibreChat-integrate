const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { TARS_NOTIFICATION_ROUTES, relayTarsNotification } = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

const router = express.Router();

/**
 * 通知設定 holds the SMTP account and every Teams workflow URL, so the whole API is
 * admin-only, like pwc_tars's own `@admin_required` on it.
 */
router.use('/notifications', requireJwtAuth, requireTarsAdmin);

/**
 * @route /api/tars/notifications/*
 * @desc Relays the routes `TARS_NOTIFICATION_ROUTES` lists to pwc_tars `/api/notification/*`.
 * @access Admin (pwc_tars)
 */
for (const route of TARS_NOTIFICATION_ROUTES) {
  const label = `[${route.method.toUpperCase()} /api/tars/notifications${route.path}]`;
  router[route.method](`/notifications${route.path}`, async (req, res) => {
    try {
      const reply = await relayTarsNotification(route, {
        tarsId: req.user.tarsId,
        params: req.params,
        query: req.query,
        body: req.body,
      });
      return res.json(reply);
    } catch (error) {
      logger.error(`${label} Failed`, error);
      return relayTarsError(res, error, 'Failed to reach the notification service');
    }
  });
}

module.exports = router;
