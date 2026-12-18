import type { TTarsDecryptSettings, TTarsDecryptSettingsInput } from 'librechat-data-provider';

export interface DecryptionDraft {
  is_enabled: boolean;
  decrypt_url: string;
  http_method: 'POST' | 'PUT';
  health_check_url: string;
  health_check_method: 'GET' | 'POST' | 'HEAD';
  timeout_seconds: number;
  max_file_size_mb: number;
  retry_count: number;
  tls_mode: TTarsDecryptSettings['tls_mode'];
  ca_cert_pem: string;
  clear_custom_ca: boolean;
  auth_type: TTarsDecryptSettings['auth_type'];
  token_mode: TTarsDecryptSettings['token_mode'];
  auth_config: Record<string, string>;
  auth_secret: string;
  clear_secret: boolean;
  user_id_config: TTarsDecryptSettings['user_id_config'];
  trigger_config: TTarsDecryptSettings['trigger_config'];
  request_config: TTarsDecryptSettings['request_config'];
  response_config: TTarsDecryptSettings['response_config'];
  scopes: TTarsDecryptSettings['scopes'];
}

/** Converts server settings into an editable form draft with safe defaults. */
export function settingsToDraft(settings: TTarsDecryptSettings): DecryptionDraft {
  const trigger = settings.trigger_config;
  const request = settings.request_config;
  const response = settings.response_config;
  const userId = settings.user_id_config;
  return {
    is_enabled: settings.is_enabled ?? false,
    decrypt_url: settings.decrypt_url ?? '',
    http_method: settings.http_method ?? 'POST',
    health_check_url: settings.health_check_url ?? '',
    health_check_method: settings.health_check_method ?? 'GET',
    timeout_seconds: settings.timeout_seconds ?? 60,
    max_file_size_mb: settings.max_file_size_mb ?? 100,
    retry_count: settings.retry_count ?? 0,
    tls_mode: settings.tls_mode ?? 'system',
    ca_cert_pem: '',
    clear_custom_ca: false,
    auth_type: settings.auth_type ?? 'bearer',
    token_mode: settings.token_mode ?? 'shared',
    auth_config: { ...(settings.auth_config ?? {}) },
    auth_secret: '',
    clear_secret: false,
    user_id_config: {
      mode: userId?.mode ?? 'fixed',
      default_value: userId?.default_value ?? '',
      fallback_value: userId?.fallback_value ?? '',
    },
    trigger_config: {
      ...(trigger ?? {}),
      mode: trigger?.mode ?? 'magic_bytes',
      on_failure: trigger?.on_failure ?? 'fail_closed',
      magic_headers: (trigger?.magic_headers ?? []).map((m) => ({ ...m })),
      include_extensions: [...(trigger?.include_extensions ?? [])],
      exclude_extensions: [...(trigger?.exclude_extensions ?? [])],
    },
    request_config: {
      ...(request ?? {}),
      body_mode: request?.body_mode ?? 'raw_binary',
      content_type: request?.content_type ?? 'application/octet-stream',
      json_template: request?.json_template ?? '',
      headers: (request?.headers ?? []).map((h) => ({ ...h })),
      query_params: (request?.query_params ?? []).map((q) => ({ ...q })),
      multipart: {
        file_field: request?.multipart?.file_field ?? 'file',
        extra_fields: (request?.multipart?.extra_fields ?? []).map((f) => ({
          ...f,
        })),
      },
    },
    response_config: {
      ...(response ?? {}),
      body_mode: response?.body_mode ?? 'raw_binary',
      json_data_path: response?.json_data_path ?? '',
      passthrough_status_codes: [...(response?.passthrough_status_codes ?? [])],
      error_message_paths: [...(response?.error_message_paths ?? [])],
    },
    scopes: { ...(settings.scopes ?? {}) } as TTarsDecryptSettings['scopes'],
  };
}

/** Serializes the form draft into the API payload, omitting untouched secrets/certs. */
export function draftToPayload(draft: DecryptionDraft): TTarsDecryptSettingsInput {
  const payload: TTarsDecryptSettingsInput = {
    is_enabled: draft.is_enabled,
    decrypt_url: draft.decrypt_url.trim(),
    http_method: draft.http_method,
    health_check_url: draft.health_check_url.trim(),
    health_check_method: draft.health_check_method,
    timeout_seconds: Number(draft.timeout_seconds) || 60,
    max_file_size_mb: Number(draft.max_file_size_mb) || 100,
    retry_count: Number(draft.retry_count) || 0,
    tls_mode: draft.tls_mode,
    auth_type: draft.auth_type,
    token_mode: draft.token_mode,
    auth_config: draft.auth_config,
    user_id_config: draft.user_id_config,
    trigger_config: draft.trigger_config,
    request_config: draft.request_config,
    response_config: draft.response_config,
    scopes: draft.scopes,
  };
  if (draft.clear_custom_ca) {
    payload.clear_custom_ca = true;
  } else if (draft.ca_cert_pem.trim()) {
    payload.ca_cert_pem = draft.ca_cert_pem.trim();
  }
  if (draft.clear_secret) {
    payload.clear_secret = true;
  } else if (draft.auth_secret.trim()) {
    payload.auth_secret = draft.auth_secret.trim();
  }
  return payload;
}
