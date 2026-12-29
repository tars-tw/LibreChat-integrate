import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import { TARS_MCP_FILE_FIELD_MODES } from 'librechat-data-provider';
import type {
  TTarsMcpFileField,
  TTarsMcpPermission,
  TTarsMcpSystemVariable,
  TTarsMcpServerPermission,
  TTarsMcpPermissionPrincipal,
  TTarsMcpPermissionSaveResult,
  TTarsMcpPermissionSavePayload,
  TTarsMcpServerPermissionSaveResult,
  TTarsMcpServerPermissionSavePayload,
  TTarsMcpDirectToolsStatus,
  TTarsMcpLog,
} from 'librechat-data-provider';
import type { DirectCatalogTool, TarsDirectToolCatalog } from './catalog';
import type { TarsOidcPolicy } from './oidc';
import {
  isTarsOidcServer,
  sealTarsOidcInput,
  testTarsOidcServer,
  TarsOidcConfigError,
  redactTarsOidcServer,
  isTarsDirectOidcServer,
  tarsDirectEnabledTools,
} from './oidc';
import {
  listTarsFileFields,
  FILE_FIELDS_CONFIG_KEY,
  readTarsFileFieldConfig,
  describeExternalFileFields,
} from './fields';
import { directToolsFailureStatus, listDirectCatalogTools, loadDirectCatalogs } from './catalog';
import { readTarsAccountNames } from '~/tars/users';
import { gatewayNameFor } from './names';
import { tarsMcpFetch } from './client';

/**
 * Admin-side proxy for managing pwc_tars MCP servers from LibreChat. pwc_tars
 * stays the source of truth — every call goes straight to its `/api/mcp` REST
 * API; nothing is persisted in LibreChat. Mutations sit behind pwc_tars's
 * `@admin_required`, so they take the acting admin's pwc_tars id (`asUser`)
 * and are sent with that admin's bearer.
 */

/** `McpServer.to_dict()` plus route-injected fields (admin listing/detail). */
export interface TarsMcpServerDetail {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  type: 'openapi' | 'custom_api' | 'external' | 'builtin';
  is_enabled: boolean;
  priority?: number | null;
  tags?: string[] | null;
  connection_config?: Record<string, unknown> | null;
  tool_config?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
  tool_count?: number;
  requires_user_credentials?: boolean;
  tools?: TarsMcpToolDetail[];
}

/** `McpTool.to_dict()` row. */
export interface TarsMcpToolDetail {
  id: string;
  mcp_server_id: string;
  name: string;
  description?: string | null;
  input_schema?: Record<string, unknown> | null;
  is_enabled: boolean;
  /** Added here for `external` servers: the fields an admin may say take a file. */
  file_fields?: TTarsMcpFileField[];
}

/** Create/update payload for a pwc_tars MCP server (openapi / custom_api / external). */
export interface TarsMcpServerInput {
  name: string;
  code?: string;
  description?: string;
  type: 'openapi' | 'custom_api' | 'external';
  is_enabled?: boolean;
  priority?: number;
  tags?: string[];
  connection_config: Record<string, unknown>;
  tool_config?: Record<string, unknown>;
  env_vars?: Record<string, string>;
}

/** Per-tool update payload (`PUT /api/mcp/tools/<id>`). */
export interface TarsMcpToolInput {
  description?: string;
  is_enabled?: boolean;
  input_schema?: Record<string, unknown>;
}

/** One `mcp_logs` audit row, with the account its `sys_user_id` names. */
export type TarsMcpLogRow = TTarsMcpLog;

export interface TarsMcpSyncResult {
  synced_count?: number;
  created_count?: number;
  updated_count?: number;
  deleted_count?: number;
  /** OpenAPI tools withheld because a fixed value names a field the spec no longer has. */
  blocked_tools?: Array<{ name: string; missing_fields: string[] }>;
  [key: string]: unknown;
}

export interface TarsMcpParsedSpec {
  api_info?: Record<string, unknown>;
  base_url?: string;
  tools?: Array<Record<string, unknown>>;
  tool_count?: number;
  login_hint?: Record<string, unknown> | null;
}

export async function adminListTarsMcpServers(): Promise<TarsMcpServerDetail[]> {
  const servers = await tarsMcpFetch<TarsMcpServerDetail[]>('/api/mcp/servers');
  return (servers ?? []).map(redactTarsOidcServer);
}

/** The stored row, sealed OIDC secret included; never hand this to a response. */
async function readStoredServer(serverId: string): Promise<TarsMcpServerDetail | undefined> {
  return tarsMcpFetch<TarsMcpServerDetail>(`/api/mcp/servers/${encodeURIComponent(serverId)}`);
}

/** An external server's tools with their text fields; pwc_tars marks the other types' itself. */
function withFileFields(server: TarsMcpServerDetail): TarsMcpServerDetail {
  if (server.type !== 'external' || !server.tools) {
    return server;
  }
  const byTool = readTarsFileFieldConfig(server.tool_config);
  const tools = server.tools.map((tool) => {
    const described = describeExternalFileFields(tool.input_schema ?? {}, byTool?.[tool.name]);
    return { ...tool, file_fields: listTarsFileFields(described, byTool?.[tool.name]) };
  });
  return { ...server, tools };
}

export async function adminGetTarsMcpServer(serverId: string): Promise<TarsMcpServerDetail | null> {
  const server = await readStoredServer(serverId);
  return server ? withFileFields(redactTarsOidcServer(server)) : null;
}

export async function adminCreateTarsMcpServer(
  input: TarsMcpServerInput,
  asUser: string,
  policy?: TarsOidcPolicy,
): Promise<TarsMcpServerDetail | undefined> {
  const server = await tarsMcpFetch<TarsMcpServerDetail>('/api/mcp/servers', {
    method: 'POST',
    body: await sealTarsOidcInput(input, { policy }),
    asUser,
  });
  return server && redactTarsOidcServer(server);
}

export async function adminUpdateTarsMcpServer(
  serverId: string,
  input: Partial<TarsMcpServerInput>,
  asUser: string,
  policy?: TarsOidcPolicy,
): Promise<TarsMcpServerDetail | undefined> {
  const isOidc = input.connection_config != null && isTarsOidcServer(input);
  const previous = isOidc ? await readStoredServer(serverId) : undefined;
  const server = await tarsMcpFetch<TarsMcpServerDetail>(
    `/api/mcp/servers/${encodeURIComponent(serverId)}`,
    {
      method: 'PUT',
      body: await sealTarsOidcInput(input, { policy, previous }),
      asUser,
    },
  );
  return server && redactTarsOidcServer(server);
}

/** A direct OIDC server, the only kind whose tools an admin opens here rather than in pwc_tars. */
async function readStoredDirectOidcServer(serverId: string): Promise<TarsMcpServerDetail> {
  const stored = await readStoredServer(serverId);
  if (!stored || !isTarsDirectOidcServer(stored)) {
    throw new TarsOidcConfigError('此伺服器不是以 OIDC 直接連線的外部 MCP 伺服器');
  }
  return stored;
}

/** One tool of an OIDC server as the admin switches it for everyone. */
export interface TarsMcpDirectAdminTool {
  name: string;
  description?: string | null;
  is_enabled: boolean;
  /** Its text fields, for the admin to say which take a file. */
  file_fields?: TTarsMcpFileField[];
}

/**
 * pwc_tars has no tool rows for an OIDC server, so the list comes from the admin's own connection
 * and is empty until they are assigned and signed in. Tools opened earlier stay listed, so one the
 * admin's connection no longer shows can still be closed.
 */
export async function adminListTarsDirectTools(
  serverId: string,
  loadCatalog: TarsDirectToolCatalog,
  timeoutMs?: number,
): Promise<{ tools: TarsMcpDirectAdminTool[]; tools_status: TTarsMcpDirectToolsStatus }> {
  const stored = await readStoredDirectOidcServer(serverId);
  const enabled = tarsDirectEnabledTools(stored);
  const gatewayName = gatewayNameFor(serverId, stored.code);
  let listed: DirectCatalogTool[] = [];
  let failure: TTarsMcpDirectToolsStatus | undefined;
  if (gatewayName != null) {
    try {
      const catalogs = await loadDirectCatalogs(loadCatalog, [gatewayName], timeoutMs);
      listed = listDirectCatalogTools(gatewayName, catalogs.get(gatewayName));
    } catch (error) {
      logger.warn(`[tars-mcp] Failed to read the tools of OIDC server ${serverId}`, error);
      failure = directToolsFailureStatus(error);
    }
  }
  const byTool = readTarsFileFieldConfig(stored.tool_config);
  const names = new Set(listed.map((tool) => tool.name));
  return {
    tools: [
      ...listed.map(({ name, description, input_schema }) => ({
        name,
        description,
        is_enabled: enabled.has(name),
        file_fields: listTarsFileFields(input_schema, byTool?.[name]),
      })),
      ...[...enabled]
        .filter((name) => !names.has(name))
        .map((name) => ({ name, is_enabled: true })),
    ],
    tools_status: failure ?? (listed.length === 0 ? 'not_connected' : 'ok'),
  };
}

/** Replaces the server's allow-list; the rest of the row's `tool_config` is kept. */
export async function adminSetTarsDirectEnabledTools(
  serverId: string,
  enabledTools: unknown,
  asUser: string,
): Promise<string[]> {
  if (
    !Array.isArray(enabledTools) ||
    !enabledTools.every((name) => typeof name === 'string' && name.trim() !== '')
  ) {
    throw new TarsOidcConfigError('enabled_tools 必須為工具名稱陣列');
  }
  const stored = await readStoredDirectOidcServer(serverId);
  const enabled_tools = [...new Set(enabledTools as string[])];
  await tarsMcpFetch(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
    method: 'PUT',
    body: { tool_config: { ...stored.tool_config, enabled_tools } },
    asUser,
  });
  return enabled_tools;
}

const fileFieldsInput = z.object({
  tool_name: z.string().min(1),
  fields: z
    .array(
      z.object({
        path: z.string().min(1),
        mode: z.enum([...TARS_MCP_FILE_FIELD_MODES, 'auto']),
      }),
    )
    .min(1),
});

/**
 * Sets how the given fields of one external tool take a file; its other fields and the rest of the
 * row's `tool_config` are kept. `auto` leaves a field to the tool's own definition, so it is not
 * stored.
 */
export async function adminSetTarsMcpFileFields(
  serverId: string,
  input: unknown,
  asUser: string,
): Promise<void> {
  const parsed = fileFieldsInput.safeParse(input);
  if (!parsed.success) {
    throw new TarsOidcConfigError('fields 必須為欄位路徑與檔案格式的清單');
  }
  const stored = await readStoredServer(serverId);
  if (stored?.type !== 'external') {
    throw new TarsOidcConfigError('只有外部 MCP 伺服器需要指定檔案欄位');
  }
  const { tool_name, fields } = parsed.data;
  const { [tool_name]: current, ...others } = readTarsFileFieldConfig(stored.tool_config) ?? {};
  const changed = Object.fromEntries(fields.map(({ path, mode }) => [path, mode]));
  const chosen = Object.entries({ ...current, ...changed }).filter(([, mode]) => mode !== 'auto');
  const byTool = {
    ...others,
    ...(chosen.length > 0 && { [tool_name]: Object.fromEntries(chosen) }),
  };
  await tarsMcpFetch(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
    method: 'PUT',
    body: { tool_config: { ...stored.tool_config, [FILE_FIELDS_CONFIG_KEY]: byTool } },
    asUser,
  });
}

export async function adminDeleteTarsMcpServer(serverId: string, asUser: string): Promise<void> {
  await tarsMcpFetch(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
    method: 'DELETE',
    asUser,
  });
}

/** Result of `POST /api/mcp/servers/batch-delete` — some ids may be skipped or not found. */
export interface TarsMcpBatchDeleteResult {
  deleted: { id: string; name: string }[];
  skipped: { id: string; name: string; reason: string }[];
  not_found: string[];
  deleted_count: number;
  skipped_count: number;
  failed_count: number;
}

export async function adminBatchDeleteTarsMcpServers(
  ids: string[],
  asUser: string,
): Promise<TarsMcpBatchDeleteResult | undefined> {
  return tarsMcpFetch<TarsMcpBatchDeleteResult>('/api/mcp/servers/batch-delete', {
    method: 'POST',
    body: { ids },
    asUser,
  });
}

/**
 * Type-specific connectivity + auth probe (parses spec / validates config / probes auth). An OIDC
 * server's provider is checked here, since only LibreChat signs in to it; one pwc_tars executes is
 * then also tested by pwc_tars for its spec or tool config, whose result wins where both answer.
 */
export async function adminTestTarsMcpServer(
  serverId: string,
  asUser: string,
  policy?: TarsOidcPolicy,
): Promise<Record<string, unknown> | undefined> {
  const stored = await readStoredServer(serverId);
  const oidc = stored && isTarsOidcServer(stored) ? await testTarsOidcServer(stored, policy) : null;
  if (oidc && stored && isTarsDirectOidcServer(stored)) {
    return oidc;
  }
  const tested = await tarsMcpFetch<Record<string, unknown>>(
    `/api/mcp/servers/${encodeURIComponent(serverId)}/test`,
    { method: 'POST', body: {}, timeoutMs: 60_000, asUser },
  );
  return oidc ? { ...oidc, ...tested } : tested;
}

/** Materializes the server's tool definitions into pwc_tars `mcp_tools` rows. */
export async function adminSyncTarsMcpServer(
  serverId: string,
  asUser: string,
): Promise<TarsMcpSyncResult | undefined> {
  /**
   * pwc_tars holds no user token, so syncing a direct OIDC server could only fail; its tools come
   * from each user's connection. A spec or tool config needs no token, so those still sync.
   */
  const stored = await readStoredServer(serverId);
  if (stored && isTarsDirectOidcServer(stored)) {
    return { synced_count: 0, created_count: 0, updated_count: 0, deleted_count: 0 };
  }
  return tarsMcpFetch<TarsMcpSyncResult>(`/api/mcp/servers/${encodeURIComponent(serverId)}/sync`, {
    method: 'POST',
    body: {},
    timeoutMs: 60_000,
    asUser,
  });
}

/** Parses an OpenAPI/Swagger spec (URL or file) and previews the generated tools. */
export async function adminParseTarsOpenapi(
  body: {
    openapi_url?: string;
    openapi_file?: string;
    base_url?: string;
    timeout?: number;
    /** Naming options so the previewed tool names match what sync stores. */
    tool_config?: Record<string, unknown>;
  },
  asUser: string,
): Promise<TarsMcpParsedSpec | undefined> {
  return tarsMcpFetch<TarsMcpParsedSpec>('/api/mcp/parse-openapi', {
    method: 'POST',
    body,
    timeoutMs: 60_000,
    asUser,
  });
}

/** Per-tool enable/disable or description/schema override. */
export async function adminUpdateTarsMcpTool(
  toolId: string,
  input: TarsMcpToolInput,
  asUser: string,
): Promise<TarsMcpToolDetail | undefined> {
  return tarsMcpFetch<TarsMcpToolDetail>(`/api/mcp/tools/${encodeURIComponent(toolId)}`, {
    method: 'PUT',
    body: input,
    asUser,
  });
}

export async function adminDeleteTarsMcpTool(toolId: string, asUser: string): Promise<void> {
  await tarsMcpFetch(`/api/mcp/tools/${encodeURIComponent(toolId)}`, {
    method: 'DELETE',
    asUser,
  });
}

/** Identifies one principal: exactly one of the two (pwc_tars rejects anything else with 400). */
export interface TarsMcpPermissionTarget {
  user_id?: string;
  user_group_id?: string;
}

/** Only string values reach pwc_tars — an Express query may also carry arrays or objects. */
function permissionTargetQuery(target: TarsMcpPermissionTarget): Record<string, string> {
  const query: Record<string, string> = {};
  if (typeof target.user_id === 'string' && target.user_id !== '') {
    query.user_id = target.user_id;
  }
  if (typeof target.user_group_id === 'string' && target.user_group_id !== '') {
    query.user_group_id = target.user_group_id;
  }
  return query;
}

/**
 * Users and groups holding `sys_mcp_permission` grants, disabled ones included
 * (shown as 已停用 and removable only). Every permission endpoint is
 * `@admin_required` on pwc_tars, reads included, so all of them carry `asUser`.
 */
export async function adminListTarsMcpPermissionPrincipals(
  asUser: string,
): Promise<TTarsMcpPermissionPrincipal[]> {
  const rows = await tarsMcpFetch<TTarsMcpPermissionPrincipal[]>('/api/mcp/permission/principals', {
    asUser,
  });
  return rows ?? [];
}

/** One user's or group's own grants (not what a user inherits from groups). */
export async function adminGetTarsMcpPermissions(
  target: TarsMcpPermissionTarget,
  asUser: string,
): Promise<TTarsMcpPermission[]> {
  const rows = await tarsMcpFetch<TTarsMcpPermission[]>('/api/mcp/permission', {
    query: permissionTargetQuery(target),
    asUser,
  });
  return rows ?? [];
}

/**
 * Overwrites the grants of every listed user and group (unchecked servers are
 * removed). pwc_tars validates the payload and refuses disabled principals.
 */
export async function adminSaveTarsMcpPermissions(
  payload: TTarsMcpPermissionSavePayload,
  asUser: string,
): Promise<TTarsMcpPermissionSaveResult | undefined> {
  return tarsMcpFetch<TTarsMcpPermissionSaveResult>('/api/mcp/permission/save', {
    method: 'POST',
    body: {
      user_ids: payload.user_ids,
      user_group_ids: payload.user_group_ids,
      servers: payload.servers,
    },
    asUser,
  });
}

/** Removes every grant of one user or group; returns how many rows went. */
export async function adminDeleteTarsMcpPermissions(
  target: TarsMcpPermissionTarget,
  asUser: string,
): Promise<number> {
  const result = await tarsMcpFetch<{ deleted?: number }>('/api/mcp/permission', {
    method: 'DELETE',
    query: permissionTargetQuery(target),
    asUser,
  });
  return result?.deleted ?? 0;
}

/** One server's assignees with their tool scope, disabled ones included (server-centric view). */
export async function adminGetTarsMcpServerPermissions(
  query: { mcp_server_id?: unknown },
  asUser: string,
): Promise<TTarsMcpServerPermission[]> {
  const serverId = query.mcp_server_id;
  const rows = await tarsMcpFetch<TTarsMcpServerPermission[]>('/api/mcp/permission/server', {
    query: typeof serverId === 'string' && serverId !== '' ? { mcp_server_id: serverId } : {},
    asUser,
  });
  return rows ?? [];
}

/**
 * Overwrites one server's assignees: listed principals are upserted, every other principal
 * loses this server, their other servers are untouched. pwc_tars validates the payload.
 */
export async function adminSaveTarsMcpServerPermissions(
  payload: TTarsMcpServerPermissionSavePayload,
  asUser: string,
): Promise<TTarsMcpServerPermissionSaveResult | undefined> {
  return tarsMcpFetch<TTarsMcpServerPermissionSaveResult>('/api/mcp/permission/server/save', {
    method: 'POST',
    body: { mcp_server_id: payload.mcp_server_id, principals: payload.principals },
    asUser,
  });
}

/**
 * The `{{TARS_*}}` variables a custom_api / openapi field's fixed value may bind, each with
 * the value it resolves to for `tarsUserId` (null when that user has none, e.g. no email).
 */
export async function adminListTarsMcpSystemVariables(
  tarsUserId: string,
): Promise<TTarsMcpSystemVariable[]> {
  const rows = await tarsMcpFetch<TTarsMcpSystemVariable[]>('/api/mcp/system-variables', {
    query: { user_id: tarsUserId },
  });
  return rows ?? [];
}

/**
 * Recent `mcp_logs` audit rows (newest first; optional conversation filter). pwc_tars
 * keeps only the caller's account id, so the accounts are read alongside to name it.
 */
export async function adminGetTarsMcpLogs(params: {
  conversation_id?: string;
  limit?: number;
}): Promise<TarsMcpLogRow[]> {
  const [rows, names] = await Promise.all([
    tarsMcpFetch<TarsMcpLogRow[]>('/api/mcp/logs', {
      query: {
        ...(params.conversation_id ? { conversation_id: params.conversation_id } : {}),
        ...(params.limit ? { limit: params.limit } : {}),
      },
    }),
    readTarsAccountNames('adminGetTarsMcpLogs'),
  ]);
  return (rows ?? []).map((row) => ({ ...row, user: names.get(row.sys_user_id) ?? null }));
}
