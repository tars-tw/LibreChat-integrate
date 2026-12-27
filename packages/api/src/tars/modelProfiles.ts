import {
  isTarsModelType,
  TARS_MODEL_TYPES,
  isTarsModelEndpoint,
  TARS_MODEL_DISPLAY_NAME_MAX,
} from 'librechat-data-provider';
import type {
  TTarsPrincipalInfo,
  TTarsModelPermission,
  TTarsModelPermissionSaveResult,
  TTarsModelPermissionSavePayload,
} from 'librechat-data-provider';
import {
  invalidateTarsUserModelsCache,
  invalidateTarsLocalModelsCache,
  invalidateTarsModelProfilesCache,
} from './models';
import { invalidateTarsSysConfigCache } from './sysconfig';
import { tarsFetch, TarsRequestError } from './client';

/** A pwc_tars `model_profile` row as the model admin page sees it. Mirrors `ModelProfile.to_json()`. */
export interface TarsModelProfile {
  id: string;
  name: string;
  /** Shown in place of `name` on screen only; absent on a pwc_tars without the column. */
  display_name?: string | null;
  version: string | null;
  type: string | null;
  /** Plain text, or a JSON object keyed by locale (`{"zh-TW": …, "en-US": …}`). */
  description: string | null;
  /** 1 = enabled, 0 = disabled. */
  status: number;
  /** The model a new chat or agent starts on, at most one; absent on a pwc_tars without the column. */
  is_default?: boolean;
  /** JSON object text; null or '' means "no settings". */
  config: string | null;
  endpoint: string | null;
  api_version: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

/**
 * What pwc_tars retargeted when a profile was disabled, deleted or renamed:
 * the model the references now point at and how many rows of each kind moved.
 */
export interface TarsModelProfileSync {
  target: { id: string; name: string } | null;
  knowledge_base: number;
  sys_model: number;
  sys_rag_model: number;
  sys_domain: number;
}

/** Create/update payload. On update an omitted field is left as is and '' clears it. */
export interface TarsModelProfileInput {
  name?: string;
  /** Screen-only label; '' clears it, so the model reads by its name again. */
  displayName?: string;
  version?: string;
  type?: string;
  description?: string;
  config?: string;
  endpoint?: string;
  apiVersion?: string;
  /** Update only: pwc_tars creates every profile enabled. */
  enabled?: boolean;
  /** Marking a model clears the mark on the previous one; false leaves no default at all. */
  isDefault?: boolean;
  /**
   * Create only, cloud types: the `sys_config` key whose API key the model uses.
   * pwc_tars refuses a cloud model without one; the modal picks it automatically
   * when the type maps to a single key (GOOGLE_VERTEX) and asks otherwise (CLOUD).
   */
  sysConfigKey?: string;
  /** Create only: stored under `sysConfigKey` before pwc_tars checks the key. */
  apiKeyValue?: string;
}

/** pwc_tars `GET /api/model/cloud_type_rules` (mirrors `get_cloud_type_rules()`). */
export interface TarsCloudTypeRules {
  cloud_types: string[];
  local_types: string[];
  local_type_prefixes: string[];
  type_to_key: Record<string, string>;
  all_keys: string[];
  key_labels: Record<string, string>;
  /** Whether each key holds a usable value; the value itself is never sent. */
  key_status: Record<string, boolean>;
}

export interface TarsModelProfileWriteResult {
  profile: TarsModelProfile;
  sync: TarsModelProfileSync | null;
}

/**
 * A profile write changes the model whitelist the chat model selector locks on
 * and which endpoints pwc_tars health-checks, so both caches are dropped rather
 * than left to serve the old list until their TTL runs out.
 */
const invalidateModelCaches = () => {
  invalidateTarsModelProfilesCache();
  invalidateTarsLocalModelsCache();
};

const blankToNull = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** pwc_tars `update_model_profile` body fields; a missing/null field is kept as is. */
interface TarsModelProfileUpdateBody {
  name?: string;
  display_name?: string;
  version?: string;
  type?: string;
  description?: string;
  config?: string;
  endpoint?: string;
  api_version?: string;
  status?: number;
  is_default?: boolean;
}

const toUpdateBody = (input: TarsModelProfileInput): TarsModelProfileUpdateBody => ({
  name: input.name?.trim(),
  display_name: input.displayName?.trim(),
  version: input.version?.trim(),
  type: input.type?.trim(),
  description: input.description,
  config: input.config,
  endpoint: input.endpoint?.trim(),
  api_version: input.apiVersion?.trim(),
  status: input.enabled === undefined ? undefined : Number(input.enabled),
  is_default: input.isDefault,
});

const CREATE_PATH = '/api/model/create_model_profile';
const UPDATE_PATH = '/api/model/update_model_profile';

/**
 * pwc_tars stores any type and endpoint it is given, and a model with a bad
 * endpoint only fails once someone chats with it. The type and endpoint are
 * checked here against the same rules as the admin form, and a bad one is
 * answered the way pwc_tars answers its own 400s, so the route relays both alike.
 * On update only the fields being changed are checked, which lets a row that
 * still carries a legacy type be edited without touching it.
 */
const assertValidInput = (path: string, input: TarsModelProfileInput, creating: boolean) => {
  if ((creating || input.type !== undefined) && !isTarsModelType(input.type?.trim())) {
    throw new TarsRequestError(400, path, `type must be one of ${TARS_MODEL_TYPES.join(', ')}`);
  }
  if ((creating || input.endpoint !== undefined) && !isTarsModelEndpoint(input.endpoint)) {
    throw new TarsRequestError(400, path, 'endpoint must be an http:// or https:// URL');
  }
  if (input.displayName != null && typeof input.displayName !== 'string') {
    throw new TarsRequestError(400, path, 'display name must be a string');
  }
  if ((input.displayName?.trim().length ?? 0) > TARS_MODEL_DISPLAY_NAME_MAX) {
    throw new TarsRequestError(
      400,
      path,
      `display name must be at most ${TARS_MODEL_DISPLAY_NAME_MAX} characters`,
    );
  }
};

/** Every profile that is not deleted, disabled ones included (`GET /api/model/admin/get_model_profiles`). */
export async function fetchTarsModelProfiles(
  tarsId: string,
  baseUrl?: string,
): Promise<TarsModelProfile[]> {
  const data = await tarsFetch<{ model_profiles?: TarsModelProfile[] }>(
    '/api/model/admin/get_model_profiles',
    { query: { user_id: tarsId }, baseUrl },
  );
  return data?.model_profiles ?? [];
}

/**
 * The cloud type → `sys_config` key rules the Add Model dialog needs, with each
 * key's configured/not-configured state. Admin-only on pwc_tars.
 */
export async function fetchTarsCloudTypeRules(
  tarsId: string,
  baseUrl?: string,
): Promise<TarsCloudTypeRules | undefined> {
  return tarsFetch<TarsCloudTypeRules>('/api/model/cloud_type_rules', {
    query: { user_id: tarsId },
    baseUrl,
  });
}

export async function createTarsModelProfile(
  tarsId: string,
  input: TarsModelProfileInput,
  baseUrl?: string,
): Promise<TarsModelProfile> {
  assertValidInput(CREATE_PATH, input, true);
  const sysConfigKey = input.sysConfigKey?.trim();
  const apiKeyValue = sysConfigKey ? blankToNull(input.apiKeyValue) : null;
  const profile = await tarsFetch<TarsModelProfile>(CREATE_PATH, {
    method: 'POST',
    body: {
      name: input.name?.trim() ?? '',
      type: input.type?.trim() ?? '',
      endpoint: input.endpoint?.trim() ?? '',
      display_name: blankToNull(input.displayName),
      version: blankToNull(input.version),
      description: blankToNull(input.description),
      config: blankToNull(input.config),
      api_version: blankToNull(input.apiVersion),
      is_default: input.isDefault,
      created_by: tarsId,
      user_id: tarsId,
      /** Sent only when a key was chosen; pwc_tars requires it for every cloud type. */
      ...(sysConfigKey ? { sys_config_key: sysConfigKey, api_key_value: apiKeyValue } : {}),
    },
    baseUrl,
  });
  invalidateModelCaches();
  /** pwc_tars stored the value as that key, which LibreChat's own provider endpoints read too. */
  if (apiKeyValue) {
    invalidateTarsSysConfigCache();
  }
  return profile;
}

/**
 * Disabling or renaming makes pwc_tars retarget the knowledge bases, model
 * settings and brains that reference the profile; it answers 409 when no
 * system default model is left to take them over.
 */
export async function updateTarsModelProfile(
  tarsId: string,
  id: string,
  input: TarsModelProfileInput,
  baseUrl?: string,
): Promise<TarsModelProfileWriteResult> {
  assertValidInput(UPDATE_PATH, input, false);
  const data = await tarsFetch<TarsModelProfile & { sync?: TarsModelProfileSync }>(UPDATE_PATH, {
    method: 'PUT',
    body: { ...toUpdateBody(input), id, updated_by: tarsId, user_id: tarsId },
    baseUrl,
  });
  invalidateModelCaches();
  const { sync, ...profile } = data;
  return { profile, sync: sync ?? null };
}

/**
 * Soft delete: pwc_tars keeps the row so historical `model_id` references still
 * resolve, and retargets live references exactly as a disable does (409 when
 * nothing can take them over).
 */
export async function deleteTarsModelProfile(
  tarsId: string,
  id: string,
  baseUrl?: string,
): Promise<{ sync: TarsModelProfileSync | null }> {
  const data = await tarsFetch<{ sync?: TarsModelProfileSync }>('/api/model/delete_model_profile', {
    method: 'DELETE',
    body: { id, user_id: tarsId },
    baseUrl,
  });
  invalidateModelCaches();
  return { sync: data?.sync ?? null };
}

/** pwc_tars `/api/model/permission*` answers `{success, message, data}`; a failure is a 4xx/5xx. */
interface TarsModelPermissionEnvelope<T> {
  success: boolean;
  message?: string;
  data?: T;
}

/**
 * Every model's direct assignees in `sys_model_permission`, disabled users/groups
 * included. A model missing from the list has none, which means everyone may use it.
 * The permission endpoints are `@admin_required` on pwc_tars, so they go out as the
 * acting admin (`asUser`).
 */
export async function fetchTarsModelPermissions(
  tarsId: string,
  baseUrl?: string,
): Promise<TTarsModelPermission[]> {
  const envelope = await tarsFetch<TarsModelPermissionEnvelope<TTarsModelPermission[]>>(
    '/api/model/permission/models',
    { asUser: tarsId, baseUrl },
  );
  return envelope?.data ?? [];
}

/** One model's assignees, groups first; pwc_tars answers 400 for a missing or deleted model. */
export async function fetchTarsModelAssignees(
  tarsId: string,
  modelProfileId: string,
  baseUrl?: string,
): Promise<TTarsPrincipalInfo[]> {
  const envelope = await tarsFetch<TarsModelPermissionEnvelope<TTarsPrincipalInfo[]>>(
    '/api/model/permission',
    { query: { model_profile_id: modelProfileId }, asUser: tarsId, baseUrl },
  );
  return envelope?.data ?? [];
}

/**
 * Overwrites one model's assignees; other models are untouched. pwc_tars validates
 * the principals (unknown ones and newly added disabled ones are a 400), and an empty
 * list opens the model to everyone again.
 */
export async function saveTarsModelAssignees(
  tarsId: string,
  modelProfileId: string,
  payload: TTarsModelPermissionSavePayload,
  baseUrl?: string,
): Promise<TTarsModelPermissionSaveResult | undefined> {
  const envelope = await tarsFetch<TarsModelPermissionEnvelope<TTarsModelPermissionSaveResult>>(
    '/api/model/permission/save',
    {
      method: 'POST',
      body: { model_profile_id: modelProfileId, principals: payload?.principals },
      asUser: tarsId,
      baseUrl,
    },
  );
  invalidateTarsUserModelsCache();
  return envelope?.data;
}
