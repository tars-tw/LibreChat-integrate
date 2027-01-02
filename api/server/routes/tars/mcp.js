const express = require('express');
const { timingSafeEqual } = require('crypto');
const { logger } = require('@librechat/data-schemas');
const {
  isTarsConfigured,
  isTarsMcpEnabled,
  handleTarsMcpRequest,
  deriveTarsMcpGatewayKey,
  adminListTarsMcpServers,
  adminGetTarsMcpServer,
  adminCreateTarsMcpServer,
  adminUpdateTarsMcpServer,
  adminDeleteTarsMcpServer,
  adminBatchDeleteTarsMcpServers,
  adminTestTarsMcpServer,
  adminSyncTarsMcpServer,
  adminParseTarsOpenapi,
  getUserTarsMcpSettings,
  getUserTarsMcpTools,
  updateUserTarsMcpServer,
  saveUserTarsMcpCredentials,
  clearUserTarsMcpCredentials,
  listUserTarsMcpOAuth,
  startUserTarsMcpOAuth,
  completeUserTarsMcpOAuth,
  disconnectUserTarsMcpOAuth,
  invalidateTarsMcpToolsCache,
  adminUpdateTarsMcpTool,
  adminDeleteTarsMcpTool,
  adminListTarsMcpPermissionPrincipals,
  adminGetTarsMcpPermissions,
  adminSaveTarsMcpPermissions,
  adminDeleteTarsMcpPermissions,
  adminGetTarsMcpServerPermissions,
  adminSaveTarsMcpServerPermissions,
  adminGetTarsMcpLogs,
  adminListTarsMcpSystemVariables,
  configureTarsMcpAccess,
  withTarsDirectTools,
  adminListTarsDirectTools,
  adminSetTarsDirectEnabledTools,
  adminSetTarsMcpFileFields,
  readTarsOidcTeardownTargets,
  movedTarsOidcTargets,
  deletedTarsOidcTargets,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin, configMiddleware } = require('~/server/middleware');
const { invalidateConfigCaches } = require('~/server/services/Config');
const { getMCPServersRegistry } = require('~/config');
const { resolveAllMcpConfigs } = require('~/server/services/MCP');
const { loadMCPServerCatalogs } = require('~/server/services/Tools/mcp');
const tarsMcpGrantEnable = require('~/server/services/tarsMcpGrantEnable');
const tarsOidcTeardown = require('~/server/services/tarsOidcTeardown');
require('~/server/services/workflowShareAccess');
const { getUserById } = require('~/models');

const router = express.Router();

configureTarsMcpAccess({
  resolveTarsId: async (userId) => (await getUserById(userId, 'tarsId'))?.tarsId,
});

/** The operator's allowlists, which OIDC issuer and server URLs are validated against. */
const mcpAllowlists = (req) =>
  getMCPServersRegistry().resolveAllowlists({ userId: req.user.id, role: req.user.role });

/** The tools of a user's OIDC servers, which only that user's own connection can list. */
const directToolCatalog = (req) => {
  let configsRead;
  return async (entryNames, signal) => {
    configsRead ??= resolveAllMcpConfigs(req.user.id, req.user);
    const configs = await configsRead;
    const { serverTools } = await loadMCPServerCatalogs({
      user: req.user,
      servers: entryNames.flatMap((serverName) =>
        configs[serverName] ? [{ serverName, serverConfig: configs[serverName] }] : [],
      ),
      signal,
      recoveryPolicy: req.config?.mcpSettings?.catalogRecovery,
    });
    return serverTools;
  };
};

const directToolTimeout = (req) => req.config?.config?.tars?.directToolCatalogTimeoutMs;

function jsonRpcError(res, status, code, message) {
  return res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });
}

function gatewayKeyMatches(provided) {
  const expected = deriveTarsMcpGatewayKey();
  if (!expected || typeof provided !== 'string' || provided.length === 0) {
    return false;
  }
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return (
    providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer)
  );
}

/**
 * Maps the `X-Tars-User-Id` header (the LibreChat Mongo user id, expanded from
 * the `{{LIBRECHAT_USER_ID}}` placeholder) to the linked pwc_tars user id.
 * Unlinked or unknown users resolve to null and the gateway fails closed to an
 * empty tool list.
 */
async function resolveTarsUserId(headerValue) {
  if (typeof headerValue !== 'string' || headerValue.length === 0) {
    return null;
  }
  try {
    const user = await getUserById(headerValue, 'tarsId');
    return user?.tarsId || null;
  } catch (error) {
    logger.warn('[POST /api/tars/mcp] Failed to resolve user from X-Tars-User-Id header', error);
    return null;
  }
}

/**
 * The `X-Tars-Conversation-Id` header, sent only by entries whose pwc_tars server
 * binds `{{TARS_CONVERSATION_ID}}` (see `buildServerEntry`). pwc_tars validates the
 * format, so a missing or malformed value just leaves the variable unset there.
 */
function conversationIdFrom(headerValue) {
  return typeof headerValue === 'string' && headerValue.length > 0 ? headerValue : undefined;
}

const gatewayHandler = (serverIdFrom) => async (req, res) => {
  if (!isTarsMcpEnabled()) {
    return jsonRpcError(res, 404, -32001, 'TARS MCP gateway is disabled');
  }
  if (!gatewayKeyMatches(req.headers['x-tars-gateway-key'])) {
    return jsonRpcError(res, 403, -32002, 'Forbidden');
  }
  const serverId = serverIdFrom?.(req);
  try {
    const userId = req.headers['x-tars-user-id'];
    const tarsUserId = await resolveTarsUserId(userId);
    const conversationId = conversationIdFrom(req.headers['x-tars-conversation-id']);
    await handleTarsMcpRequest({
      req,
      res,
      body: req.body,
      tarsUserId,
      serverId,
      userId,
      conversationId,
    });
  } catch (error) {
    logger.error('[POST /api/tars/mcp] MCP gateway request failed', error);
    if (!res.headersSent) {
      return jsonRpcError(res, 500, -32603, 'Internal server error');
    }
  }
};

/**
 * @route POST /api/tars/mcp
 * @deprecated Aggregate gateway (single `tars` entry exposing every server's
 * tools). Kept for admin-managed YAML entries pinned to the old URL; the
 * injected per-server entries use `POST /api/tars/mcp/:serverId`.
 * @access Internal — LibreChat's own MCP client, authenticated by gateway key (not JWT).
 */
router.post('/mcp', gatewayHandler());

/** Stateless gateway: no SSE stream to open (GET) and no session to delete (DELETE). */
const methodNotAllowed = (req, res) => jsonRpcError(res, 405, -32000, 'Method not allowed');
router.get('/mcp', methodNotAllowed);
router.delete('/mcp', methodNotAllowed);

/**
 * Invalidates every cache a pwc_tars MCP mutation can affect: the gateway's
 * per-user tool cache and LibreChat's config caches (so the injected per-server
 * entries reflect the change on the next request). Best-effort — a failed
 * invalidation only delays freshness until the TTL/restart.
 */
async function invalidateMcpCaches(label) {
  invalidateTarsMcpToolsCache();
  try {
    await invalidateConfigCaches();
  } catch (error) {
    logger.error(`[${label}] Config cache invalidation failed`, error);
  }
}

/**
 * Admin proxy for managing pwc_tars MCP servers (openapi / custom_api) from
 * LibreChat. pwc_tars stays the source of truth; nothing is stored locally.
 * @access Admin (pwc_tars)
 */
const requireTarsMcp = (req, res, next) => {
  if (!isTarsConfigured()) {
    return res.status(503).json({ error: 'pwc_tars integration is not configured' });
  }
  return next();
};

/** pwc_tars 4xx (validation / not-found / forbidden) pass through; the rest surface as 502. */
const proxyErrorResponse = (label, error, res) => {
  logger.error(`[${label}] pwc_tars MCP request failed`, error);
  const status =
    typeof error?.status === 'number' && error.status >= 400 && error.status < 500
      ? error.status
      : 502;
  const message = error?.serverMessage || 'pwc_tars MCP request failed';
  return res.status(status).json({ error: message });
};

const adminHandler = (label, handler) => async (req, res) => {
  try {
    return res.json((await handler(req)) ?? {});
  } catch (error) {
    return proxyErrorResponse(label, error, res);
  }
};

const adminMiddleware = [requireJwtAuth, requireTarsAdmin, requireTarsMcp];

router.get(
  '/mcp/admin/servers',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/servers', async () => ({
    servers: await adminListTarsMcpServers(),
  })),
);

router.get(
  '/mcp/admin/servers/:serverId',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/servers/:serverId', async (req) => ({
    server: await adminGetTarsMcpServer(req.params.serverId),
  })),
);

router.post(
  '/mcp/admin/servers',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/servers', async (req) => {
    const server = await adminCreateTarsMcpServer(
      req.body ?? {},
      req.user.tarsId,
      await mcpAllowlists(req),
    );
    await invalidateMcpCaches('POST /api/tars/mcp/admin/servers');
    return { server };
  }),
);

router.put(
  '/mcp/admin/servers/:serverId',
  adminMiddleware,
  adminHandler('PUT /api/tars/mcp/admin/servers/:serverId', async (req) => {
    const allowlists = await mcpAllowlists(req);
    const targets = await readTarsOidcTeardownTargets([req.params.serverId], allowlists);
    const server = await adminUpdateTarsMcpServer(
      req.params.serverId,
      req.body ?? {},
      req.user.tarsId,
      allowlists,
    );
    await invalidateMcpCaches('PUT /api/tars/mcp/admin/servers/:serverId');
    await tarsOidcTeardown(movedTarsOidcTargets(targets, server), req.user.id);
    return { server };
  }),
);

router.delete(
  '/mcp/admin/servers/:serverId',
  adminMiddleware,
  adminHandler('DELETE /api/tars/mcp/admin/servers/:serverId', async (req) => {
    const targets = await readTarsOidcTeardownTargets(
      [req.params.serverId],
      await mcpAllowlists(req),
    );
    await adminDeleteTarsMcpServer(req.params.serverId, req.user.tarsId);
    await invalidateMcpCaches('DELETE /api/tars/mcp/admin/servers/:serverId');
    await tarsOidcTeardown(targets, req.user.id);
    return { success: true };
  }),
);

router.post(
  '/mcp/admin/servers/batch-delete',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/servers/batch-delete', async (req) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      const error = new Error('ids is required');
      error.status = 400;
      error.serverMessage = 'ids is required';
      throw error;
    }
    const targets = await readTarsOidcTeardownTargets(ids, await mcpAllowlists(req));
    const result = await adminBatchDeleteTarsMcpServers(ids, req.user.tarsId);
    await invalidateMcpCaches('POST /api/tars/mcp/admin/servers/batch-delete');
    await tarsOidcTeardown(deletedTarsOidcTargets(targets, result), req.user.id);
    return { result };
  }),
);

router.post(
  '/mcp/admin/servers/:serverId/test',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/servers/:serverId/test', async (req) => ({
    result: await adminTestTarsMcpServer(
      req.params.serverId,
      req.user.tarsId,
      await mcpAllowlists(req),
    ),
  })),
);

router.post(
  '/mcp/admin/servers/:serverId/sync',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/servers/:serverId/sync', async (req) => {
    const result = await adminSyncTarsMcpServer(req.params.serverId, req.user.tarsId);
    await invalidateMcpCaches('POST /api/tars/mcp/admin/servers/:serverId/sync');
    return { result };
  }),
);

router.post(
  '/mcp/admin/parse-openapi',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/parse-openapi', async (req) => ({
    parsed: await adminParseTarsOpenapi(req.body ?? {}, req.user.tarsId),
  })),
);

router.get(
  '/mcp/admin/servers/:serverId/direct-tools',
  adminMiddleware,
  configMiddleware,
  adminHandler('GET /api/tars/mcp/admin/servers/:serverId/direct-tools', (req) =>
    adminListTarsDirectTools(req.params.serverId, directToolCatalog(req), directToolTimeout(req)),
  ),
);

router.put(
  '/mcp/admin/servers/:serverId/direct-tools',
  adminMiddleware,
  adminHandler('PUT /api/tars/mcp/admin/servers/:serverId/direct-tools', async (req) => {
    const enabled_tools = await adminSetTarsDirectEnabledTools(
      req.params.serverId,
      req.body?.enabled_tools,
      req.user.tarsId,
    );
    await invalidateMcpCaches('PUT /api/tars/mcp/admin/servers/:serverId/direct-tools');
    return { enabled_tools };
  }),
);

/** Which fields of an external server's tool take a file, where its definition does not say so. */
router.put(
  '/mcp/admin/servers/:serverId/file-fields',
  adminMiddleware,
  adminHandler('PUT /api/tars/mcp/admin/servers/:serverId/file-fields', async (req) => {
    await adminSetTarsMcpFileFields(req.params.serverId, req.body, req.user.tarsId);
    await invalidateMcpCaches('PUT /api/tars/mcp/admin/servers/:serverId/file-fields');
    return { success: true };
  }),
);

router.put(
  '/mcp/admin/tools/:toolId',
  adminMiddleware,
  adminHandler('PUT /api/tars/mcp/admin/tools/:toolId', async (req) => {
    const { is_enabled, description, input_schema } = req.body ?? {};
    const tool = await adminUpdateTarsMcpTool(
      req.params.toolId,
      { is_enabled, description, input_schema },
      req.user.tarsId,
    );
    await invalidateMcpCaches('PUT /api/tars/mcp/admin/tools/:toolId');
    return { tool };
  }),
);

router.delete(
  '/mcp/admin/tools/:toolId',
  adminMiddleware,
  adminHandler('DELETE /api/tars/mcp/admin/tools/:toolId', async (req) => {
    await adminDeleteTarsMcpTool(req.params.toolId, req.user.tarsId);
    await invalidateMcpCaches('DELETE /api/tars/mcp/admin/tools/:toolId');
    return { success: true };
  }),
);

router.get(
  '/mcp/admin/system-variables',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/system-variables', async (req) => ({
    variables: await adminListTarsMcpSystemVariables(req.user.tarsId),
  })),
);

/** MCP grants assigned to users / groups (`sys_mcp_permission`); pwc_tars validates every payload. */
router.get(
  '/mcp/admin/permissions/principals',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/permissions/principals', async (req) => ({
    principals: await adminListTarsMcpPermissionPrincipals(req.user.tarsId),
  })),
);

router.get(
  '/mcp/admin/permissions',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/permissions', async (req) => ({
    permissions: await adminGetTarsMcpPermissions(req.query ?? {}, req.user.tarsId),
  })),
);

router.post(
  '/mcp/admin/permissions/save',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/permissions/save', async (req) => {
    const result = await tarsMcpGrantEnable.saveThenEnable(req.user.tarsId, () =>
      adminSaveTarsMcpPermissions(req.body ?? {}, req.user.tarsId),
    );
    await invalidateMcpCaches('POST /api/tars/mcp/admin/permissions/save');
    return { result };
  }),
);

router.delete(
  '/mcp/admin/permissions',
  adminMiddleware,
  adminHandler('DELETE /api/tars/mcp/admin/permissions', async (req) => {
    const deleted = await adminDeleteTarsMcpPermissions(req.query ?? {}, req.user.tarsId);
    await invalidateMcpCaches('DELETE /api/tars/mcp/admin/permissions');
    return { deleted };
  }),
);

router.get(
  '/mcp/admin/permissions/server',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/permissions/server', async (req) => ({
    permissions: await adminGetTarsMcpServerPermissions(req.query ?? {}, req.user.tarsId),
  })),
);

router.post(
  '/mcp/admin/permissions/server/save',
  adminMiddleware,
  adminHandler('POST /api/tars/mcp/admin/permissions/server/save', async (req) => {
    const result = await tarsMcpGrantEnable.saveThenEnable(req.user.tarsId, () =>
      adminSaveTarsMcpServerPermissions(req.body ?? {}, req.user.tarsId),
    );
    await invalidateMcpCaches('POST /api/tars/mcp/admin/permissions/server/save');
    return { result };
  }),
);

router.get(
  '/mcp/admin/logs',
  adminMiddleware,
  adminHandler('GET /api/tars/mcp/admin/logs', async (req) => ({
    logs: await adminGetTarsMcpLogs({
      conversation_id: req.query.conversation_id,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    }),
  })),
);

/**
 * User-facing proxy: the authenticated user's own pwc_tars MCP settings
 * (visible servers/tools, per-tool toggles, verified credentials).
 * @access Private (tars-linked users; unlinked users get an empty list)
 */
const userMiddleware = [requireJwtAuth, requireTarsMcp];

const userHandler = (label, handler) => async (req, res) => {
  try {
    const tarsId = req.user?.tarsId;
    if (!tarsId) {
      return res.status(403).json({ error: 'This account is not linked to pwc_tars' });
    }
    return res.json((await handler(req, tarsId)) ?? {});
  } catch (error) {
    return proxyErrorResponse(label, error, res);
  }
};

router.get(
  '/mcp/user/settings',
  userMiddleware,
  configMiddleware,
  userHandler('GET /api/tars/mcp/user/settings', async (req, tarsId) => ({
    servers: await withTarsDirectTools(
      await getUserTarsMcpSettings(tarsId),
      directToolCatalog(req),
      directToolTimeout(req),
    ),
  })),
);

/** The chat menu's MCP servers: everything assigned to the user or their groups, no brain scoping. */
router.get(
  '/mcp/user/tools',
  userMiddleware,
  configMiddleware,
  userHandler('GET /api/tars/mcp/user/tools', async (req, tarsId) => ({
    servers: await getUserTarsMcpTools(tarsId, directToolCatalog(req), directToolTimeout(req)),
  })),
);

router.put(
  '/mcp/user/servers/:serverId',
  userMiddleware,
  userHandler('PUT /api/tars/mcp/user/servers/:serverId', async (req, tarsId) => {
    const { is_enabled, tool_config } = req.body ?? {};
    await updateUserTarsMcpServer(tarsId, req.params.serverId, { is_enabled, tool_config });
    return { success: true };
  }),
);

router.put(
  '/mcp/user/servers/:serverId/credentials',
  userMiddleware,
  userHandler('PUT /api/tars/mcp/user/servers/:serverId/credentials', async (req, tarsId) => ({
    result: await saveUserTarsMcpCredentials(
      tarsId,
      req.params.serverId,
      req.body?.credentials ?? {},
    ),
  })),
);

router.delete(
  '/mcp/user/servers/:serverId/credentials',
  userMiddleware,
  userHandler('DELETE /api/tars/mcp/user/servers/:serverId/credentials', async (req, tarsId) => {
    await clearUserTarsMcpCredentials(tarsId, req.params.serverId);
    return { success: true };
  }),
);

/**
 * The user's own sign-ins to pwc_tars servers that run on the user's OAuth account (e.g.
 * Microsoft 365). pwc_tars holds the tokens; these routes only start the sign-in and hand the
 * provider's answer from the callback page back to pwc_tars, signed as the user.
 */
router.get(
  '/mcp/user/oauth',
  userMiddleware,
  userHandler('GET /api/tars/mcp/user/oauth', async (_req, tarsId) => ({
    servers: await listUserTarsMcpOAuth(tarsId),
  })),
);

router.post(
  '/mcp/user/oauth/token',
  userMiddleware,
  userHandler('POST /api/tars/mcp/user/oauth/token', async (req, tarsId) => {
    const { code, state } = req.body ?? {};
    if (typeof code !== 'string' || typeof state !== 'string' || !code || !state) {
      const error = new Error('code and state are required');
      error.status = 400;
      error.serverMessage = 'code and state are required';
      throw error;
    }
    return { result: await completeUserTarsMcpOAuth(tarsId, code, state) };
  }),
);

router.post(
  '/mcp/user/oauth/:serverId/authorize',
  userMiddleware,
  userHandler('POST /api/tars/mcp/user/oauth/:serverId/authorize', async (req, tarsId) => ({
    result: await startUserTarsMcpOAuth(tarsId, req.params.serverId),
  })),
);

router.delete(
  '/mcp/user/oauth/:serverId',
  userMiddleware,
  userHandler('DELETE /api/tars/mcp/user/oauth/:serverId', async (req, tarsId) => {
    await disconnectUserTarsMcpOAuth(tarsId, req.params.serverId);
    return { success: true };
  }),
);

/**
 * @route POST /api/tars/mcp/:serverId
 * @desc Per-server loopback MCP gateway — the target of the injected
 * `tars_<code>` mcpConfig entries. Registered last so the literal
 * `/mcp/admin/*` and `/mcp/user/*` paths always win.
 * @access Internal — LibreChat's own MCP client, authenticated by gateway key (not JWT).
 */
router.post(
  '/mcp/:serverId',
  gatewayHandler((req) => req.params.serverId),
);
router.get('/mcp/:serverId', methodNotAllowed);
router.delete('/mcp/:serverId', methodNotAllowed);

module.exports = router;
