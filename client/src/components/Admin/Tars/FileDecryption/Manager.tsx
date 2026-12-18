import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Chip,
  Dropdown,
  InfoHoverCard,
  Input,
  Label,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToastContext,
} from '@librechat/client';
import {
  CheckCircle2,
  CircleHelp,
  Code2,
  Eye,
  EyeOff,
  FileUp,
  FlaskConical,
  Globe,
  Info,
  KeyRound,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Trash2,
  Undo2,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  TTarsDecryptHealthResult,
  TTarsDecryptScopes,
  TTarsDecryptTestResult,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DecryptionDraft } from './presets';
import type { TranslationKeys } from '~/hooks';
import {
  useSaveTarsFileDecryptionConfigMutation,
  useTarsFileDecryptionConfigQuery,
  useTarsFileDecryptionVariablesQuery,
  useTestTarsFileDecryptionFileMutation,
  useTestTarsFileDecryptionHealthMutation,
} from '~/data-provider';
import { draftToPayload, settingsToDraft } from './presets';
import { useLocalize } from '~/hooks';
import LogsTab from './LogsTab';

/** Subtle inline help icon (matches `Audit/Trace/Parts.tsx` `HelpHint`). */
function HelpHint({ text }: { text: string }) {
  return (
    <InfoHoverCard text={text}>
      <CircleHelp
        strokeWidth={1.75}
        className="text-text-tertiary/60 hover:text-text-secondary size-3.5 transition-colors"
        aria-hidden="true"
      />
    </InfoHoverCard>
  );
}

/** Section card aligned with `SystemSettings/Card.tsx`. */
function SectionCard({
  icon: Icon,
  title,
  description,
  helpText,
  actions,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  helpText?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-border-light rounded-xl border">
      <header className="border-border-light flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-text-primary flex items-center gap-2 text-base font-medium">
            <Icon className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
            <span>{title}</span>
            {helpText != null && <HelpHint text={helpText} />}
          </h2>
          {description != null && (
            <p className="text-text-secondary mt-0.5 text-xs">{description}</p>
          )}
        </div>
        {actions}
      </header>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  helpText,
  badge,
  children,
}: {
  label: string;
  helpText?: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Label>{label}</Label>
          {helpText != null && <HelpHint text={helpText} />}
        </div>
        {badge}
      </div>
      {children}
    </div>
  );
}

const extractErrorMessage = (error: unknown): string | undefined => {
  const err = error as {
    response?: { data?: { message?: string; error?: string } };
    message?: string;
  };
  return err?.response?.data?.message ?? err?.response?.data?.error ?? err?.message;
};

const SCOPE_ITEMS: Array<{ key: keyof TTarsDecryptScopes; labelKey: TranslationKeys }> = [
  { key: 'librechat_chat', labelKey: 'com_ui_tars_decrypt_scope_librechat' },
  { key: 'kb_upload', labelKey: 'com_ui_tars_decrypt_scope_kb' },
  { key: 'file_server_sync', labelKey: 'com_ui_tars_decrypt_scope_fs' },
  { key: 'tars_chat', labelKey: 'com_ui_tars_decrypt_scope_tars_chat' },
  { key: 'workflow', labelKey: 'com_ui_tars_decrypt_scope_workflow' },
  { key: 'admin_imports', labelKey: 'com_ui_tars_decrypt_scope_admin' },
];

export default function FileDecryptionManager() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [activeTab, setActiveTab] = useState<'config' | 'logs'>('config');
  const [draft, setDraft] = useState<DecryptionDraft | null>(null);
  const [healthResult, setHealthResult] = useState<TTarsDecryptHealthResult | null>(null);
  const [fileResult, setFileResult] = useState<TTarsDecryptTestResult | null>(null);
  const [showVarValues, setShowVarValues] = useState(false);
  const certInputRef = useRef<HTMLInputElement>(null);
  const testFileInputRef = useRef<HTMLInputElement>(null);

  const { data: settings, isLoading, isError, refetch } = useTarsFileDecryptionConfigQuery();
  const { data: variables = [] } = useTarsFileDecryptionVariablesQuery();

  const savedDraft = useMemo(() => (settings ? settingsToDraft(settings) : null), [settings]);
  const prevSavedRef = useRef<string | null>(null);

  // Sync fresh server settings only when the form is uninitialized or clean, so
  // refetches triggered by health/file test buttons never wipe unsaved draft edits.
  useEffect(() => {
    if (!savedDraft) {
      return;
    }
    const nextSavedJson = JSON.stringify(savedDraft);
    setDraft((current) => {
      if (!current || JSON.stringify(current) === prevSavedRef.current) {
        return savedDraft;
      }
      return current;
    });
    prevSavedRef.current = nextSavedJson;
  }, [savedDraft]);

  const isDirty = useMemo(
    () =>
      draft != null && savedDraft != null && JSON.stringify(draft) !== JSON.stringify(savedDraft),
    [draft, savedDraft],
  );

  const saveMutation = useSaveTarsFileDecryptionConfigMutation({
    onSuccess: (res) => {
      setDraft(settingsToDraft(res.data));
      showToast({ message: localize('com_ui_tars_decrypt_saved'), status: 'success' });
    },
    onError: (error) =>
      showToast({
        message: extractErrorMessage(error) ?? localize('com_ui_tars_decrypt_save_failed'),
        status: 'error',
      }),
  });

  const healthMutation = useTestTarsFileDecryptionHealthMutation({
    onSuccess: (res) => {
      setHealthResult(res.data);
      showToast({
        message: localize('com_ui_tars_decrypt_health_summary', {
          status: res.data.http_status,
          ms: res.data.duration_ms,
          tls: res.data.tls_mode,
        }),
        status: res.data.ok ? 'success' : 'error',
      });
    },
    onError: (error) => {
      setHealthResult(null);
      showToast({
        message: extractErrorMessage(error) ?? localize('com_ui_tars_decrypt_health_failed'),
        status: 'error',
      });
    },
  });

  const testFileMutation = useTestTarsFileDecryptionFileMutation({
    onSuccess: (res) => {
      setFileResult(res.data);
      showToast({
        message: localize(
          res.data.ok ? 'com_ui_tars_decrypt_test_done' : 'com_ui_tars_decrypt_test_result_failed',
          {
            status: res.data.http_status,
            ms: res.data.duration_ms,
          },
        ),
        status: res.data.ok ? 'success' : 'error',
      });
    },
    onError: (error) => {
      setFileResult(null);
      showToast({
        message: extractErrorMessage(error) ?? localize('com_ui_tars_decrypt_test_failed'),
        status: 'error',
      });
    },
  });

  const handleCertFilePick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !draft) {
      return;
    }
    try {
      const text = await file.text();
      setDraft((prev) =>
        prev ? { ...prev, tls_mode: 'custom_ca', ca_cert_pem: text, clear_custom_ca: false } : prev,
      );
    } catch {
      showToast({ message: localize('com_ui_tars_decrypt_cert_read_failed'), status: 'error' });
    }
  };

  const handleTestFilePick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !draft) {
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('config', JSON.stringify(draftToPayload(draft)));
    testFileMutation.mutate(formData);
  };

  if (isError) {
    return (
      <div className="border-border-light flex flex-col items-center justify-center gap-3 rounded-xl border py-12 text-center">
        <p className="text-text-secondary text-sm">{localize('com_ui_tars_decrypt_load_failed')}</p>
        <Button size="sm" variant="outline" onClick={() => refetch()}>
          {localize('com_ui_refresh')}
        </Button>
      </div>
    );
  }

  if (isLoading || !draft || !settings) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'config' | 'logs')}>
      <TabsList variant="underline">
        <TabsTrigger value="config" variant="underline">
          {localize('com_ui_tars_decrypt_tab_config')}
        </TabsTrigger>
        <TabsTrigger value="logs" variant="underline">
          {localize('com_ui_tars_decrypt_tab_logs')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="logs" flush className="mt-4">
        <LogsTab />
      </TabsContent>

      <TabsContent value="config" flush className="mt-4">
        <div className="space-y-4">
          <section className="border-border-light rounded-xl border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="text-text-primary text-base font-medium">
                  {localize('com_ui_tars_decrypt_enabled')}
                </h2>
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_decrypt_enabled_hint')}
                </p>
              </div>
              <Switch
                checked={draft.is_enabled}
                onCheckedChange={(checked) => setDraft({ ...draft, is_enabled: checked })}
                aria-label={localize('com_ui_tars_decrypt_enabled')}
              />
            </div>
          </section>

          <SectionCard icon={Globe} title={localize('com_ui_tars_decrypt_card_connection')}>
            <div className="grid gap-4 md:grid-cols-[1fr_9rem]">
              <Field label={localize('com_ui_tars_decrypt_url')}>
                <div className="font-mono">
                  <Input
                    value={draft.decrypt_url}
                    onChange={(e) => setDraft({ ...draft, decrypt_url: e.target.value })}
                    placeholder="https://decrypt.example.com/decrypt"
                    spellCheck={false}
                  />
                </div>
              </Field>
              <Field label={localize('com_ui_tars_decrypt_method')}>
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.http_method}
                  onChange={(v) => setDraft({ ...draft, http_method: v as 'POST' | 'PUT' })}
                  options={['POST', 'PUT']}
                />
              </Field>
            </div>

            <div className="grid gap-4 md:grid-cols-[1fr_9rem]">
              <Field
                label={localize('com_ui_tars_decrypt_health_url')}
                badge={<Chip tone="neutral">{localize('com_ui_tars_decrypt_optional')}</Chip>}
              >
                <div className="font-mono">
                  <Input
                    value={draft.health_check_url}
                    onChange={(e) => setDraft({ ...draft, health_check_url: e.target.value })}
                    placeholder="https://decrypt.example.com/health"
                    spellCheck={false}
                  />
                </div>
              </Field>
              <Field label={localize('com_ui_tars_decrypt_method')}>
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.health_check_method}
                  onChange={(v) =>
                    setDraft({ ...draft, health_check_method: v as 'GET' | 'POST' | 'HEAD' })
                  }
                  options={['GET', 'POST', 'HEAD']}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={localize('com_ui_tars_decrypt_timeout')}>
                <Input
                  type="number"
                  min={5}
                  max={600}
                  value={draft.timeout_seconds || ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      timeout_seconds: e.target.value === '' ? 0 : Number(e.target.value),
                    })
                  }
                  onBlur={() => {
                    if (!draft.timeout_seconds) {
                      setDraft((prev) => (prev ? { ...prev, timeout_seconds: 60 } : prev));
                    }
                  }}
                />
              </Field>
              <Field label={localize('com_ui_tars_decrypt_max_mb')}>
                <Input
                  type="number"
                  min={1}
                  max={1100}
                  value={draft.max_file_size_mb || ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      max_file_size_mb: e.target.value === '' ? 0 : Number(e.target.value),
                    })
                  }
                  onBlur={() => {
                    if (!draft.max_file_size_mb) {
                      setDraft((prev) => (prev ? { ...prev, max_file_size_mb: 100 } : prev));
                    }
                  }}
                />
              </Field>
              <Field label={localize('com_ui_tars_decrypt_retries')}>
                <Input
                  type="number"
                  min={0}
                  max={3}
                  value={draft.retry_count}
                  onChange={(e) => setDraft({ ...draft, retry_count: Number(e.target.value) || 0 })}
                />
              </Field>
            </div>

            <div className="border-border-light space-y-3 border-t pt-4">
              <Field
                label={localize('com_ui_tars_decrypt_tls_mode')}
                helpText={localize('com_ui_tars_decrypt_help_tls')}
              >
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.tls_mode}
                  onChange={(v) =>
                    setDraft({ ...draft, tls_mode: v as DecryptionDraft['tls_mode'] })
                  }
                  options={[
                    { value: 'custom_ca', label: localize('com_ui_tars_decrypt_tls_custom_ca') },
                    { value: 'system', label: localize('com_ui_tars_decrypt_tls_system') },
                    {
                      value: 'insecure_skip_verify',
                      label: localize('com_ui_tars_decrypt_tls_insecure'),
                    },
                  ]}
                />
              </Field>

              {draft.tls_mode === 'custom_ca' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      ref={certInputRef}
                      type="file"
                      accept=".crt,.pem,.cer"
                      className="hidden"
                      aria-hidden="true"
                      onChange={handleCertFilePick}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => certInputRef.current?.click()}
                    >
                      <Upload className="icon-xs mr-1.5" />
                      {localize('com_ui_tars_decrypt_upload_cert')}
                    </Button>
                    {(settings.has_custom_ca || draft.ca_cert_pem) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDraft({ ...draft, ca_cert_pem: '', clear_custom_ca: true })
                        }
                      >
                        {localize('com_ui_tars_decrypt_clear_cert')}
                      </Button>
                    )}
                  </div>
                  {settings.has_custom_ca && !draft.clear_custom_ca && !draft.ca_cert_pem && (
                    <div className="bg-surface-secondary text-text-secondary space-y-1 rounded-lg p-3 text-xs">
                      <p className="text-text-primary font-medium">
                        {localize('com_ui_tars_decrypt_ca_saved_hint', {
                          date: settings.custom_ca_info?.not_after ?? '—',
                        })}
                      </p>
                      {settings.custom_ca_info?.subject && (
                        <p className="font-mono break-all">
                          {localize('com_ui_tars_decrypt_ca_subject', {
                            subject: settings.custom_ca_info.subject,
                          })}
                        </p>
                      )}
                      {settings.custom_ca_info?.not_after && (
                        <p
                          className={
                            settings.custom_ca_info.is_expired
                              ? 'text-text-destructive font-mono tabular-nums'
                              : 'font-mono tabular-nums'
                          }
                        >
                          {localize('com_ui_tars_decrypt_ca_expires', {
                            date: settings.custom_ca_info.not_after,
                            days: settings.custom_ca_info.days_remaining ?? 0,
                          })}
                        </p>
                      )}
                      {settings.custom_ca_info?.fingerprint_sha256 && (
                        <p className="font-mono" title={settings.custom_ca_info.fingerprint_sha256}>
                          {localize('com_ui_tars_decrypt_ca_fingerprint', {
                            fingerprint:
                              settings.custom_ca_info.fingerprint_sha256.length > 16
                                ? `${settings.custom_ca_info.fingerprint_sha256.slice(0, 8)}••••${settings.custom_ca_info.fingerprint_sha256.slice(-8)}`
                                : settings.custom_ca_info.fingerprint_sha256,
                          })}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="font-mono text-xs">
                    <Textarea
                      rows={4}
                      spellCheck={false}
                      value={draft.ca_cert_pem}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          ca_cert_pem: e.target.value,
                          clear_custom_ca: false,
                        })
                      }
                      placeholder={localize('com_ui_tars_decrypt_cert_placeholder')}
                    />
                  </div>
                </div>
              )}

              {draft.tls_mode === 'insecure_skip_verify' && (
                <p className="text-text-destructive flex items-center gap-1.5 text-xs">
                  <ShieldAlert className="icon-xs shrink-0" />
                  {localize('com_ui_tars_decrypt_tls_insecure_warning')}
                </p>
              )}
            </div>
          </SectionCard>

          <SectionCard icon={KeyRound} title={localize('com_ui_tars_decrypt_card_auth')}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={localize('com_ui_tars_decrypt_auth_type')}>
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.auth_type}
                  onChange={(v) =>
                    setDraft({ ...draft, auth_type: v as DecryptionDraft['auth_type'] })
                  }
                  options={[
                    { value: 'bearer', label: 'Bearer Token' },
                    { value: 'api_key_header', label: 'API Key Header' },
                    { value: 'basic', label: 'Basic Auth' },
                    { value: 'none', label: localize('com_ui_tars_mcp_auth_none') },
                  ]}
                />
              </Field>
              <Field
                label={localize('com_ui_tars_decrypt_token_mode')}
                helpText={localize('com_ui_tars_decrypt_help_token_mode')}
              >
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.token_mode}
                  onChange={(v) =>
                    setDraft({ ...draft, token_mode: v as DecryptionDraft['token_mode'] })
                  }
                  options={[
                    { value: 'shared', label: localize('com_ui_tars_decrypt_token_shared') },
                    {
                      value: 'user_optional',
                      label: localize('com_ui_tars_decrypt_token_user_optional'),
                    },
                    {
                      value: 'user_required',
                      label: localize('com_ui_tars_decrypt_token_user_required'),
                    },
                  ]}
                />
              </Field>
            </div>

            {draft.auth_type === 'api_key_header' && (
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={localize('com_ui_tars_decrypt_api_key_header')}>
                  <div className="font-mono">
                    <Input
                      spellCheck={false}
                      value={draft.auth_config.header_name ?? 'X-API-Key'}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          auth_config: { ...draft.auth_config, header_name: e.target.value },
                        })
                      }
                      placeholder="X-API-Key"
                    />
                  </div>
                </Field>
                <Field
                  label={localize('com_ui_tars_decrypt_api_key_prefix')}
                  badge={<Chip tone="neutral">{localize('com_ui_tars_decrypt_optional')}</Chip>}
                >
                  <div className="font-mono">
                    <Input
                      spellCheck={false}
                      value={draft.auth_config.header_prefix ?? ''}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          auth_config: { ...draft.auth_config, header_prefix: e.target.value },
                        })
                      }
                      placeholder="ApiKey"
                    />
                  </div>
                </Field>
              </div>
            )}

            {draft.auth_type === 'basic' && (
              <Field label={localize('com_ui_tars_decrypt_basic_user')}>
                <div className="font-mono">
                  <Input
                    spellCheck={false}
                    value={draft.auth_config.username ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        auth_config: { ...draft.auth_config, username: e.target.value },
                      })
                    }
                  />
                </div>
              </Field>
            )}

            {draft.auth_type !== 'none' && (
              <Field
                label={localize('com_ui_tars_decrypt_token_label')}
                badge={
                  settings.has_default_token ? (
                    <Chip tone="success">
                      {localize('com_ui_tars_decrypt_token_default_badge')}
                    </Chip>
                  ) : undefined
                }
              >
                <div className="flex gap-2.5">
                  <div className="min-w-0 flex-1 font-mono">
                    <Input
                      type="password"
                      spellCheck={false}
                      value={draft.auth_secret}
                      onChange={(e) =>
                        setDraft({ ...draft, auth_secret: e.target.value, clear_secret: false })
                      }
                      placeholder={(() => {
                        if (!settings.has_secret || draft.clear_secret) {
                          return localize('com_ui_tars_decrypt_token_placeholder_new');
                        }
                        const hint = localize('com_ui_tars_decrypt_token_placeholder_set');
                        return settings.secret_preview
                          ? `${settings.secret_preview} — ${hint}`
                          : hint;
                      })()}
                    />
                  </div>
                  {settings.has_secret && !draft.clear_secret && (
                    <Button
                      variant="outline"
                      onClick={() => setDraft({ ...draft, auth_secret: '', clear_secret: true })}
                    >
                      {localize('com_ui_tars_decrypt_clear_token')}
                    </Button>
                  )}
                </div>
              </Field>
            )}

            <div className="border-border-light space-y-4 border-t pt-4">
              <Field
                label={localize('com_ui_tars_decrypt_uid_mode')}
                helpText={localize('com_ui_tars_decrypt_help_uid_mode')}
              >
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.user_id_config.mode}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      user_id_config: {
                        ...draft.user_id_config,
                        mode: v as DecryptionDraft['user_id_config']['mode'],
                      },
                    })
                  }
                  options={[
                    { value: 'fixed', label: localize('com_ui_tars_decrypt_uid_fixed') },
                    {
                      value: 'user_optional',
                      label: localize('com_ui_tars_decrypt_uid_user_optional'),
                    },
                    {
                      value: 'user_required',
                      label: localize('com_ui_tars_decrypt_uid_user_required'),
                    },
                  ]}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label={localize('com_ui_tars_decrypt_uid_default')}>
                  <div className="font-mono">
                    <Input
                      spellCheck={false}
                      value={draft.user_id_config.default_value}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          user_id_config: {
                            ...draft.user_id_config,
                            default_value: e.target.value,
                          },
                        })
                      }
                      placeholder="{{TARS_CURRENT_LOGINID}}"
                    />
                  </div>
                </Field>
                <Field
                  label={localize('com_ui_tars_decrypt_uid_fallback')}
                  helpText={localize('com_ui_tars_decrypt_help_uid_fallback')}
                >
                  <div className="font-mono">
                    <Input
                      spellCheck={false}
                      value={draft.user_id_config.fallback_value}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          user_id_config: {
                            ...draft.user_id_config,
                            fallback_value: e.target.value,
                          },
                        })
                      }
                      placeholder="tars_scheduler"
                    />
                  </div>
                </Field>
              </div>
            </div>
          </SectionCard>

          <SectionCard icon={ShieldCheck} title={localize('com_ui_tars_decrypt_card_trigger')}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label={localize('com_ui_tars_decrypt_trigger_mode')}
                helpText={localize('com_ui_tars_decrypt_help_trigger')}
              >
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.trigger_config.mode}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      trigger_config: {
                        ...draft.trigger_config,
                        mode: v as 'magic_bytes' | 'always',
                      },
                    })
                  }
                  options={[
                    {
                      value: 'magic_bytes',
                      label: localize('com_ui_tars_decrypt_trigger_magic'),
                    },
                    { value: 'always', label: localize('com_ui_tars_decrypt_trigger_always') },
                  ]}
                />
              </Field>
              <Field
                label={localize('com_ui_tars_decrypt_failure_policy')}
                helpText={localize('com_ui_tars_decrypt_help_failure_policy')}
              >
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.trigger_config.on_failure}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      trigger_config: {
                        ...draft.trigger_config,
                        on_failure: v as 'fail_closed' | 'fallback_original',
                      },
                    })
                  }
                  options={[
                    { value: 'fail_closed', label: localize('com_ui_tars_decrypt_fail_closed') },
                    {
                      value: 'fallback_original',
                      label: localize('com_ui_tars_decrypt_fallback_original'),
                    },
                  ]}
                />
              </Field>
            </div>

            {draft.trigger_config.mode === 'magic_bytes' && (
              <div className="border-border-light space-y-3 border-t pt-5">
                <div className="flex items-center justify-between gap-2">
                  <Label>{localize('com_ui_tars_decrypt_magic_headers')}</Label>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        trigger_config: {
                          ...draft.trigger_config,
                          magic_headers: [
                            ...draft.trigger_config.magic_headers,
                            { offset: 0, format: 'ascii', value: '' },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="icon-xs mr-1.5" />
                    {localize('com_ui_tars_decrypt_magic_add')}
                  </Button>
                </div>
                {draft.trigger_config.magic_headers.length > 0 && (
                  <div className="text-text-secondary grid grid-cols-[7.5rem_7.5rem_1fr_2.25rem] gap-2.5 px-0.5 text-xs font-medium">
                    <span>{localize('com_ui_tars_decrypt_magic_offset')}</span>
                    <span>{localize('com_ui_tars_decrypt_magic_format')}</span>
                    <span>{localize('com_ui_tars_decrypt_magic_value')}</span>
                    <span />
                  </div>
                )}
                <div className="space-y-2.5">
                  {draft.trigger_config.magic_headers.map((rule, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[7.5rem_7.5rem_1fr_2.25rem] items-center gap-2.5"
                    >
                      <div className="font-mono tabular-nums">
                        <Input
                          type="number"
                          min={0}
                          value={rule.offset}
                          onChange={(e) => {
                            const next = [...draft.trigger_config.magic_headers];
                            next[idx] = { ...rule, offset: Number(e.target.value) || 0 };
                            setDraft({
                              ...draft,
                              trigger_config: { ...draft.trigger_config, magic_headers: next },
                            });
                          }}
                          placeholder="0"
                        />
                      </div>
                      <Dropdown
                        variant="field"
                        sameWidth
                        value={rule.format}
                        onChange={(v) => {
                          const next = [...draft.trigger_config.magic_headers];
                          next[idx] = { ...rule, format: v as 'ascii' | 'hex' };
                          setDraft({
                            ...draft,
                            trigger_config: { ...draft.trigger_config, magic_headers: next },
                          });
                        }}
                        options={['ascii', 'hex']}
                      />
                      <div className="font-mono">
                        <Input
                          spellCheck={false}
                          value={rule.value}
                          onChange={(e) => {
                            const next = [...draft.trigger_config.magic_headers];
                            next[idx] = { ...rule, value: e.target.value };
                            setDraft({
                              ...draft,
                              trigger_config: { ...draft.trigger_config, magic_headers: next },
                            });
                          }}
                          placeholder={rule.format === 'hex' ? '49474546' : 'IGEF'}
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={localize('com_ui_delete')}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            trigger_config: {
                              ...draft.trigger_config,
                              magic_headers: draft.trigger_config.magic_headers.filter(
                                (_, i) => i !== idx,
                              ),
                            },
                          })
                        }
                        className="text-text-secondary hover:text-text-destructive flex items-center justify-center rounded-md p-1.5"
                      >
                        <Trash2 className="icon-sm" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-border-light space-y-3 border-t pt-5">
              <Label>{localize('com_ui_tars_decrypt_scopes')}</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                {SCOPE_ITEMS.map(({ key, labelKey }) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2.5 text-sm">
                    <Checkbox
                      checked={Boolean(draft.scopes[key])}
                      aria-label={localize(labelKey)}
                      onCheckedChange={(checked) =>
                        setDraft({
                          ...draft,
                          scopes: { ...draft.scopes, [key]: checked === true },
                        })
                      }
                    />
                    <span className="text-text-primary">{localize(labelKey)}</span>
                  </label>
                ))}
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={Code2}
            title={localize('com_ui_tars_decrypt_card_format')}
            helpText={localize('com_ui_tars_decrypt_help_format')}
          >
            {variables.length > 0 && (
              <div className="bg-surface-secondary text-text-secondary space-y-2 rounded-lg p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-text-primary font-medium">
                    {localize('com_ui_tars_decrypt_vars_title')}
                  </p>
                  <button
                    type="button"
                    aria-label={localize('com_ui_tars_mcp_fixed_value_preview')}
                    aria-pressed={showVarValues}
                    title={localize('com_ui_tars_mcp_fixed_value_preview')}
                    onClick={() => setShowVarValues((prev) => !prev)}
                    className="hover:bg-surface-tertiary hover:text-text-primary shrink-0 rounded p-1"
                  >
                    {showVarValues ? <Eye className="icon-sm" /> : <EyeOff className="icon-sm" />}
                  </button>
                </div>
                {showVarValues ? (
                  <ul className="space-y-1.5 pt-0.5">
                    {variables.map((v) => (
                      <li
                        key={v.name}
                        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 break-all"
                      >
                        <code className="bg-surface-tertiary text-text-primary rounded px-2 py-0.5 font-mono">
                          {`{{${v.name}}}`}
                        </code>
                        <span className="text-text-primary font-mono">= {v.value || '-'}</span>
                        {v.description && (
                          <span className="text-text-secondary">— {v.description}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {variables.map((v) => (
                      <code
                        key={v.name}
                        title={`${v.description} (${v.value})`}
                        className="bg-surface-tertiary text-text-primary rounded px-2 py-0.5 font-mono"
                      >
                        {`{{${v.name}}}`}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <Field label={localize('com_ui_tars_decrypt_req_body_mode')}>
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.request_config.body_mode}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      request_config: {
                        ...draft.request_config,
                        body_mode: v as DecryptionDraft['request_config']['body_mode'],
                      },
                    })
                  }
                  options={[
                    { value: 'raw_binary', label: 'Raw Binary (application/octet-stream)' },
                    { value: 'multipart_form', label: 'Multipart Form-Data' },
                    { value: 'json_base64', label: 'JSON + Base64' },
                  ]}
                />
              </Field>
              <Field label={localize('com_ui_tars_decrypt_resp_body_mode')}>
                <Dropdown
                  variant="field"
                  sameWidth
                  value={draft.response_config.body_mode}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      response_config: {
                        ...draft.response_config,
                        body_mode: v as 'raw_binary' | 'json_base64',
                      },
                    })
                  }
                  options={[
                    { value: 'raw_binary', label: 'Raw Binary' },
                    { value: 'json_base64', label: 'JSON Base64 Field' },
                  ]}
                />
              </Field>
            </div>

            {draft.request_config.body_mode === 'multipart_form' && (
              <Field label={localize('com_ui_tars_decrypt_file_field')}>
                <div className="font-mono">
                  <Input
                    spellCheck={false}
                    value={draft.request_config.multipart.file_field}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        request_config: {
                          ...draft.request_config,
                          multipart: {
                            ...draft.request_config.multipart,
                            file_field: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder="file"
                  />
                </div>
              </Field>
            )}

            {draft.request_config.body_mode === 'json_base64' && (
              <Field label={localize('com_ui_tars_decrypt_json_template')}>
                <div className="font-mono text-xs">
                  <Textarea
                    rows={5}
                    spellCheck={false}
                    value={draft.request_config.json_template}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        request_config: { ...draft.request_config, json_template: e.target.value },
                      })
                    }
                  />
                </div>
              </Field>
            )}

            {draft.response_config.body_mode === 'json_base64' && (
              <Field label={localize('com_ui_tars_decrypt_json_data_path')}>
                <div className="font-mono">
                  <Input
                    spellCheck={false}
                    value={draft.response_config.json_data_path}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        response_config: {
                          ...draft.response_config,
                          json_data_path: e.target.value,
                        },
                      })
                    }
                    placeholder="data.content"
                  />
                </div>
              </Field>
            )}

            <div className="border-border-light space-y-3 border-t pt-5">
              <div className="flex items-center justify-between gap-2">
                <Label>{localize('com_ui_tars_decrypt_headers')}</Label>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      request_config: {
                        ...draft.request_config,
                        headers: [...draft.request_config.headers, { name: '', value: '' }],
                      },
                    })
                  }
                >
                  <Plus className="icon-xs mr-1.5" />
                  {localize('com_ui_tars_decrypt_headers_add')}
                </Button>
              </div>
              {draft.request_config.headers.length > 0 && (
                <div className="text-text-secondary grid grid-cols-[1fr_1.5fr_2.25rem] gap-2.5 px-0.5 text-xs font-medium">
                  <span>{localize('com_ui_tars_decrypt_header_name')}</span>
                  <span>{localize('com_ui_tars_decrypt_header_value')}</span>
                  <span />
                </div>
              )}
              <div className="space-y-2.5">
                {draft.request_config.headers.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_1.5fr_2.25rem] items-center gap-2.5"
                  >
                    <div className="font-mono">
                      <Input
                        spellCheck={false}
                        value={row.name}
                        onChange={(e) => {
                          const next = [...draft.request_config.headers];
                          next[idx] = { ...row, name: e.target.value };
                          setDraft({
                            ...draft,
                            request_config: { ...draft.request_config, headers: next },
                          });
                        }}
                        placeholder="X-User"
                      />
                    </div>
                    <div className="font-mono">
                      <Input
                        spellCheck={false}
                        value={row.value}
                        onChange={(e) => {
                          const next = [...draft.request_config.headers];
                          next[idx] = { ...row, value: e.target.value };
                          setDraft({
                            ...draft,
                            request_config: { ...draft.request_config, headers: next },
                          });
                        }}
                        placeholder="{{TARS_DECRYPT_USER_ID}}"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={localize('com_ui_delete')}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          request_config: {
                            ...draft.request_config,
                            headers: draft.request_config.headers.filter((_, i) => i !== idx),
                          },
                        })
                      }
                      className="text-text-secondary hover:text-text-destructive flex items-center justify-center rounded-md p-1.5"
                    >
                      <Trash2 className="icon-sm" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={FlaskConical}
            title={localize('com_ui_tars_decrypt_card_test')}
            helpText={localize('com_ui_tars_decrypt_help_test')}
          >
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                onClick={() => healthMutation.mutate(draftToPayload(draft))}
                disabled={healthMutation.isLoading}
              >
                {healthMutation.isLoading && <Spinner className="icon-sm mr-1.5" />}
                {localize('com_ui_tars_decrypt_test_health')}
              </Button>
              <input
                ref={testFileInputRef}
                type="file"
                className="hidden"
                aria-hidden="true"
                onChange={handleTestFilePick}
              />
              <Button
                variant="outline"
                onClick={() => testFileInputRef.current?.click()}
                disabled={testFileMutation.isLoading}
              >
                {testFileMutation.isLoading ? (
                  <Spinner className="icon-sm mr-1.5" />
                ) : (
                  <FileUp className="icon-sm mr-1.5" />
                )}
                {localize('com_ui_tars_decrypt_test_file')}
              </Button>
            </div>

            {(healthResult || fileResult) && (
              <div className="grid gap-4 md:grid-cols-2">
                {healthResult && (
                  <div className="border-border-light bg-surface-secondary/40 space-y-2.5 rounded-xl border p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip
                        tone={healthResult.ok ? 'success' : 'error'}
                        leading={
                          healthResult.ok ? (
                            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                          )
                        }
                      >
                        {`HTTP ${healthResult.http_status}`}
                      </Chip>
                      <Chip
                        tone="neutral"
                        leading={<Timer className="size-3.5 shrink-0" aria-hidden="true" />}
                      >
                        {`${healthResult.duration_ms} ms`}
                      </Chip>
                      <Chip tone="neutral">{`TLS ${healthResult.tls_mode}`}</Chip>
                    </div>
                    {healthResult.body_preview && (
                      <pre className="bg-surface-primary border-border-light text-text-secondary overflow-x-auto rounded-lg border p-2.5 font-mono">
                        {healthResult.body_preview}
                      </pre>
                    )}
                  </div>
                )}

                {fileResult && (
                  <div className="border-border-light bg-surface-secondary/40 space-y-2.5 rounded-xl border p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip
                        tone={fileResult.ok ? 'success' : 'error'}
                        leading={
                          fileResult.ok ? (
                            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                          )
                        }
                      >
                        {fileResult.ok
                          ? localize('com_ui_tars_decrypt_test_status_ok')
                          : localize('com_ui_tars_decrypt_test_status_fail')}
                      </Chip>
                      <Chip tone="neutral">{`HTTP ${fileResult.http_status}`}</Chip>
                      <Chip
                        tone="neutral"
                        leading={<Timer className="size-3.5 shrink-0" aria-hidden="true" />}
                      >
                        {`${fileResult.duration_ms} ms`}
                      </Chip>
                    </div>
                    <dl className="grid gap-2 sm:grid-cols-2">
                      <div className="bg-surface-primary border-border-light rounded-lg border px-3 py-2">
                        <dt className="text-text-tertiary text-2xs">
                          {localize('com_ui_tars_decrypt_test_label_trigger')}
                        </dt>
                        <dd className="text-text-primary mt-0.5 truncate">
                          {fileResult.trigger_matched
                            ? (fileResult.trigger_reason ?? 'matched')
                            : localize('com_ui_tars_decrypt_test_trigger_none')}
                        </dd>
                      </div>
                      <div className="bg-surface-primary border-border-light rounded-lg border px-3 py-2">
                        <dt className="text-text-tertiary text-2xs">
                          {localize('com_ui_tars_decrypt_log_user')}
                        </dt>
                        <dd className="text-text-primary mt-0.5 truncate font-mono">
                          {fileResult.resolved_user_id || '—'}
                        </dd>
                      </div>
                      <div className="bg-surface-primary border-border-light rounded-lg border px-3 py-2">
                        <dt className="text-text-tertiary text-2xs">
                          {localize('com_ui_tars_decrypt_log_size')}
                        </dt>
                        <dd className="text-text-primary mt-0.5 font-mono tabular-nums">
                          {`${(fileResult.input_bytes ?? 0).toLocaleString()} B → ${(fileResult.output_bytes ?? 0).toLocaleString()} B`}
                        </dd>
                      </div>
                      <div className="bg-surface-primary border-border-light rounded-lg border px-3 py-2">
                        <dt className="text-text-tertiary text-2xs">
                          {localize('com_ui_tars_decrypt_test_label_format')}
                        </dt>
                        <dd className="text-text-primary mt-0.5 truncate font-mono">
                          {`${fileResult.detected_format_before} → ${fileResult.detected_format_after}`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </div>
            )}
          </SectionCard>

          <footer className="border-border-light bg-surface-primary/95 sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-sm backdrop-blur-sm">
            <p className="text-text-secondary flex min-w-0 items-center gap-1.5 text-sm">
              <Info className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {isDirty
                  ? localize('com_ui_tars_decrypt_unsaved_changes')
                  : localize('com_ui_tars_decrypt_all_saved')}
              </span>
            </p>
            <div className="flex shrink-0 items-center gap-2">
              {isDirty && savedDraft && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDraft(savedDraft)}
                  disabled={saveMutation.isLoading}
                >
                  <Undo2 className="size-4" aria-hidden="true" />
                  {localize('com_ui_tars_decrypt_revert')}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="submit"
                onClick={() => saveMutation.mutate(draftToPayload(draft))}
                disabled={saveMutation.isLoading || !isDirty}
              >
                {saveMutation.isLoading ? (
                  <Spinner className="size-4" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_save')}
              </Button>
            </div>
          </footer>
        </div>
      </TabsContent>
    </Tabs>
  );
}
