const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  fetchTarsSchedules,
  createTarsSchedule,
  updateTarsSchedule,
  deleteTarsSchedule,
  runTarsScheduleNow,
  stopTarsSchedule,
  restartTarsSchedule,
  updateTarsScheduleSyncAll,
  TARS_SCHEDULE_DATASET_TYPES,
  requireTarsScheduleAccess,
  fetchTarsScheduleLimit,
  relayTarsScheduleNotification,
  relayTarsScheduleNotificationOptions,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

const router = express.Router();

/**
 * 排程維護 opens these, and so does 知識庫清單: its detail page schedules its own
 * datasets. Either way pwc_tars lists only the user's knowledge bases' schedules.
 */
router.use(
  '/schedules',
  requireJwtAuth,
  requireTarsMenuAccess('kb.list', 'kb.schedules'),
  requireTarsScheduleAccess,
);
/** A schedule serves only the managers of its knowledge base (or an admin). */
router.use('/schedules/:id', requireTarsScheduleAccess);

/**
 * @route GET /api/tars/schedules
 * @desc Recurring dataset refreshes. Without `knowledgeBaseId`, every schedule
 *       in the knowledge bases the caller may see.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.get('/schedules', async (req, res) => {
  try {
    const schedules = await fetchTarsSchedules(req.user.tarsId, req.query.knowledgeBaseId);
    return res.json({ schedules });
  } catch (error) {
    logger.error('[GET /api/tars/schedules] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars schedules');
  }
});

/**
 * @route POST /api/tars/schedules
 * @desc Schedule a dataset. pwc_tars arms the job as part of this call.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.post('/schedules', async (req, res) => {
  const {
    datasetId,
    datasetType,
    knowledgeBaseId,
    frequency,
    frequencyUnit,
    startTime,
    endTime,
    associationId,
  } = req.body ?? {};

  if (!datasetId || !knowledgeBaseId || !startTime || !frequencyUnit) {
    return res.status(400).json({
      error:
        'datasetId, datasetType, knowledgeBaseId, frequency, frequencyUnit and startTime are required',
    });
  }
  if (!TARS_SCHEDULE_DATASET_TYPES.includes(datasetType)) {
    return res.status(400).json({ error: `Unsupported datasetType: ${datasetType}` });
  }
  if (!Number.isInteger(frequency) || frequency < 1) {
    return res.status(400).json({ error: 'frequency must be a positive integer' });
  }

  try {
    const schedule = await createTarsSchedule(req.user.tarsId, {
      datasetId,
      datasetType,
      knowledgeBaseId,
      frequency,
      frequencyUnit,
      startTime,
      endTime,
      associationId: typeof associationId === 'string' ? associationId : undefined,
    });
    return res.status(201).json({ schedule });
  } catch (error) {
    logger.error('[POST /api/tars/schedules] Failed', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars schedule');
  }
});

/**
 * @route PUT /api/tars/schedules/:id
 * @desc Change a schedule's cadence.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/schedules/:id', async (req, res) => {
  const { frequency, frequencyUnit, startTime, endTime } = req.body ?? {};
  if (!Number.isInteger(frequency) || frequency < 1 || !frequencyUnit || !startTime) {
    return res.status(400).json({ error: 'frequency, frequencyUnit and startTime are required' });
  }

  try {
    await updateTarsSchedule(req.params.id, { frequency, frequencyUnit, startTime, endTime });
    return res.json({ success: true });
  } catch (error) {
    logger.error('[PUT /api/tars/schedules/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars schedule');
  }
});

/**
 * @route DELETE /api/tars/schedules/:id
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.delete('/schedules/:id', async (req, res) => {
  try {
    await deleteTarsSchedule(req.params.id);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/schedules/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars schedule');
  }
});

/**
 * The three job actions differ only in which pwc_tars call they make, so they
 * are registered from one table rather than written out three times.
 */
const JOB_ACTIONS = [
  ['run', runTarsScheduleNow, 'Failed to run pwc_tars schedule'],
  ['stop', stopTarsSchedule, 'Failed to stop pwc_tars schedule'],
  ['restart', restartTarsSchedule, 'Failed to restart pwc_tars schedule'],
];

for (const [action, call, fallback] of JOB_ACTIONS) {
  /**
   * @route POST /api/tars/schedules/:id/{run|stop|restart}
   * @desc pwc_tars exposes run and stop as GETs even though they act; these
   *       are POSTs so a prefetch or a crawler cannot trigger them.
   * @access 知識庫清單 (kb.list) or pwc_tars admin
   */
  router.post(`/schedules/:id/${action}`, async (req, res) => {
    try {
      await call(req.params.id);
      return res.json({ success: true });
    } catch (error) {
      logger.error(`[POST /api/tars/schedules/:id/${action}] Failed`, error);
      return relayTarsError(res, error, fallback);
    }
  });
}

/**
 * @route PUT /api/tars/schedules/:id/sync-all
 * @desc Whether the run pulls every file under the path. Document groups only —
 *       the flag lives on the group link, not on the schedule.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/schedules/:id/sync-all', async (req, res) => {
  const { isSyncAll } = req.body ?? {};
  if (typeof isSyncAll !== 'boolean') {
    return res.status(400).json({ error: 'isSyncAll must be a boolean' });
  }

  try {
    await updateTarsScheduleSyncAll(req.params.id, isSyncAll);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[PUT /api/tars/schedules/:id/sync-all] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars sync setting');
  }
});

/**
 * @route GET|PUT /api/tars/schedules/:id/notification
 * @desc The schedule's own notification rule; pwc_tars validates the body and words its errors.
 * @access 知識庫清單 (kb.list) or pwc_tars admin; pwc_tars also checks the knowledge base's managers
 */
for (const method of ['get', 'put']) {
  router[method]('/schedules/:id/notification', async (req, res) => {
    try {
      const reply = await relayTarsScheduleNotification(method, {
        tarsId: req.user.tarsId,
        scheduleId: req.params.id,
        body: method === 'put' ? req.body : undefined,
      });
      return res.json(reply);
    } catch (error) {
      logger.error(`[${method.toUpperCase()} /api/tars/schedules/:id/notification] Failed`, error);
      return relayTarsError(res, error, 'Failed to reach the notification service');
    }
  });
}

/**
 * @route GET /api/tars/schedule-notification-options
 * @desc The notification settings a schedule starts from in 新增排程, before it exists,
 *       read by the knowledge base it will belong to. Outside `/schedules` for the same
 *       reason as `/schedule-limit`; they are saved through `/schedules/:id/notification`.
 * @access 知識庫清單 (kb.list) or 排程維護 (kb.schedules), as on `/schedules`, or pwc_tars admin;
 *         pwc_tars also checks the knowledge base's managers
 */
router.get(
  '/schedule-notification-options',
  requireJwtAuth,
  requireTarsMenuAccess('kb.list', 'kb.schedules'),
  requireTarsScheduleAccess,
  async (req, res) => {
    const { knowledgeBaseId } = req.query;
    if (typeof knowledgeBaseId !== 'string' || knowledgeBaseId === '') {
      return res.status(400).json({ error: 'knowledgeBaseId is required' });
    }

    try {
      const reply = await relayTarsScheduleNotificationOptions({
        tarsId: req.user.tarsId,
        knowledgeBaseId,
      });
      return res.json(reply);
    } catch (error) {
      logger.error('[GET /api/tars/schedule-notification-options] Failed', error);
      return relayTarsError(res, error, 'Failed to reach the notification service');
    }
  },
);

/**
 * @route GET /api/tars/schedule-limit
 * @desc The shortest interval for one source. Outside `/schedules` so that
 *       `/schedules/:id` cannot capture it.
 * @access 知識庫清單 (kb.list) or 排程維護 (kb.schedules), as on `/schedules`, or pwc_tars admin
 */
router.get(
  '/schedule-limit',
  requireJwtAuth,
  requireTarsMenuAccess('kb.list', 'kb.schedules'),
  requireTarsScheduleAccess,
  async (req, res) => {
    const { knowledgeBaseId, datasetType, datasetId, associationId } = req.query;
    if (!knowledgeBaseId || !datasetId || !TARS_SCHEDULE_DATASET_TYPES.includes(datasetType)) {
      return res
        .status(400)
        .json({ error: 'knowledgeBaseId, datasetType and datasetId are required' });
    }

    try {
      const limit = await fetchTarsScheduleLimit({
        knowledgeBaseId,
        datasetType,
        datasetId,
        associationId: typeof associationId === 'string' ? associationId : undefined,
      });
      return res.json(limit);
    } catch (error) {
      logger.error('[GET /api/tars/schedule-limit] Failed', error);
      return relayTarsError(res, error, 'Failed to fetch pwc_tars schedule limit');
    }
  },
);

module.exports = router;
