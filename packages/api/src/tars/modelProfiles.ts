import type {
  TTarsPrincipalInfo,
  TTarsLiteLLMMirror,
  TTarsModelPermission,
  TTarsModelAccessSavePayload,
  TTarsModelAssigneesResponse,
  TTarsModelPermissionSaveResult,
} from 'librechat-data-provider';
import {
  invalidateTarsUserModelsCache,
  invalidateTarsLocalModelsCache,
  invalidateTarsModelProfilesCache,
} from './models';
import { invalidateTarsLiteLLMModels } from './litellm';
import { tarsFetch } from './client';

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
 * A mirror run changes the model whitelist the chat model selector locks on and
 * which endpoints pwc_tars health-checks, so both caches are dropped rather than
 * left to serve the old list until their TTL runs out.
 */
const invalidateModelCaches = () => {
  invalidateTarsModelProfilesCache();
  invalidateTarsLocalModelsCache();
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
 * A preview of pwc_tars's next copy of LiteLLM's model list, or (``run``) that copy made
 * now; ``managed`` is false only while LiteLLM is not configured. ``adminUrl`` is LiteLLM's
 * Admin UI, from librechat.yaml ``tars.litellm.adminUrl``.
 */
export async function fetchTarsLiteLLMMirror(
  tarsId: string,
  options: { run?: boolean; adminUrl?: string | null } = {},
  baseUrl?: string,
): Promise<TTarsLiteLLMMirror> {
  const path = '/api/model/litellm/mirror';
  const data = await tarsFetch<Omit<TTarsLiteLLMMirror, 'adminUrl'>>(
    path,
    options.run
      ? { method: 'POST', body: { user_id: tarsId }, baseUrl }
      : { query: { user_id: tarsId }, baseUrl },
  );
  if (options.run) {
    invalidateModelCaches();
    invalidateTarsLiteLLMModels();
  }
  return {
    managed: data?.managed === true,
    applied: data?.applied === true,
    result: data?.result ?? null,
    adminUrl: options.adminUrl ?? null,
  };
}

/**
 * Marks the model new chats and agents start on, or unmarks it (`isDefault: false` leaves no
 * default at all). The mark lives in LiteLLM (`model_info.tars.default`), where its Admin UI can
 * set it as well: pwc_tars writes it there and copies it back before answering. pwc_tars
 * refuses a model that is disabled, cannot chat or is not open to everyone.
 */
export async function setTarsDefaultModel(
  tarsId: string,
  modelProfileId: string,
  isDefault: boolean,
  baseUrl?: string,
): Promise<TarsModelProfile | undefined> {
  const profile = await tarsFetch<TarsModelProfile>('/api/model/set_default_model', {
    method: 'PUT',
    body: { id: modelProfileId, is_default: isDefault, user_id: tarsId },
    baseUrl,
  });
  invalidateModelCaches();
  invalidateTarsUserModelsCache();
  invalidateTarsLiteLLMModels();
  return profile;
}

/** pwc_tars `/api/model/permission*` answers `{success, message, data}`; a failure is a 4xx/5xx. */
interface TarsModelPermissionEnvelope<T> {
  success: boolean;
  message?: string;
  data?: T;
  /** On one model's read: whether it is open to everyone. */
  everyone?: boolean;
}

/**
 * Who every model is open to: everyone, or its users and groups (disabled ones included).
 * pwc_tars reads it from LiteLLM, where it is decided and enforced (a model's access
 * groups, a person's model list); a model missing from the list is open to nobody but
 * administrators. The permission endpoints are `@admin_required` on pwc_tars, so they go
 * out as the acting admin (`asUser`).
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

/** Who one model is open to, groups first; pwc_tars answers 400 for a missing or deleted model. */
export async function fetchTarsModelAssignees(
  tarsId: string,
  modelProfileId: string,
  baseUrl?: string,
): Promise<TTarsModelAssigneesResponse> {
  const envelope = await tarsFetch<TarsModelPermissionEnvelope<TTarsPrincipalInfo[]>>(
    '/api/model/permission',
    { query: { model_profile_id: modelProfileId }, asUser: tarsId, baseUrl },
  );
  return { everyone: envelope?.everyone === true, principals: envelope?.data ?? [] };
}

/**
 * Overwrites who one model is open to; other models are untouched. pwc_tars validates the
 * principals (unknown ones are a 400) and writes the result to LiteLLM. Without `everyone`
 * an empty list closes the model to everyone but administrators.
 */
export async function saveTarsModelAssignees(
  tarsId: string,
  modelProfileId: string,
  payload: TTarsModelAccessSavePayload,
  baseUrl?: string,
): Promise<TTarsModelPermissionSaveResult | undefined> {
  const envelope = await tarsFetch<TarsModelPermissionEnvelope<TTarsModelPermissionSaveResult>>(
    '/api/model/permission/save',
    {
      method: 'POST',
      body: {
        model_profile_id: modelProfileId,
        everyone: payload?.everyone === true,
        principals: payload?.principals,
      },
      asUser: tarsId,
      baseUrl,
    },
  );
  invalidateTarsUserModelsCache();
  return envelope?.data;
}
