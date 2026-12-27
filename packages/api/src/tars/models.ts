import { logger } from '@librechat/data-schemas';
import { tarsFetch, isTarsConfigured, TarsRequestError } from './client';

/**
 * Sentinel `baseURL` for a custom endpoint whose models and per-model host
 * routing are auto-discovered from the pwc_tars local model registry. Unlike a
 * real URL or a `${tars:KEY}` sys_config reference, there is no single base URL:
 * each local model lives on its own vLLM host (see {@link resolveTarsLocalModelBaseURL}).
 */
export const TARS_LOCAL_ENDPOINT_MARKER = 'tars://local';

/** True when a custom endpoint's `baseURL` is the pwc_tars local-model marker. */
export function isTarsLocalEndpoint(baseURL?: string | null): boolean {
  return baseURL?.trim() === TARS_LOCAL_ENDPOINT_MARKER;
}

/** One entry of pwc_tars `GET /api/model/health_status`. */
interface TarsEndpointStatus {
  endpoint: string;
  /** Model ids currently loaded on this vLLM host. `null` before the first
   *  probe completes (pwc_tars startup grace window); treated as "none". */
  loaded_models: string[] | null;
}

interface TarsHealthStatusResponse {
  endpoints: TarsEndpointStatus[];
}

const CACHE_TTL_MS = 30_000;
/** The chat/model-list path must not hang on a down pwc_tars. */
const FETCH_TIMEOUT_MS = 3_000;

/** model id → OpenAI-compatible base URL (already suffixed with `/v1`). */
let cachedMap: Map<string, string> | null = null;
let cachedAt = 0;
let inflight: Promise<Map<string, string> | null> | null = null;

/** Drops the cached model→endpoint map so the next lookup re-reads pwc_tars. */
export function invalidateTarsLocalModelsCache(): void {
  cachedMap = null;
  cachedAt = 0;
  inflight = null;
}

function buildModelMap(rows: TarsEndpointStatus[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of rows) {
    const endpoint = row.endpoint?.trim();
    if (!endpoint || !Array.isArray(row.loaded_models)) {
      continue;
    }
    const baseURL = `${endpoint.replace(/\/+$/, '')}/v1`;
    for (const model of row.loaded_models) {
      if (model) {
        map.set(model, baseURL);
      }
    }
  }
  return map;
}

async function refreshMap(): Promise<Map<string, string> | null> {
  try {
    const data = await tarsFetch<TarsHealthStatusResponse>('/api/model/health_status', {
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    cachedMap = buildModelMap(data?.endpoints ?? []);
  } catch (error) {
    logger.warn(
      `[TarsLocalModels] Failed to refresh local model status; ${
        cachedMap ? 'serving stale map' : 'treating as none available'
      }`,
      error,
    );
    cachedMap = cachedMap ?? new Map<string, string>();
  } finally {
    cachedAt = Date.now();
    inflight = null;
  }
  return cachedMap;
}

/**
 * The pwc_tars-discovered map of currently-loaded local model id → its vLLM
 * `/v1` base URL, from a per-process TTL cache. Concurrent callers share one
 * in-flight fetch; on failure the previous map is served (or an empty map on
 * cold start) so a down pwc_tars is retried at most once per TTL. Returns an
 * empty map when the TARS integration is unconfigured.
 */
async function getModelMap(): Promise<Map<string, string>> {
  if (!isTarsConfigured()) {
    return new Map<string, string>();
  }
  if (!cachedMap || Date.now() - cachedAt >= CACHE_TTL_MS) {
    inflight = inflight ?? refreshMap();
    await inflight;
  }
  return cachedMap ?? new Map<string, string>();
}

/**
 * The ids of all local models currently loaded across every pwc_tars vLLM host,
 * sorted for a stable selector order. Empty when none are up (or pwc_tars is
 * unreachable), which the model selector treats as "hide the endpoint".
 */
export async function getTarsLocalModelNames(): Promise<string[]> {
  const map = await getModelMap();
  return [...map.keys()].sort();
}

/**
 * The OpenAI-compatible base URL (suffixed with `/v1`) of the vLLM host serving
 * `model`, or undefined when the model is not currently loaded on any host.
 */
export async function resolveTarsLocalModelBaseURL(model: string): Promise<string | undefined> {
  if (!model) {
    return undefined;
  }
  const map = await getModelMap();
  return map.get(model);
}

/** One entry of pwc_tars `GET /api/model/get_model_list`. */
interface TarsModelListEntry {
  model_name?: string | null;
  /** The admin's screen-only label; absent on a pwc_tars without the column. */
  display_name?: string | null;
  /** The model new chats start on, at most one; absent on a pwc_tars without the column. */
  is_default?: boolean | null;
}

/** Model name → display name, holding only the models an admin gave one. */
export type TarsModelLabels = Record<string, string>;

/** The model names a list reply holds, with the display names given to them. */
export interface TarsModelList {
  names: string[];
  labels: TarsModelLabels;
  /** Absent while no default is set, or while pwc_tars leaves it out as unavailable. */
  defaultModel?: string;
}

/** One row of pwc_tars `GET /api/model/get_model_profiles`. */
interface TarsModelProfileEntry {
  name?: string | null;
  endpoint?: string | null;
}

const PROFILE_CACHE_TTL_MS = 60_000;
const MODEL_LIST_PATH = '/api/model/get_model_list';
const USER_MODEL_LIST_PATH = '/api/model/get_user_model_list';

let cachedProfileNames: string[] | null = null;
let cachedProfileLabels: TarsModelLabels = {};
let cachedProfileDefault: string | undefined;
let profileCachedAt = 0;
let profileInflight: Promise<string[] | null> | null = null;

/** Every named row, so a row without an endpoint stays distinct from no row at all. */
let cachedProfileEndpoints: Map<string, string | null | undefined> | null = null;
let endpointsCachedAt = 0;
/** When the read behind `cachedProfileEndpoints` started, to tell it from a newer name list. */
let endpointsReadAt = 0;
let endpointsInflight: Promise<void> | null = null;
/** Bumped on every drop, so a read already in flight cannot store a pre-drop answer. */
let endpointsGeneration = 0;

/** pwc_tars user id → the model_profile names that user may pick, and when they were read. */
const userProfileCache = new Map<string, TarsModelList & { at: number }>();
const userProfileInflight = new Map<string, Promise<TarsModelList>>();
/** Bumped on every drop, so a fetch already in flight cannot store a pre-drop answer. */
let userProfileGeneration = 0;

/**
 * Drops every user's cached permitted-model list. A `sys_model_permission` save
 * moves what any user may pick, so the whole map goes rather than one entry.
 */
export function invalidateTarsUserModelsCache(): void {
  userProfileCache.clear();
  userProfileInflight.clear();
  userProfileGeneration += 1;
}

/**
 * Drops the cached model_profile name list so the next lookup re-reads pwc_tars,
 * along with every user's permitted list, which is drawn from the same profiles.
 */
export function invalidateTarsModelProfilesCache(): void {
  cachedProfileNames = null;
  cachedProfileLabels = {};
  cachedProfileDefault = undefined;
  profileCachedAt = 0;
  profileInflight = null;
  cachedProfileEndpoints = null;
  endpointsCachedAt = 0;
  endpointsReadAt = 0;
  endpointsInflight = null;
  endpointsGeneration += 1;
  invalidateTarsUserModelsCache();
}

/** A trimmed string field of a pwc_tars reply; anything else reads as absent. */
const trimmedText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Trimmed, deduplicated model names of a pwc_tars model-list reply, the display name of
 * each model that has one of its own (a label equal to the name says nothing), and the
 * default model.
 * A malformed row is skipped; a reply that is not a list throws, so each caller keeps
 * its own failure handling instead of reading it as "no models".
 */
function toModelList(path: string, rows: TarsModelListEntry[] | null | undefined): TarsModelList {
  if (rows != null && !Array.isArray(rows)) {
    throw new TarsRequestError(502, path, 'model list reply is not a list');
  }
  const names = new Set<string>();
  const labels: TarsModelLabels = {};
  let defaultModel: string | undefined;
  for (const row of rows ?? []) {
    const name = trimmedText(row?.model_name);
    if (!name) {
      continue;
    }
    names.add(name);
    const label = trimmedText(row.display_name);
    if (label && label !== name) {
      labels[name] = label;
    }
    if (row.is_default === true) {
      defaultModel = name;
    }
  }
  return { names: [...names], labels, defaultModel };
}

async function refreshProfileNames(): Promise<string[] | null> {
  try {
    const rows = await tarsFetch<TarsModelListEntry[]>(MODEL_LIST_PATH, {
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    const list = toModelList(MODEL_LIST_PATH, rows);
    cachedProfileNames = list.names;
    cachedProfileLabels = list.labels;
    cachedProfileDefault = list.defaultModel;
  } catch (error) {
    logger.warn(
      `[TarsModelProfiles] Failed to refresh model_profile list; ${
        cachedProfileNames ? 'serving stale list' : 'treating as unrestricted'
      }`,
      error,
    );
  } finally {
    /** With no list to serve, the next read asks again rather than wait out the TTL. */
    profileCachedAt = cachedProfileNames ? Date.now() : 0;
    profileInflight = null;
  }
  return cachedProfileNames;
}

/**
 * Names of the active pwc_tars `model_profile` rows (the customer-approved
 * model whitelist), from a per-process TTL cache with a shared in-flight fetch.
 * Returns null — meaning "no restriction" — when the TARS integration is
 * unconfigured or pwc_tars is unreachable with no cached list (fail-open: the
 * selector must not lock every model because pwc_tars is down).
 */
export async function getTarsModelProfileNames(): Promise<string[] | null> {
  if (!isTarsConfigured()) {
    return null;
  }
  if (Date.now() - profileCachedAt >= PROFILE_CACHE_TTL_MS) {
    profileInflight = profileInflight ?? refreshProfileNames();
    await profileInflight;
  }
  return cachedProfileNames;
}

/**
 * Whether pwc_tars's own model list names `model`. The list is LiteLLM's models plus the LoRA
 * adapters pwc_tars deployed, so a listed model the gateway does not serve is an adapter. False
 * while the list cannot be read.
 */
export async function isTarsListedModel(model: string): Promise<boolean> {
  return (await getTarsModelProfileNames())?.includes(model) === true;
}

async function refreshProfileEndpoints(): Promise<void> {
  const startedAt = Date.now();
  const generation = endpointsGeneration;
  try {
    const data = await tarsFetch<{ model_profiles?: TarsModelProfileEntry[] }>(
      '/api/model/get_model_profiles',
      { timeoutMs: FETCH_TIMEOUT_MS },
    );
    if (generation !== endpointsGeneration) {
      return;
    }
    const endpoints = new Map<string, string | null | undefined>();
    for (const { name, endpoint } of data?.model_profiles ?? []) {
      const profileName = name?.trim();
      if (profileName) {
        endpoints.set(profileName, endpoint);
      }
    }
    cachedProfileEndpoints = endpoints;
    endpointsReadAt = startedAt;
  } catch (error) {
    logger.warn('[TarsModelProfiles] Failed to refresh model_profile endpoints', error);
  } finally {
    if (generation === endpointsGeneration) {
      /** With no list to serve the caller refuses, so the next read asks again rather than wait out the TTL. */
      endpointsCachedAt = cachedProfileEndpoints ? Date.now() : 0;
      endpointsInflight = null;
    }
  }
}

async function readProfileEndpoints(): Promise<void> {
  const generation = endpointsGeneration;
  endpointsInflight = endpointsInflight ?? refreshProfileEndpoints();
  await endpointsInflight;
  if (generation !== endpointsGeneration) {
    await readProfileEndpoints();
  }
}

/**
 * One model_profile's `endpoint`, where pwc_tars keeps what a model's name cannot say (a Vertex
 * model's location), from a per-process TTL cache with a shared in-flight fetch. Undefined when
 * the row has none, TARS is unconfigured, or the name list does not hold the profile either; null
 * when pwc_tars is unreachable with nothing cached. The two lists age apart and pwc_tars filters
 * both by health, so a listed profile with no row is unknown rather than absent, since a Vertex
 * caller takes undefined to mean `global`: it re-reads an older list, then answers null.
 */
export async function getTarsModelProfileEndpoint(
  name: string,
): Promise<string | null | undefined> {
  if (!isTarsConfigured()) {
    return undefined;
  }
  if (Date.now() - endpointsCachedAt >= PROFILE_CACHE_TTL_MS) {
    await readProfileEndpoints();
  }
  if (!cachedProfileEndpoints) {
    return null;
  }
  if (cachedProfileEndpoints.has(name) || !cachedProfileNames?.includes(name)) {
    return cachedProfileEndpoints.get(name) || undefined;
  }
  if (endpointsReadAt < profileCachedAt) {
    await readProfileEndpoints();
  }
  return cachedProfileEndpoints?.has(name) ? cachedProfileEndpoints.get(name) || undefined : null;
}

async function fetchUserModelList(tarsId: string): Promise<TarsModelList> {
  const generation = userProfileGeneration;
  const held = userProfileCache.get(tarsId);
  let list: TarsModelList;
  try {
    const rows = await tarsFetch<TarsModelListEntry[]>(USER_MODEL_LIST_PATH, {
      query: { user_id: tarsId },
    });
    list = toModelList(USER_MODEL_LIST_PATH, rows);
  } catch (error) {
    if (!held || generation !== userProfileGeneration) {
      throw error;
    }
    logger.warn(
      `[TarsModelProfiles] Failed to refresh the models of user ${tarsId}; serving the last list`,
      error,
    );
    list = { names: held.names, labels: held.labels, defaultModel: held.defaultModel };
  }
  if (generation === userProfileGeneration) {
    userProfileCache.set(tarsId, { ...list, at: Date.now() });
  }
  return list;
}

/**
 * The model_profile names one pwc_tars user may pick in the chat and agent model
 * selectors: pwc_tars applies `sys_model_permission` (models nobody is assigned to,
 * plus those assigned to the user or one of their active groups; admins get every
 * model). Read per user through a TTL cache with one shared in-flight fetch per user.
 * An account with no pwc_tars link keeps the global list, and null still means "no
 * restriction" when TARS is unconfigured. A slow or failed fetch serves the user's last list,
 * which a permission change made here drops, and a failed one throws when there is none.
 * `labels` carries the display names of those models, for the selectors to show, and
 * `defaultModel` the one an admin made the start of new chats.
 */
export async function getTarsUserModelList(
  tarsId: string | null | undefined,
): Promise<{ models: string[] | null; labels: TarsModelLabels; defaultModel?: string }> {
  if (!isTarsConfigured()) {
    return { models: null, labels: {} };
  }
  if (!tarsId) {
    const models = await getTarsModelProfileNames();
    return { models, labels: cachedProfileLabels, defaultModel: cachedProfileDefault };
  }
  const { names, labels, defaultModel } = await readUserModelList(tarsId);
  return { models: names, labels, defaultModel };
}

/**
 * The user's list, from the cache within its TTL. Past it, a pwc_tars slower than
 * `FETCH_TIMEOUT_MS` is answered with the last list while the read goes on, so its answer is
 * there for the next request; with no last list the read is waited for.
 */
async function readUserModelList(tarsId: string): Promise<TarsModelList> {
  const cached = userProfileCache.get(tarsId);
  if (cached && Date.now() - cached.at < PROFILE_CACHE_TTL_MS) {
    return cached;
  }
  const request = requestUserModelList(tarsId);
  if (!cached) {
    return request;
  }
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), FETCH_TIMEOUT_MS);
  });
  const list = await Promise.race([request.catch(() => null), slow]);
  clearTimeout(timer);
  /** An admin edit may have dropped the last list meanwhile; then only the read can answer. */
  return list ?? userProfileCache.get(tarsId) ?? request;
}

function requestUserModelList(tarsId: string): Promise<TarsModelList> {
  const inflight = userProfileInflight.get(tarsId);
  if (inflight) {
    return inflight;
  }
  const request = fetchUserModelList(tarsId).finally(() => {
    if (userProfileInflight.get(tarsId) === request) {
      userProfileInflight.delete(tarsId);
    }
  });
  userProfileInflight.set(tarsId, request);
  return request;
}

/**
 * Reorders every endpoint's model list so pwc_tars model_profile (whitelisted)
 * models come first, each side keeping its relative order. The first entry of a
 * list is LibreChat's default model for new conversations, so without this the
 * default can land on a locked model. No-op when unrestricted.
 */
export async function reorderTarsWhitelistedModels<T extends Record<string, string[]>>(
  modelsConfig: T,
): Promise<T> {
  const names = await getTarsModelProfileNames();
  if (!names?.length) {
    return modelsConfig;
  }
  const allowed = new Set(names.map((name) => name.toLowerCase()));
  const result = { ...modelsConfig };
  for (const [endpoint, models] of Object.entries(modelsConfig)) {
    if (!Array.isArray(models) || models.length === 0) {
      continue;
    }
    const top: string[] = [];
    const rest: string[] = [];
    for (const model of models) {
      (typeof model === 'string' && allowed.has(model.toLowerCase()) ? top : rest).push(model);
    }
    if (top.length > 0 && rest.length > 0) {
      result[endpoint as keyof T] = [...top, ...rest] as T[keyof T];
    }
  }
  return result;
}
