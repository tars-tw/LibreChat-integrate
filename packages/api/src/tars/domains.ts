import { logger } from '@librechat/data-schemas';
import { TARS_GENERAL_DOMAIN_ID, mergeTarsPluginFunctions } from 'librechat-data-provider';
import type { TTarsPluginFunctionState } from 'librechat-data-provider';
import type { TarsKnowledgeBase } from './knowledge';
import { fetchTarsPluginTools } from './plugins/client';
import { recordTarsCsvExport } from './syslogs';
import { tarsFetch } from './client';

/**
 * A pwc_tars specialized brain ("專用腦"). Mirrors `SysDomain.to_dict()`.
 * `role_ids` / `knowledge_base_ids` are comma-separated id strings and
 * `domain_functions` is a JSON string of capability toggles, both stored
 * verbatim as pwc_tars returns them.
 */
export interface TarsDomain {
  id: number;
  name: string;
  description: string | null;
  role_ids: string | null;
  knowledge_base_ids: string | null;
  domain_functions: string | null;
  prompt_instruction: string | null;
  iframe_url: string | null;
  status: boolean;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  url?: string;
}

interface DomainsByUserResponse {
  sys_domains?: TarsDomain[];
}

const isGeneralDomain = (domain: TarsDomain): boolean =>
  Number(domain.id) === TARS_GENERAL_DOMAIN_ID;

/**
 * 通用腦 read by id (`GET /domain_settings/get_domains`). Null when pwc_tars has none
 * or cannot answer, so a user no role binds it to simply goes without, as before.
 */
async function fetchTarsGeneralDomain(baseUrl?: string): Promise<TarsDomain | null> {
  try {
    const data = await tarsFetch<DomainsByUserResponse>('/api/domain_settings/get_domains', {
      query: { id: TARS_GENERAL_DOMAIN_ID },
      baseUrl,
    });
    return data?.sys_domains?.find(isGeneralDomain) ?? null;
  } catch (error) {
    logger.warn('[tars/domains] Failed to read 通用腦; listing the role grants alone', error);
    return null;
  }
}

/**
 * The specialized brains a pwc_tars user may access: the union of the user's
 * role → domain grants (`GET /domain_settings/get_domain_by_user`), plus 通用腦 for
 * everyone. 通用腦 is every linked account's default brain whether or not a role binds
 * it, so the chat header (通用腦 + My Agents) and everything resolved through this list
 * (`injectTarsDomain`, plugin tools, prompts) treat it as granted.
 */
export async function fetchTarsDomainsForUser(
  tarsId: string,
  baseUrl?: string,
): Promise<TarsDomain[]> {
  if (!tarsId) {
    return [];
  }
  const data = await tarsFetch<DomainsByUserResponse>('/api/domain_settings/get_domain_by_user', {
    query: { user_id: tarsId },
    baseUrl,
  });
  const domains = data?.sys_domains ?? [];
  if (domains.some(isGeneralDomain)) {
    return domains;
  }
  const general = await fetchTarsGeneralDomain(baseUrl);
  return general ? [...domains, general] : domains;
}

/**
 * A single specialized brain the user is authorized for. Resolved from the
 * user's accessible domains so the lookup itself enforces authorization — a
 * user can never resolve a domain outside their role grants.
 */
export async function fetchTarsDomainById(
  tarsId: string,
  domainId: number | string,
  baseUrl?: string,
): Promise<TarsDomain | null> {
  const target = String(domainId);
  const domains = await fetchTarsDomainsForUser(tarsId, baseUrl);
  return domains.find((domain) => String(domain.id) === target) ?? null;
}

/** A user or group as pwc_tars identifies it. */
export interface TarsSharePrincipal {
  principal_type: 'user' | 'group';
  principal_id: string;
}

/** A pwc_tars role, used to populate the domain editor's role multi-select. */
export interface TarsRole {
  id: number;
  name: string;
  domain_ids?: string | null;
}

export interface TarsDomainPrepareData {
  sys_domains: TarsDomain[];
  knowledge_bases: TarsKnowledgeBase[];
  roles: TarsRole[];
}

/** Create/update payload for a specialized brain. */
export interface TarsDomainInput {
  name: string;
  description?: string;
  role_ids?: string;
  knowledge_base_ids?: string;
  domain_functions?: string;
  /**
   * Plugin-tool switches by plugin name, merged into the stored
   * `domain_functions` block here so the built-in feature keys pwc_tars manages
   * survive; ignored when `domain_functions` is sent explicitly.
   */
  plugin_functions?: Record<string, TTarsPluginFunctionState>;
  prompt_instruction?: string;
  iframe_url?: string;
  status?: number | boolean;
}

/** One brain by id, unscoped (`GET /api/domain_settings/get_domains?id=`) — admin use only. */
export async function fetchTarsDomain(
  domainId: number | string,
  baseUrl?: string,
): Promise<TarsDomain | null> {
  const data = await tarsFetch<DomainsByUserResponse>('/api/domain_settings/get_domains', {
    query: { id: String(domainId) },
    baseUrl,
  });
  return data?.sys_domains?.[0] ?? null;
}

/**
 * The `domain_functions` block to store: the existing block with every plugin
 * entry rewritten from the current scan (`GET /plugin_tools`), so only
 * conformant plugins are written and removed ones drop out.
 */
async function mergedPluginFunctions(
  existing: string | null | undefined,
  states: Record<string, TTarsPluginFunctionState>,
  baseUrl?: string,
): Promise<string> {
  const listing = await fetchTarsPluginTools(baseUrl);
  return mergeTarsPluginFunctions(existing, listing.plugin_tools, states);
}

/**
 * Everything the domain admin editor needs in one call
 * (`GET /api/domain_settings/prepare_data`): all domains, knowledge bases and roles.
 */
export async function fetchTarsDomainPrepareData(baseUrl?: string): Promise<TarsDomainPrepareData> {
  const data = await tarsFetch<Partial<TarsDomainPrepareData>>(
    '/api/domain_settings/prepare_data',
    { baseUrl },
  );
  return {
    sys_domains: data?.sys_domains ?? [],
    knowledge_bases: data?.knowledge_bases ?? [],
    roles: data?.roles ?? [],
  };
}

/**
 * Creates a brain. `domain_functions` is left to pwc_tars' defaults on create;
 * when plugin switches are given they are merged into the created block with a
 * follow-up update, so the defaults are never guessed on this side.
 */
export async function createTarsDomain(
  tarsId: string,
  input: TarsDomainInput,
  baseUrl?: string,
): Promise<TarsDomain> {
  const { plugin_functions: pluginFunctions, ...body } = input;
  const data = await tarsFetch<{ domain: TarsDomain }>('/api/domain_settings/create_domain', {
    method: 'POST',
    body: { ...body, created_by: tarsId },
    baseUrl,
  });
  const created = data.domain;
  if (!pluginFunctions || body.domain_functions !== undefined) {
    return created;
  }
  return putTarsDomain(
    tarsId,
    created.id,
    {
      ...body,
      domain_functions: await mergedPluginFunctions(
        created.domain_functions,
        pluginFunctions,
        baseUrl,
      ),
    },
    created,
    baseUrl,
  );
}

/**
 * The fields pwc_tars `update_domain` replaces outright: one left out is stored as ''
 * and, for `role_ids`, the brain is also taken out of every role's `domain_ids`. It
 * keeps every other field a request leaves out.
 */
const TARS_DOMAIN_REPLACED_FIELDS = ['role_ids', 'prompt_instruction', 'iframe_url'] as const;

type TarsDomainUpdateBody = Omit<TarsDomainInput, 'plugin_functions'>;

/** The update body with every replaced field the caller left out carried over from `stored`. */
const keepStoredDomainFields = (
  body: TarsDomainUpdateBody,
  stored: TarsDomain,
): TarsDomainUpdateBody =>
  TARS_DOMAIN_REPLACED_FIELDS.reduce<TarsDomainUpdateBody>(
    (kept, field) => (kept[field] === undefined ? { ...kept, [field]: stored[field] ?? '' } : kept),
    body,
  );

async function putTarsDomain(
  tarsId: string,
  domainId: number | string,
  input: TarsDomainInput,
  stored: TarsDomain | null,
  baseUrl?: string,
): Promise<TarsDomain> {
  const { plugin_functions: pluginFunctions, ...body } = input;
  if (pluginFunctions && body.domain_functions === undefined) {
    body.domain_functions = await mergedPluginFunctions(
      stored?.domain_functions,
      pluginFunctions,
      baseUrl,
    );
  }
  const sent = stored ? keepStoredDomainFields(body, stored) : body;
  const data = await tarsFetch<{ domain: TarsDomain }>(
    `/api/domain_settings/update_domain/${encodeURIComponent(String(domainId))}`,
    { method: 'PUT', body: { ...sent, updated_by: tarsId }, baseUrl },
  );
  return data.domain;
}

/**
 * Updates a brain with only the fields given: the stored brain is read first so a
 * field pwc_tars would otherwise clear (its role bindings above all) keeps its value.
 * pwc_tars answers 404 itself for a brain the read did not find.
 */
export async function updateTarsDomain(
  tarsId: string,
  domainId: number | string,
  input: TarsDomainInput,
  baseUrl?: string,
): Promise<TarsDomain> {
  const stored = await fetchTarsDomain(domainId, baseUrl);
  return putTarsDomain(tarsId, domainId, input, stored, baseUrl);
}

/**
 * Deletes a specialized brain. In the same transaction pwc_tars strips the id out
 * of every role's `domain_ids` and removes the brain's prompts, token limit
 * settings and MCP grants, keeping token usage for later queries. It records the
 * operator in its audit log, so `operator_id` must be passed even though the
 * deletion itself would succeed without it.
 */
export async function deleteTarsDomain(
  tarsId: string,
  domainId: number | string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch(`/api/domain_settings/delete_domain/${encodeURIComponent(String(domainId))}`, {
    method: 'DELETE',
    query: { operator_id: tarsId },
    baseUrl,
  });
}

/** Records a brain-list export on the pwc_tars audit trail. */
export async function recordTarsDomainExport(
  tarsId: string,
  count: number,
  pageUrl?: string,
  baseUrl?: string,
): Promise<void> {
  await recordTarsCsvExport(
    tarsId,
    { module: 'domain-settings', targetName: '專用腦清單', rowNoun: '專用腦' },
    count,
    pageUrl,
    baseUrl,
  );
}
