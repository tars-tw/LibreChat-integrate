import { tarsFetch } from './client';

/**
 * A pwc_tars SSO configuration row (`SysSSOConfig.to_dict()`). One table holds
 * every provider, so the LDAP / OIDC / SAML field groups are all optional and
 * only the group matching `sso_type_id` is populated.
 */
export interface TarsSsoConfig {
  id: string;
  sso_type_id: string;
  sso_type_name: string;
  status: number;
  ldap_name?: string | null;
  ldap_server_address?: string | null;
  ldap_server_port?: string | null;
  ldap_base_dn?: string | null;
  ldap_search_attribute?: string | null;
  ldap_admin_dn?: string | null;
  ldap_admin_password?: string | null;
  ldap_whitelist_users?: string | null;
  ldap_whitelist_groups?: string | null;
  ldap_enable_whitelist?: boolean;
  /** AD user attribute whose values become pwc_tars user groups; null keeps AD group membership. */
  ldap_group_attribute?: string | null;
  frequency?: number | null;
  frequency_unit?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  last_execute_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

/** pwc_tars `sso_type_id` 1 is LDAP — the only provider LibreChat administers. */
export const TARS_SSO_TYPE_LDAP = '1';

/** Every pwc_tars endpoint under `settings/sso` answers in this envelope. */
interface TarsSsoEnvelope<T> {
  success?: boolean;
  data?: T;
}

const unwrap = <T>(response: TarsSsoEnvelope<T> | null | undefined, fallback: T): T =>
  response?.data ?? fallback;

/**
 * The stored LDAP configurations. pwc_tars supports several, and LibreChat
 * lists them all rather than hiding the extras behind a picker.
 *
 * `user_id` is not a filter — pwc_tars returns every configuration for the SSO
 * type — but the route rejects a blank one with a 500, so a real id is required.
 */
export async function fetchTarsSsoConfigs(
  tarsId: string,
  baseUrl?: string,
): Promise<TarsSsoConfig[]> {
  const response = await tarsFetch<TarsSsoEnvelope<TarsSsoConfig[] | TarsSsoConfig>>(
    '/api/settings/get_sso_settings',
    { query: { user_id: tarsId, sso_type_id: TARS_SSO_TYPE_LDAP }, baseUrl },
  );
  const data = response?.data;
  if (Array.isArray(data)) {
    return data;
  }
  return data ? [data] : [];
}

/** Create/update payload for an LDAP configuration. */
export interface TarsLdapConfigInput {
  ldap_name?: string;
  ldap_server_address?: string;
  ldap_server_port?: string;
  ldap_base_dn?: string;
  ldap_search_attribute?: string;
  ldap_admin_dn?: string;
  ldap_admin_password?: string;
  ldap_whitelist_users?: string;
  ldap_enable_whitelist?: boolean;
  /** Group source attribute; an empty string clears it back to AD group membership. */
  ldap_group_attribute?: string;
  status?: number;
  /**
   * Whitelist tree only: also nest every user under the OU it actually sits
   * in (not just OUs reached via a group), so checking an OU covers everyone
   * under it. The AD import preview tree omits this and keeps pwc_tars's
   * group-membership-only grouping.
   */
  include_ou_users?: boolean;
  /** Label for the synthetic node holding users pwc_tars couldn't place under any OU. */
  no_ou_label?: string;
  /** Import preview only: label for the synthetic node holding users without a group source value. */
  no_group_label?: string;
}

/**
 * Creates an LDAP configuration, or replaces one when `configId` is given.
 * pwc_tars backfills any field the payload omits from the stored row, so a
 * partial edit never blanks the rest of the configuration.
 */
export async function saveTarsSsoConfig(
  tarsId: string,
  input: TarsLdapConfigInput,
  configId?: string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/settings/save_sso_settings', {
    method: 'POST',
    body: {
      user_id: tarsId,
      sso_type_id: TARS_SSO_TYPE_LDAP,
      status: input.status ?? 1,
      ...(configId ? { config_id: configId } : {}),
      ...input,
    },
    baseUrl,
  });
}

/** Partial update of an existing configuration (`POST /update_sso_config`). */
export async function updateTarsSsoConfig(
  tarsId: string,
  configId: string,
  input: TarsLdapConfigInput,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/settings/update_sso_config', {
    method: 'POST',
    body: { config_id: configId, user_id: tarsId, ...input },
    baseUrl,
  });
}

export async function deleteTarsSsoConfig(configId: string, baseUrl?: string): Promise<void> {
  await tarsFetch('/api/settings/delete_sso_config', {
    method: 'DELETE',
    body: { config_id: configId },
    baseUrl,
  });
}

/**
 * Tests an LDAP bind. With a `configId` pwc_tars reads the stored credentials;
 * without one it uses the draft values, which is how the create form can verify
 * a server before anything is saved.
 */
export async function testTarsLdapConnection(
  payload: { config_id?: string } & TarsLdapConfigInput,
  baseUrl?: string,
): Promise<string> {
  const response = await tarsFetch<TarsSsoEnvelope<{ message?: string }>>(
    '/api/settings/test_ldap_connection',
    { method: 'POST', body: payload, baseUrl },
  );
  return unwrap(response, {}).message ?? 'LDAP connection successful';
}

/**
 * A node of the pwc_tars LDAP directory tree. pwc_tars nests the node kind
 * under `data.type` ('user' | 'group' | 'ou') rather than on the node itself.
 */
export interface TarsLdapTreeNode {
  key: string;
  label: string;
  data?: {
    type?: string | null;
    member_count?: number | null;
    /** User nodes only. The actual login account — `label` is `"account - displayName"`. */
    sAMAccountName?: string | null;
  } | null;
  children?: TarsLdapTreeNode[];
}

/** Counts pwc_tars computes alongside the tree, so an import preview can be reviewed before running. */
export interface TarsLdapTreeSummary {
  total_users: number;
  total_groups: number;
  total_ous: number;
  ungrouped_users: number;
  group_member_error_count: number;
  primary_group_augmented_count: number;
  /** The group source attribute the preview grouped by; null when grouped by AD groups. Absent from older pwc_tars. */
  group_attribute?: string | null;
  query_seconds: number;
}

export interface TarsLdapTreeResult {
  nodes: TarsLdapTreeNode[];
  summary?: TarsLdapTreeSummary;
}

export async function fetchTarsLdapTree(
  payload: { config_id?: string } & TarsLdapConfigInput,
  baseUrl?: string,
): Promise<TarsLdapTreeResult> {
  const response = await tarsFetch<
    TarsSsoEnvelope<
      | TarsLdapTreeNode[]
      | { tree_data?: TarsLdapTreeNode[]; tree?: TarsLdapTreeNode[]; summary?: TarsLdapTreeSummary }
    >
  >('/api/settings/get_ldap_tree', { method: 'POST', body: payload, baseUrl, timeoutMs: 60000 });
  const data = response?.data;
  if (Array.isArray(data)) {
    return { nodes: data };
  }
  return { nodes: data?.tree_data ?? data?.tree ?? [], summary: data?.summary };
}

/** A whitelist entry resolved against the directory. */
export interface TarsWhitelistUser {
  username: string;
  ou?: string | null;
  display_name?: string | null;
  email?: string | null;
  /** False when the directory has no such account (typo, deleted). Absent from older pwc_tars. */
  found?: boolean;
}

/** A whitelist entry as pwc_tars's own user table knows it; no directory lookup involved. */
export interface TarsWhitelistAccount {
  username: string;
  display_name?: string | null;
  user_group_name?: string | null;
}

/**
 * Display names (and groups) of whitelist entries from pwc_tars's user table.
 * Only reads the database, so it answers even when the directory is slow or
 * unreachable; entries that never signed in come back with empty fields.
 */
export async function fetchTarsWhitelistAccounts(
  usernames: string[],
  baseUrl?: string,
): Promise<TarsWhitelistAccount[]> {
  const response = await tarsFetch<TarsSsoEnvelope<{ users?: TarsWhitelistAccount[] }>>(
    '/api/settings/get_whitelist_user_detail',
    { method: 'POST', body: { users: usernames }, baseUrl },
  );
  return unwrap(response, {}).users ?? [];
}

/**
 * Resolves the `;`-separated whitelist into directory records. pwc_tars needs
 * the connection parameters in the body, so the caller passes the configuration
 * it is showing rather than an id.
 */
export async function fetchTarsWhitelistUsersDetail(
  payload: { whitelist_users: string } & TarsLdapConfigInput,
  baseUrl?: string,
): Promise<TarsWhitelistUser[]> {
  const response = await tarsFetch<TarsSsoEnvelope<{ users?: TarsWhitelistUser[] }>>(
    '/api/settings/get_whitelist_users_detail',
    { method: 'POST', body: payload, baseUrl, timeoutMs: 60000 },
  );
  return unwrap(response, {}).users ?? [];
}

/** Runs a full directory sync, provisioning pwc_tars accounts from AD. */
export async function importTarsAdData(
  configId: string,
  enableUsers: boolean,
  baseUrl?: string,
): Promise<string> {
  const response = await tarsFetch<TarsSsoEnvelope<{ message?: string }>>(
    '/api/settings/import_ad_data',
    {
      method: 'POST',
      body: { config_id: configId, enable_users: enableUsers },
      baseUrl,
      timeoutMs: 120000,
    },
  );
  return unwrap(response, {}).message ?? '';
}

/** What a configuration has already imported, read before its group source changes. */
export interface TarsAdSyncSummary {
  synced_user_count: number;
  synced_group_count: number;
  /**
   * Users this configuration did not sync (e.g. local accounts added by hand) who sit in its
   * groups. A group source change deletes those groups, and the sync never adds them back.
   */
  external_member_count: number;
}

export async function fetchTarsAdSyncSummary(
  configId: string,
  baseUrl?: string,
): Promise<TarsAdSyncSummary> {
  const response = await tarsFetch<TarsSsoEnvelope<Partial<TarsAdSyncSummary>>>(
    '/api/settings/get_ad_sync_summary',
    { query: { config_id: configId }, baseUrl },
  );
  const summary = unwrap<Partial<TarsAdSyncSummary>>(response, {});
  return {
    synced_user_count: summary.synced_user_count ?? 0,
    synced_group_count: summary.synced_group_count ?? 0,
    external_member_count: summary.external_member_count ?? 0,
  };
}

/** Removes every account and group this configuration synced from AD. */
export async function deleteTarsAdData(configId: string, baseUrl?: string): Promise<string> {
  const response = await tarsFetch<TarsSsoEnvelope<{ message?: string }>>(
    '/api/settings/delete_ad_user',
    { method: 'DELETE', body: { config_id: configId }, baseUrl, timeoutMs: 60000 },
  );
  return unwrap(response, {}).message ?? '';
}

export interface TarsSyncSchedule {
  frequency: number;
  frequency_unit: string;
  start_time: string | null;
  end_time: string | null;
  last_execute_at?: string | null;
}

export async function fetchTarsSyncSchedule(
  configId: string,
  baseUrl?: string,
): Promise<TarsSyncSchedule | null> {
  const response = await tarsFetch<TarsSsoEnvelope<TarsSyncSchedule>>(
    '/api/settings/get_sync_schedule',
    { query: { config_id: configId }, baseUrl },
  );
  return response?.data ?? null;
}

/** pwc_tars parses the window with `%Y-%m-%dT%H:%M`, so times stay unzoned. */
export async function saveTarsSyncSchedule(
  configId: string,
  schedule: { frequency: number; frequency_unit: string; start_time?: string; end_time?: string },
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/settings/save_sync_schedule', {
    method: 'POST',
    body: { config_id: configId, ...schedule },
    baseUrl,
  });
}

export async function deleteTarsSyncSchedule(configId: string, baseUrl?: string): Promise<void> {
  await tarsFetch('/api/settings/delete_sync_schedule', {
    method: 'DELETE',
    body: { config_id: configId },
    baseUrl,
  });
}
