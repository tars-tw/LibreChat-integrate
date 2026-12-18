import type { TTarsDecryptSettings } from 'librechat-data-provider';
import { draftToPayload, settingsToDraft } from '../presets';

const baseSettings: TTarsDecryptSettings = {
  id: 'default',
  is_enabled: true,
  decrypt_url: 'https://drm.internal:5480/decrypt',
  http_method: 'POST',
  health_check_url: 'https://drm.internal:5480/health',
  health_check_method: 'GET',
  timeout_seconds: 60,
  max_file_size_mb: 100,
  retry_count: 1,
  tls_mode: 'custom_ca',
  has_custom_ca: false,
  custom_ca_info: null,
  auth_type: 'bearer',
  token_mode: 'shared',
  auth_config: {},
  has_secret: true,
  has_default_token: false,
  user_id_config: {
    mode: 'fixed',
    default_value: '{{TARS_CURRENT_LOGINID}}',
    fallback_value: 'tars_scheduler',
  },
  trigger_config: {
    mode: 'magic_bytes',
    magic_headers: [{ offset: 0, format: 'ascii', value: 'IGEF' }],
    include_extensions: [],
    exclude_extensions: ['key'],
    on_failure: 'fail_closed',
  },
  request_config: {
    body_mode: 'raw_binary',
    content_type: 'application/octet-stream',
    headers: [{ name: 'X-User', value: '{{TARS_DECRYPT_USER_ID}}' }],
    query_params: [],
    multipart: { file_field: 'file', extra_fields: [] },
    json_template: '',
  },
  response_config: {
    body_mode: 'raw_binary',
    json_data_path: '',
    passthrough_status_codes: [],
    error_message_paths: [],
  },
  scopes: {
    librechat_chat: true,
    kb_upload: true,
    file_server_sync: true,
    tars_chat: true,
    workflow: true,
    admin_imports: true,
  },
  last_test_at: null,
  last_test_status: null,
  last_test_detail: null,
  updated_at: null,
  updated_by: null,
  updated_name: null,
};

describe('FileDecryption presets', () => {
  it('defaults missing user_id_config to valid fixed mode with empty strings', () => {
    const partial = {
      ...baseSettings,
      user_id_config: undefined as unknown as TTarsDecryptSettings['user_id_config'],
    };
    const draft = settingsToDraft(partial);
    expect(draft.user_id_config).toEqual({
      mode: 'fixed',
      default_value: '',
      fallback_value: '',
    });
  });

  it('omits untouched secrets and custom CA in draftToPayload and honors clear flags', () => {
    const draft = settingsToDraft(baseSettings);
    const untouched = draftToPayload(draft);
    expect(untouched.auth_secret).toBeUndefined();
    expect(untouched.clear_secret).toBeUndefined();
    expect(untouched.ca_cert_pem).toBeUndefined();
    expect(untouched.clear_custom_ca).toBeUndefined();

    const cleared = draftToPayload({ ...draft, clear_secret: true, clear_custom_ca: true });
    expect(cleared.clear_secret).toBe(true);
    expect(cleared.clear_custom_ca).toBe(true);
    expect(cleared.auth_secret).toBeUndefined();
  });

  it('trims URLs and preserves non-empty secret and CA inputs in draftToPayload', () => {
    const draft = settingsToDraft(baseSettings);
    const payload = draftToPayload({
      ...draft,
      decrypt_url: '  https://drm.internal:5480/decrypt  ',
      health_check_url: '  https://drm.internal:5480/health  ',
      auth_secret: '  new-token  ',
      ca_cert_pem: '  -----BEGIN CERTIFICATE-----  ',
    });
    expect(payload.decrypt_url).toBe('https://drm.internal:5480/decrypt');
    expect(payload.health_check_url).toBe('https://drm.internal:5480/health');
    expect(payload.auth_secret).toBe('new-token');
    expect(payload.ca_cert_pem).toBe('-----BEGIN CERTIFICATE-----');
  });
});
