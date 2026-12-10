const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  fetchTarsTokenConfigs,
  createTarsTokenConfig,
  updateTarsTokenConfig,
  deleteTarsTokenConfig,
  searchTarsTokenUsers,
  fetchTarsTokenUserQuotas,
  createTarsTokenUserQuota,
  updateTarsTokenUserQuota,
  deleteTarsTokenUserQuota,
  batchSetTarsTokenUserQuotas,
  batchDeleteTarsTokenUserQuotas,
  fetchTarsTokenPrepareData,
  fetchTarsTokenSystemDefaults,
  updateTarsTokenSystemDefault,
  fetchTarsMyTokenQuotas,
  fetchTarsTokenReportUser,
  fetchTarsTokenReportExport,
  fetchTarsTokenReportMembers,
  fetchTarsTokenReportOverview,
  fetchTarsTokenReportProviders,
  langflowServiceFetch,
  getTarsEmbeddingUsageConfig,
  parseTarsEmbeddingUsageRequest,
  createTarsEmbeddingUsageClient,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess, configMiddleware } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

/**
 * Two pages share these routes: Token 稽核 (`audit.tokens`) reads the usage report, Token
 * 額度設定 (`admin.token_quotas`) edits personal and default quotas. Admins pass every gate;
 * anyone else needs the page's own grant, on their role or an enabled group's.
 */
const TOKEN_REPORT_KEY = 'audit.tokens';
const TOKEN_QUOTAS_KEY = 'admin.token_quotas';

/** What both pages read: pickers, the quota list and defaults (the report's member ceilings), recent usage. */
const requireTokenPage = requireTarsMenuAccess(TOKEN_REPORT_KEY, TOKEN_QUOTAS_KEY);
const requireTokenReport = requireTarsMenuAccess(TOKEN_REPORT_KEY);
const requireTokenQuotas = requireTarsMenuAccess(TOKEN_QUOTAS_KEY);

const router = express.Router();

const actorOf = (req) => ({ tarsId: req.user.tarsId });

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The reports scan `token_usage_log` for the whole range, so an obviously wrong
 * range is rejected here rather than costing a full table scan upstream.
 */
const rangeOf = (body) => {
  const start = body?.start_date ?? '';
  const end = body?.end_date ?? '';
  if (!DATE_PATTERN.test(start) || !DATE_PATTERN.test(end)) {
    return { error: 'A start and end date in YYYY-MM-DD form are required' };
  }
  if (start > end) {
    return { error: 'The start date must not be after the end date' };
  }
  return { range: { start_date: start, end_date: end } };
};

/** Blank strings mean "no filter" upstream, where they would match no row. */
const filtersOf = (query, keys) =>
  keys.reduce((filters, key) => {
    const value = query[key];
    if (value != null && value !== '') {
      filters[key] = value;
    }
    return filters;
  }, {});

const CONFIG_FIELDS = [
  'domain_id',
  'user_group_id',
  'provider',
  'system_total_limit',
  'default_user_limit',
  'reset_type',
  'reset_day',
  'warning_threshold',
  'is_active',
];

const QUOTA_FIELDS = [
  'user_id',
  'provider',
  'domain_id',
  'user_group_id',
  'custom_limit',
  'reset_type',
  'reset_day',
  'warning_threshold',
  'status',
];

const SYSTEM_DEFAULT_FIELDS = [
  'provider',
  'system_total_limit',
  'default_user_limit',
  'reset_type',
  'reset_day',
  'warning_threshold',
];

/** Only the fields the caller actually sent, so a PUT never blanks an untouched column. */
const pick = (body, fields) =>
  fields.reduce((input, field) => {
    if (body?.[field] !== undefined) {
      input[field] = body[field];
    }
    return input;
  }, {});

/**
 * @route GET /api/tars/token/embedding/messages/:messageId
 * @desc The embedding usage one chat message spent (its knowledge-base searches
 *       and memory lookups).
 * @access Menu grant (audit.tokens or audit.messages, whose message detail shows it; checked
 *         here, pwc_tars only checks the service key). Registered ahead of the `/token` gate,
 *         which would otherwise hold it to audit.tokens.
 */
router.get(
  '/token/embedding/messages/:messageId',
  requireJwtAuth,
  requireTarsMenuAccess('audit.tokens', 'audit.messages'),
  configMiddleware,
  async (req, res) => {
    try {
      const client = createTarsEmbeddingUsageClient({
        request: langflowServiceFetch,
        config: getTarsEmbeddingUsageConfig(req.config),
      });
      return res.json(await client.fetchMessage(req.params.messageId));
    } catch (err) {
      logger.error('[GET /api/tars/token/embedding/messages/:messageId] Failed', err);
      return relayTarsError(res, err, 'Failed to fetch the embedding usage of the message');
    }
  },
);

router.use('/token', requireJwtAuth, requireTokenPage);

/**
 * @route GET /api/tars/token/prepare-data
 * @desc User groups (with the brains their roles grant) and every brain, for the
 *       quota form's linked pickers.
 * @access Menu grant (audit.tokens or admin.token_quotas)
 */
router.get('/token/prepare-data', async (req, res) => {
  try {
    return res.json(await fetchTarsTokenPrepareData());
  } catch (error) {
    logger.error('[GET /api/tars/token/prepare-data] Failed', error);
    return relayTarsError(res, error, 'Failed to load token quota form data');
  }
});

/**
 * @route GET /api/tars/token/users
 * @desc Search pwc_tars users for the personal-quota picker (upstream caps at 20).
 * @access Menu grant (audit.tokens or admin.token_quotas)
 */
router.get('/token/users', async (req, res) => {
  try {
    const users = await searchTarsTokenUsers((req.query.q ?? '').trim());
    return res.json({ users });
  } catch (error) {
    logger.error('[GET /api/tars/token/users] Failed', error);
    return relayTarsError(res, error, 'Failed to search users');
  }
});

/**
 * @route GET /api/tars/token/configs
 * @desc Group-level quota rules, optionally narrowed by brain, group or provider.
 * @access Menu grant (admin.token_quotas)
 */
router.get('/token/configs', requireTokenQuotas, async (req, res) => {
  try {
    const configs = await fetchTarsTokenConfigs(
      filtersOf(req.query, ['domain_id', 'user_group_id', 'provider', 'is_active']),
    );
    return res.json({ configs });
  } catch (error) {
    logger.error('[GET /api/tars/token/configs] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch token quota rules');
  }
});

router.post('/token/configs', requireTokenQuotas, async (req, res) => {
  const { domain_id: domainId, user_group_id: groupId } = req.body ?? {};
  if (!domainId || !groupId) {
    return res.status(400).json({ error: 'A specialized brain and a user group are required' });
  }
  try {
    const config = await createTarsTokenConfig(actorOf(req), pick(req.body, CONFIG_FIELDS));
    return res.status(201).json({ config });
  } catch (error) {
    logger.error('[POST /api/tars/token/configs] Failed', error);
    return relayTarsError(res, error, 'Failed to create the token quota rule');
  }
});

router.put('/token/configs/:configId', requireTokenQuotas, async (req, res) => {
  try {
    const config = await updateTarsTokenConfig(
      actorOf(req),
      req.params.configId,
      pick(req.body, CONFIG_FIELDS),
    );
    return res.json({ config });
  } catch (error) {
    logger.error('[PUT /api/tars/token/configs/:configId] Failed', error);
    return relayTarsError(res, error, 'Failed to update the token quota rule');
  }
});

router.delete('/token/configs/:configId', requireTokenQuotas, async (req, res) => {
  try {
    await deleteTarsTokenConfig(req.params.configId);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/token/configs/:configId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete the token quota rule');
  }
});

/**
 * @route GET /api/tars/token/quotas
 * @desc Per-person quota overrides, with the consumption pwc_tars counts against them.
 * @access Menu grant (audit.tokens or admin.token_quotas)
 */
router.get('/token/quotas', async (req, res) => {
  try {
    const quotas = await fetchTarsTokenUserQuotas(
      filtersOf(req.query, ['domain_id', 'user_group_id', 'user_id', 'provider', 'status']),
    );
    return res.json({ quotas });
  } catch (error) {
    logger.error('[GET /api/tars/token/quotas] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch personal token quotas');
  }
});

router.post('/token/quotas', requireTokenQuotas, async (req, res) => {
  const { user_id: userId, provider } = req.body ?? {};
  if (!userId || !provider) {
    return res.status(400).json({ error: 'A user and a provider are required' });
  }
  try {
    const quota = await createTarsTokenUserQuota(actorOf(req), pick(req.body, QUOTA_FIELDS));
    return res.status(201).json({ quota });
  } catch (error) {
    logger.error('[POST /api/tars/token/quotas] Failed', error);
    return relayTarsError(res, error, 'Failed to create the personal token quota');
  }
});

const BATCH_QUOTA_FIELDS = [
  'principals',
  'providers',
  'custom_limit',
  'reset_type',
  'reset_day',
  'warning_threshold',
  'status',
  'allow_lower',
];

/**
 * @route PUT /api/tars/token/quotas/batch
 * @desc Set personal quotas for several users and/or groups at once.
 * @access Menu grant (admin.token_quotas)
 */
router.put('/token/quotas/batch', requireTokenQuotas, async (req, res) => {
  const { principals, providers } = req.body ?? {};
  if (!Array.isArray(principals) || principals.length === 0) {
    return res.status(400).json({ error: 'At least one user or group is required' });
  }
  if (!Array.isArray(providers) || providers.length === 0) {
    return res.status(400).json({ error: 'At least one provider is required' });
  }
  try {
    const result = await batchSetTarsTokenUserQuotas(
      actorOf(req),
      pick(req.body, BATCH_QUOTA_FIELDS),
    );
    return res.json(result);
  } catch (error) {
    logger.error('[PUT /api/tars/token/quotas/batch] Failed', error);
    return relayTarsError(res, error, 'Failed to set the personal token quotas');
  }
});

/**
 * @route POST /api/tars/token/quotas/batch-delete
 * @desc Delete several personal quotas by id; those people fall back to the default.
 * @access Menu grant (admin.token_quotas)
 */
router.post('/token/quotas/batch-delete', requireTokenQuotas, async (req, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((id) => typeof id === 'string' && id !== '')
    : [];
  if (ids.length === 0) {
    return res.status(400).json({ error: 'At least one quota is required' });
  }
  try {
    const result = await batchDeleteTarsTokenUserQuotas(ids);
    return res.json(result);
  } catch (error) {
    logger.error('[POST /api/tars/token/quotas/batch-delete] Failed', error);
    return relayTarsError(res, error, 'Failed to delete the personal token quotas');
  }
});

router.put('/token/quotas/:quotaId', requireTokenQuotas, async (req, res) => {
  try {
    const quota = await updateTarsTokenUserQuota(
      actorOf(req),
      req.params.quotaId,
      pick(req.body, QUOTA_FIELDS),
    );
    return res.json({ quota });
  } catch (error) {
    logger.error('[PUT /api/tars/token/quotas/:quotaId] Failed', error);
    return relayTarsError(res, error, 'Failed to update the personal token quota');
  }
});

router.delete('/token/quotas/:quotaId', requireTokenQuotas, async (req, res) => {
  try {
    await deleteTarsTokenUserQuota(req.params.quotaId);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/token/quotas/:quotaId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete the personal token quota');
  }
});

/**
 * @route GET /api/tars/token/system-defaults
 * @desc The per-provider fallback rules — config rows with neither brain nor group.
 * @access Menu grant (audit.tokens or admin.token_quotas)
 */
router.get('/token/system-defaults', async (req, res) => {
  try {
    const defaults = await fetchTarsTokenSystemDefaults();
    return res.json({ defaults });
  } catch (error) {
    logger.error('[GET /api/tars/token/system-defaults] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch token quota defaults');
  }
});

/** Upserts by provider — pwc_tars creates the row when no default exists yet. */
router.put('/token/system-defaults', requireTokenQuotas, async (req, res) => {
  if (!req.body?.provider) {
    return res.status(400).json({ error: 'A provider is required' });
  }
  try {
    const config = await updateTarsTokenSystemDefault(
      actorOf(req),
      pick(req.body, SYSTEM_DEFAULT_FIELDS),
    );
    return res.json({ config });
  } catch (error) {
    logger.error('[PUT /api/tars/token/system-defaults] Failed', error);
    return relayTarsError(res, error, 'Failed to update the token quota default');
  }
});

/**
 * @route POST /api/tars/token/report/overview
 * @desc Group totals for the period, plus the specialized-brain and model
 *       splits. POST because pwc_tars takes the range in the body.
 * @access Menu grant (audit.tokens)
 */
router.post('/token/report/overview', requireTokenReport, async (req, res) => {
  const { range, error } = rangeOf(req.body);
  if (error != null) {
    return res.status(400).json({ error });
  }
  const userGroupIds = Array.isArray(req.body?.user_group_ids)
    ? req.body.user_group_ids.map(String).filter((id) => id !== '')
    : undefined;
  try {
    return res.json(await fetchTarsTokenReportOverview(range, userGroupIds));
  } catch (err) {
    logger.error('[POST /api/tars/token/report/overview] Failed', err);
    return relayTarsError(res, err, 'Failed to run the token usage report');
  }
});

/**
 * @route POST /api/tars/token/report/members
 * @desc Member totals inside the given user groups.
 * @access Menu grant (audit.tokens)
 */
router.post('/token/report/members', requireTokenReport, async (req, res) => {
  const { range, error } = rangeOf(req.body);
  if (error != null) {
    return res.status(400).json({ error });
  }
  const groupIds = Array.isArray(req.body?.user_group_ids)
    ? req.body.user_group_ids.filter((id) => id != null && id !== '').map(String)
    : [];
  if (groupIds.length === 0) {
    return res.status(400).json({ error: 'At least one user group is required' });
  }
  try {
    const members = await fetchTarsTokenReportMembers(range, groupIds);
    return res.json({ members });
  } catch (err) {
    logger.error('[POST /api/tars/token/report/members] Failed', err);
    return relayTarsError(res, err, 'Failed to fetch member token usage');
  }
});

/**
 * @route POST /api/tars/token/report/providers
 * @desc Each named person's usage for the period, split by provider and counted
 *       by user id alone (the personal report's count), for the quota list.
 * @access Menu grant (audit.tokens or admin.token_quotas)
 */
router.post('/token/report/providers', async (req, res) => {
  const { range, error } = rangeOf(req.body);
  if (error != null) {
    return res.status(400).json({ error });
  }
  const userIds = Array.isArray(req.body?.user_ids)
    ? [...new Set(req.body.user_ids.filter((id) => id != null && id !== '').map(String))]
    : [];
  if (userIds.length === 0) {
    return res.status(400).json({ error: 'At least one user is required' });
  }
  try {
    const usage = await fetchTarsTokenReportProviders(range, userIds);
    return res.json({ usage });
  } catch (err) {
    logger.error('[POST /api/tars/token/report/providers] Failed', err);
    return relayTarsError(res, err, 'Failed to fetch token usage by provider');
  }
});

/**
 * @route POST /api/tars/token/report/user
 * @desc One person's period totals and their day-by-day series.
 * @access Menu grant (audit.tokens)
 */
router.post('/token/report/user', requireTokenReport, async (req, res) => {
  const { range, error } = rangeOf(req.body);
  if (error != null) {
    return res.status(400).json({ error });
  }
  if (!req.body?.user_id) {
    return res.status(400).json({ error: 'A user is required' });
  }
  try {
    const usage = await fetchTarsTokenReportUser(range, String(req.body.user_id));
    return res.json({ usage });
  } catch (err) {
    logger.error('[POST /api/tars/token/report/user] Failed', err);
    return relayTarsError(res, err, 'Failed to fetch the user token usage detail');
  }
});

/**
 * @route POST /api/tars/token/report/export
 * @desc The three datasets the CSV export is built from: group totals, every
 *       account's totals, and the raw usage log.
 * @access Menu grant (audit.tokens)
 */
router.post('/token/report/export', requireTokenReport, async (req, res) => {
  const { range, error } = rangeOf(req.body);
  if (error != null) {
    return res.status(400).json({ error });
  }
  try {
    return res.json(await fetchTarsTokenReportExport(range));
  } catch (err) {
    logger.error('[POST /api/tars/token/report/export] Failed', err);
    return relayTarsError(res, err, 'Failed to export the token usage report');
  }
});

/**
 * @route GET /api/tars/token/embedding/summary
 * @desc Embedding token usage for the period, grouped by `group_by` (model,
 *       purpose, knowledge_base, domain, day); a daily report may be split by
 *       one of the others. `user_group_ids` (comma-separated) and `user_id`
 *       narrow it. Kept apart from the chat totals: it never counts against a
 *       quota.
 * @access Menu grant (audit.tokens, checked here; pwc_tars only checks the service key)
 */
router.get('/token/embedding/summary', requireTokenReport, configMiddleware, async (req, res) => {
  const { range, error: rangeError } = rangeOf(req.query);
  if (rangeError != null) {
    return res.status(400).json({ error: rangeError });
  }
  const { query, error } = parseTarsEmbeddingUsageRequest(range, req.query);
  if (error != null) {
    return res.status(400).json({ error });
  }
  try {
    const client = createTarsEmbeddingUsageClient({
      request: langflowServiceFetch,
      config: getTarsEmbeddingUsageConfig(req.config),
    });
    return res.json(await client.fetchSummary(query));
  } catch (err) {
    logger.error('[GET /api/tars/token/embedding/summary] Failed', err);
    return relayTarsError(res, err, 'Failed to fetch embedding token usage');
  }
});

/**
 * @route GET /api/tars/me/token-quotas
 * @desc The signed-in user's own effective quota per provider. The user id comes from
 *       the session, never from the request.
 * @access Any signed-in pwc_tars user
 */
router.get('/me/token-quotas', requireJwtAuth, async (req, res) => {
  if (!req.user?.tarsId) {
    return res.json({ quotas: [] });
  }
  try {
    const quotas = await fetchTarsMyTokenQuotas(req.user.tarsId);
    return res.json({ quotas });
  } catch (error) {
    logger.error('[GET /api/tars/me/token-quotas] Failed', error);
    return relayTarsError(res, error, 'Failed to load your token quota');
  }
});

module.exports = router;
