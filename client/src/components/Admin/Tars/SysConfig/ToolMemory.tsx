import { useEffect, useMemo, useRef, useState } from 'react';
import { ProviderId, resolveProviderId, TARS_TOOL_MEMORY_BOUNDS } from 'librechat-data-provider';
import {
  AlertTriangle,
  ChevronDown,
  CircleHelp,
  Clock,
  Cloud,
  Cpu,
  Gauge,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  SlidersHorizontal,
  Sparkles,
  User,
} from 'lucide-react';
import {
  Alert,
  Button,
  Chip,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  disclosureChevronVariants,
  Dropdown,
  getProviderIconDef,
  InfoHoverCard,
  Input,
  Label,
  ProviderIcon,
  Spinner,
  Switch,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsToolMemoryChatModelOption,
  TTarsToolMemoryEmbeddingOption,
  TTarsToolMemorySettings,
} from 'librechat-data-provider';
import type { ChipProps } from '@librechat/client';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  useTarsToolMemorySettingsQuery,
  useUpdateTarsToolMemorySettingsMutation,
} from '~/data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { fmtTimestamp } from '../Audit/Trace/time';
import ToolMemoryFlow from './ToolMemoryFlow';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Sentinel option value because `@librechat/client` `Dropdown` renders blank text for `''`. */
const SYSTEM_DEFAULT_MODEL = '__system_default__';

type NumericFieldKey =
  | 'tool_count_threshold'
  | 'max_initial_tools'
  | 'max_initial_schema_tokens'
  | 'recommend_timeout_ms'
  | 'load_all_after_searches';

/** Status indicator dot matching `Audit/Trace/Parts.tsx` (`Dot`): color reserved strictly for status. */
const DOT_TONES = {
  on: 'bg-status-success',
  off: 'bg-border-medium',
  warn: 'bg-status-warning',
  bad: 'bg-status-error',
} as const;

function StatusDot({ tone }: { tone: keyof typeof DOT_TONES }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-2 shrink-0 rounded-full', DOT_TONES[tone])}
    />
  );
}

/** Subtle inline `?` help icon matching `Audit/Trace/Parts.tsx` `HelpHint`. */
function HelpHint({ text, field }: { text: string; field: string }) {
  const localize = useLocalize();
  return (
    <InfoHoverCard text={text} label={localize('com_ui_tars_field_help', { field })}>
      <CircleHelp
        strokeWidth={1.75}
        className="text-text-tertiary/50 hover:text-text-secondary size-3.5 transition-colors"
        aria-hidden="true"
      />
    </InfoHoverCard>
  );
}

/** Label paired with an inline `?` help tooltip (`w-auto` overrides `Label`'s default `w-full`). */
function FieldHeading({
  id,
  htmlFor,
  label,
  help,
}: {
  id?: string;
  htmlFor?: string;
  label: string;
  help: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Label id={id} htmlFor={htmlFor} className="w-auto leading-snug">
        {label}
      </Label>
      <HelpHint text={help} field={label} />
    </div>
  );
}

/**
 * Form field block with consistent label-to-description proximity and bottom-aligned control,
 * so side-by-side grid inputs stay horizontally aligned even when descriptions wrap unevenly.
 */
function FieldGroup({
  id,
  htmlFor,
  label,
  help,
  description,
  children,
}: {
  id?: string;
  htmlFor?: string;
  label: string;
  help: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col justify-between gap-2.5">
      <div className="space-y-1">
        <FieldHeading id={id} htmlFor={htmlFor} label={label} help={help} />
        <p className="text-text-secondary text-xs leading-relaxed">{description}</p>
      </div>
      <div>{children}</div>
    </div>
  );
}

/** Section card aligned with `Audit/Trace/Parts.tsx` and `SystemSettings/Card.tsx`. */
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
  description: string;
  helpText: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-border-light rounded-xl border">
      <header className="border-border-light flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-text-primary flex items-center gap-2 text-base font-medium">
            <Icon className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
            <span>{title}</span>
            <HelpHint text={helpText} field={title} />
          </h2>
          <p className="text-text-secondary mt-1 text-xs leading-relaxed">{description}</p>
        </div>
        {actions != null && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </header>
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

function resolveWarmupChip(status: string): {
  tone: NonNullable<ChipProps['tone']>;
  dot: keyof typeof DOT_TONES;
  labelKey:
    | 'com_ui_tars_tool_memory_warmup_ready'
    | 'com_ui_tars_tool_memory_warmup_warming'
    | 'com_ui_tars_tool_memory_warmup_error'
    | 'com_ui_tars_tool_memory_warmup_idle';
} {
  if (status === 'ready') {
    return { tone: 'surface', dot: 'on', labelKey: 'com_ui_tars_tool_memory_warmup_ready' };
  }
  if (status === 'warming') {
    return { tone: 'warning', dot: 'warn', labelKey: 'com_ui_tars_tool_memory_warmup_warming' };
  }
  if (status === 'error') {
    return { tone: 'error', dot: 'bad', labelKey: 'com_ui_tars_tool_memory_warmup_error' };
  }
  return { tone: 'surface', dot: 'off', labelKey: 'com_ui_tars_tool_memory_warmup_idle' };
}

const LOCAL_CHAT_MODEL_TYPES = new Set(['LOCAL', 'OLLAMA', 'GEMMA', 'LLM']);

/** Explicit pwc_tars `model_profile.type` → LibreChat provider mark. */
const EXPLICIT_CHAT_PROVIDERS: Record<string, { provider: ProviderId; refineByModel?: boolean }> = {
  AZURE_OPENAI: { provider: ProviderId.azure },
  OPEN_AI: { provider: ProviderId.openai },
  OPENAI: { provider: ProviderId.openai },
  ANTHROPIC: { provider: ProviderId.anthropic },
  GOOGLE: { provider: ProviderId.google, refineByModel: true },
  GOOGLE_VERTEX: { provider: ProviderId.google, refineByModel: true },
  DEEPSEEK: { provider: ProviderId.deepseek },
  BEDROCK: { provider: ProviderId.bedrock },
  AWS_BEDROCK: { provider: ProviderId.bedrock },
};

type ResolvedModelIcon =
  | { kind: 'local' }
  | { kind: 'provider'; provider: ProviderId | null; model?: string }
  | { kind: 'cloud' };

function isLocalChatModel(model: TTarsToolMemoryChatModelOption): boolean {
  const normalized = (model.type ?? '').trim().toUpperCase();
  return LOCAL_CHAT_MODEL_TYPES.has(normalized) || normalized.startsWith('VLLM');
}

/**
 * Resolves the native LibreChat icon for a chat model option.
 * Local models stay on `Server` so on-prem vLLM deployments (e.g. Gemma or GPT-OSS) are never
 * mistaken for cloud APIs; `AZURE_OPENAI` omits `model` so `ProviderIcon` keeps the Azure mark
 * instead of rewriting `gpt-*` names to OpenAI.
 */
function resolveChatModelIcon(model: TTarsToolMemoryChatModelOption): ResolvedModelIcon {
  if (isLocalChatModel(model)) {
    return { kind: 'local' };
  }
  const normalized = (model.type ?? '').trim().toUpperCase();
  const explicit = EXPLICIT_CHAT_PROVIDERS[normalized];
  if (explicit) {
    return {
      kind: 'provider',
      provider: explicit.provider,
      model: explicit.refineByModel ? model.name : undefined,
    };
  }
  const providerFromType =
    normalized && normalized !== 'CLOUD' ? resolveProviderId(normalized) : null;
  if (providerFromType) {
    return { kind: 'provider', provider: providerFromType };
  }
  if (model.name && getProviderIconDef(null, model.name).label !== 'Custom') {
    return { kind: 'provider', provider: null, model: model.name };
  }
  return { kind: 'cloud' };
}

function resolveEmbeddingModelIcon(model: TTarsToolMemoryEmbeddingOption): ResolvedModelIcon {
  if (model.source === 'local') {
    return { kind: 'local' };
  }
  const provider = resolveProviderId(model.provider);
  if (provider) {
    return {
      kind: 'provider',
      provider,
      model: provider === ProviderId.google ? model.name : undefined,
    };
  }
  if (model.name && getProviderIconDef(null, model.name).label !== 'Custom') {
    return { kind: 'provider', provider: null, model: model.name };
  }
  return { kind: 'cloud' };
}

/** Icon-only model host/provider indicator using LibreChat's native `ProviderIcon` and Lucide icons. */
function ModelProviderIcon({ resolved }: { resolved: ResolvedModelIcon }) {
  const localize = useLocalize();
  if (resolved.kind === 'local') {
    const label = localize('com_ui_tars_tool_memory_source_local');
    return (
      <span
        role="img"
        className="inline-flex size-4 shrink-0 items-center justify-center"
        title={label}
        aria-label={label}
        data-source="local"
      >
        <Server className="text-text-secondary size-3.5 shrink-0" aria-hidden="true" />
      </span>
    );
  }
  if (resolved.kind === 'cloud') {
    const label = localize('com_ui_tars_tool_memory_source_cloud');
    return (
      <span
        role="img"
        className="inline-flex size-4 shrink-0 items-center justify-center"
        title={label}
        aria-label={label}
        data-source="cloud"
      >
        <Cloud className="text-text-secondary size-3.5 shrink-0" aria-hidden="true" />
      </span>
    );
  }
  const def = getProviderIconDef(resolved.provider, resolved.model);
  return (
    <span
      className="inline-flex size-4 shrink-0 items-center justify-center"
      title={def.label}
      data-source="cloud"
      data-provider={resolved.provider ?? def.label.toLowerCase()}
    >
      <ProviderIcon provider={resolved.provider} model={resolved.model} size={15} />
    </span>
  );
}

function EmbeddingMetaChips({ option }: { option: TTarsToolMemoryEmbeddingOption }) {
  const localize = useLocalize();
  const hasDims = option.embedding_dims != null;
  const missingKey = option.source === 'cloud' && !option.api_key_configured;
  if (!hasDims && !missingKey) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {hasDims && (
        <Chip
          tone="surface"
          shape="theme"
          leading={<Layers className="text-text-secondary size-3.5 shrink-0" aria-hidden="true" />}
        >
          {localize('com_ui_tars_tool_memory_dims_badge', { dims: String(option.embedding_dims) })}
        </Chip>
      )}
      {missingKey && (
        <Chip
          tone="error"
          shape="theme"
          leading={<AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />}
        >
          {localize('com_ui_tars_tool_memory_missing_api_key')}
        </Chip>
      )}
    </div>
  );
}

/**
 * Admin-only Tool Memory settings panel rendered under `/system-config` (系統參數設定).
 * Aligned with `Audit/Trace` (`執行明細`) visual restraint: neutral surfaces for metadata,
 * semantic status colors reserved strictly for warnings, errors, and vector warm-up state.
 */
export default function ToolMemorySettings() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const dropdownSearch = useTarsDropdownSearch();

  const { data, isLoading, isError, refetch } = useTarsToolMemorySettingsQuery();
  const [form, setForm] = useState<TTarsToolMemorySettings | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const lastSyncedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!data?.settings) {
      return;
    }
    const nextJson = JSON.stringify(data.settings);
    const prevSynced = lastSyncedRef.current;
    lastSyncedRef.current = nextJson;
    setForm((prev) => {
      if (prev == null || JSON.stringify(prev) === prevSynced) {
        return data.settings;
      }
      return prev;
    });
  }, [data?.settings]);

  const updateMutation = useUpdateTarsToolMemorySettingsMutation({
    onSuccess: (updated) => {
      if (updated?.settings) {
        lastSyncedRef.current = JSON.stringify(updated.settings);
        setForm(updated.settings);
      }
      showToast({
        message: localize('com_ui_tars_tool_memory_saved'),
        status: 'success',
      });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_tars_tool_memory_save_error'),
        status: 'error',
      });
    },
  });

  const embeddingById = useMemo(() => {
    const map = new Map<string, TTarsToolMemoryEmbeddingOption>();
    for (const item of data?.available_embedding_models ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [data?.available_embedding_models]);

  const embeddingOptions = useMemo(
    () =>
      (data?.available_embedding_models ?? []).map((item) => ({
        value: item.id,
        label: item.display_name,
        icon: <ModelProviderIcon resolved={resolveEmbeddingModelIcon(item)} />,
      })),
    [data?.available_embedding_models],
  );

  const selectedEmbedding = useMemo(
    () => (form ? embeddingById.get(form.embedding_model_profile_id) : undefined),
    [embeddingById, form],
  );

  const chatModelByName = useMemo(() => {
    const map = new Map<string, TTarsToolMemoryChatModelOption>();
    for (const item of data?.available_chat_models ?? []) {
      map.set(item.name, item);
    }
    return map;
  }, [data?.available_chat_models]);

  const chatModelOptions = useMemo(
    () => [
      {
        value: SYSTEM_DEFAULT_MODEL,
        label: localize('com_ui_tars_tool_memory_model_default'),
        icon: (
          <span className="inline-flex size-4 shrink-0 items-center justify-center">
            <Sparkles className="text-text-secondary size-3.5 shrink-0" aria-hidden="true" />
          </span>
        ),
      },
      ...(data?.available_chat_models ?? []).map((item) => ({
        value: item.name,
        label:
          Boolean(item.display_name) && item.display_name !== item.name
            ? `${item.display_name} (${item.name})`
            : item.name,
        icon: <ModelProviderIcon resolved={resolveChatModelIcon(item)} />,
      })),
    ],
    [data?.available_chat_models, localize],
  );

  const renderChatModelValue = (option: { value: string | number | null; label?: string }) => {
    const value = String(option.value ?? '');
    if (value === SYSTEM_DEFAULT_MODEL) {
      return (
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className="inline-flex size-4 shrink-0 items-center justify-center">
            <Sparkles className="text-text-secondary size-3.5 shrink-0" aria-hidden="true" />
          </span>
          <span className="truncate">{option.label}</span>
        </span>
      );
    }
    const item = chatModelByName.get(value);
    return (
      <span className="inline-flex min-w-0 items-center gap-2">
        {item != null && <ModelProviderIcon resolved={resolveChatModelIcon(item)} />}
        <span className="truncate">{option.label}</span>
      </span>
    );
  };

  const embeddingChanged = Boolean(
    form &&
      data?.settings &&
      form.embedding_model_profile_id !== data.settings.embedding_model_profile_id,
  );

  const validationError = useMemo(() => {
    if (!form) {
      return null;
    }
    const {
      toolCountThreshold,
      maxInitialTools,
      maxInitialSchemaTokens,
      recommendTimeoutMs,
      loadAllAfterSearches,
    } = TARS_TOOL_MEMORY_BOUNDS;

    if (
      !Number.isInteger(form.tool_count_threshold) ||
      form.tool_count_threshold < toolCountThreshold.min ||
      form.tool_count_threshold > toolCountThreshold.max
    ) {
      return localize('com_ui_tars_tool_memory_err_threshold');
    }
    if (
      !Number.isInteger(form.max_initial_tools) ||
      form.max_initial_tools < maxInitialTools.min ||
      form.max_initial_tools > maxInitialTools.max
    ) {
      return localize('com_ui_tars_tool_memory_err_max_tools');
    }
    if (form.max_initial_tools >= form.tool_count_threshold) {
      return localize('com_ui_tars_tool_memory_err_max_lt_threshold');
    }
    if (
      !Number.isInteger(form.max_initial_schema_tokens) ||
      form.max_initial_schema_tokens < maxInitialSchemaTokens.min ||
      form.max_initial_schema_tokens > maxInitialSchemaTokens.max
    ) {
      return localize('com_ui_tars_tool_memory_err_schema_tokens');
    }
    if (
      !Number.isInteger(form.recommend_timeout_ms) ||
      form.recommend_timeout_ms < recommendTimeoutMs.min ||
      form.recommend_timeout_ms > recommendTimeoutMs.max
    ) {
      return localize('com_ui_tars_tool_memory_err_timeout');
    }
    if (
      !Number.isInteger(form.load_all_after_searches) ||
      form.load_all_after_searches < loadAllAfterSearches.min ||
      form.load_all_after_searches > loadAllAfterSearches.max
    ) {
      return localize('com_ui_tars_tool_memory_err_load_all');
    }
    // Mirror backend kill-switch rule: only block on a missing cloud API key when enabling
    // Tool Memory or actively switching to that embedding profile.
    if (
      (form.enabled || embeddingChanged) &&
      selectedEmbedding &&
      selectedEmbedding.source === 'cloud' &&
      !selectedEmbedding.api_key_configured
    ) {
      return localize('com_ui_tars_tool_memory_err_missing_api_key');
    }
    return null;
  }, [embeddingChanged, form, localize, selectedEmbedding]);

  const isDirty = useMemo(() => {
    if (!form || !data?.settings) {
      return false;
    }
    return JSON.stringify(form) !== JSON.stringify(data.settings);
  }, [form, data?.settings]);

  const setNumericField = (key: NumericFieldKey, raw: string) => {
    const parsed = raw.trim() === '' ? Number.NaN : Number(raw);
    setForm((prev) => (prev ? { ...prev, [key]: parsed } : prev));
  };

  const handleResetDefaults = () => {
    if (data?.defaults) {
      setForm({ ...data.defaults });
    }
  };

  const handleSave = () => {
    if (!form || validationError != null) {
      return;
    }
    updateMutation.mutate(form);
  };

  if (isLoading || (form == null && data?.settings != null)) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (isError || !data || !form) {
    return (
      <div className="border-border-light flex flex-col items-center justify-center gap-3 rounded-xl border p-8 text-center">
        <p className="text-text-secondary text-sm">
          {localize('com_ui_tars_tool_memory_load_error')}
        </p>
        <Button type="button" variant="outline" onClick={() => refetch()}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  }

  const warmupChip = resolveWarmupChip(data.embedding_warmup?.status ?? 'not_started');
  const hasUpdateMeta = Boolean(data.updated_at || data.updated_name);

  return (
    <div className="space-y-5 pb-6">
      <p className="text-text-secondary max-w-4xl text-sm leading-relaxed">
        {localize('com_ui_tars_tool_memory_intro')}
      </p>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="order-2 min-w-0 space-y-5 xl:order-1">
          {/* Section 1: Rollout switches and vector warm-up status */}
          <SectionCard
            icon={SlidersHorizontal}
            title={localize('com_ui_tars_tool_memory_section_mode')}
            description={localize('com_ui_tars_tool_memory_section_mode_desc')}
            helpText={localize('com_ui_tars_tool_memory_section_mode_help')}
            actions={
              <div className="inline-flex items-center gap-1.5">
                <Chip
                  tone={warmupChip.tone}
                  shape="theme"
                  leading={<StatusDot tone={warmupChip.dot} />}
                >
                  {localize(warmupChip.labelKey)}
                </Chip>
                <HelpHint
                  text={localize('com_ui_tars_tool_memory_warmup_help')}
                  field={localize('com_ui_tars_tool_memory_warmup_label')}
                />
              </div>
            }
          >
            <div className="flex items-center justify-between gap-6">
              <div className="min-w-0 flex-1 space-y-1">
                <FieldHeading
                  htmlFor="tool-memory-enabled"
                  label={localize('com_ui_tars_tool_memory_enabled')}
                  help={localize('com_ui_tars_tool_memory_enabled_help')}
                />
                <p className="text-text-secondary text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_enabled_desc')}
                </p>
              </div>
              <Switch
                id="tool-memory-enabled"
                aria-label={localize('com_ui_tars_tool_memory_enabled')}
                checked={form.enabled}
                onCheckedChange={(checked) =>
                  setForm((prev) => (prev ? { ...prev, enabled: checked } : prev))
                }
              />
            </div>

            <div
              className={cn(
                'border-border-light flex items-center justify-between gap-6 border-t pt-5 transition-opacity',
                !form.enabled && 'opacity-50',
              )}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <FieldHeading
                  htmlFor="tool-memory-shadow"
                  label={localize('com_ui_tars_tool_memory_shadow_mode')}
                  help={localize('com_ui_tars_tool_memory_shadow_mode_help')}
                />
                <p className="text-text-secondary text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_shadow_mode_desc')}
                </p>
              </div>
              <Switch
                id="tool-memory-shadow"
                aria-label={localize('com_ui_tars_tool_memory_shadow_mode')}
                checked={form.shadow_mode}
                disabled={!form.enabled}
                onCheckedChange={(checked) =>
                  setForm((prev) => (prev ? { ...prev, shadow_mode: checked } : prev))
                }
              />
            </div>
          </SectionCard>

          {/* Section 2: Model selections */}
          <SectionCard
            icon={Cpu}
            title={localize('com_ui_tars_tool_memory_section_models')}
            description={localize('com_ui_tars_tool_memory_section_models_desc')}
            helpText={localize('com_ui_tars_tool_memory_section_models_help')}
          >
            <div className="space-y-2.5">
              <div className="space-y-1">
                <FieldHeading
                  id="tool-memory-embedding-label"
                  label={localize('com_ui_tars_tool_memory_embedding_model')}
                  help={localize('com_ui_tars_tool_memory_embedding_model_help')}
                />
                <p className="text-text-secondary text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_embedding_model_desc')}
                </p>
              </div>
              <div>
                <Dropdown
                  {...dropdownSearch}
                  value={form.embedding_model_profile_id}
                  onChange={(value) =>
                    setForm((prev) =>
                      prev ? { ...prev, embedding_model_profile_id: value } : prev,
                    )
                  }
                  options={embeddingOptions}
                  renderValue={(option) => {
                    const item = embeddingById.get(String(option.value));
                    return (
                      <span className="inline-flex min-w-0 items-center gap-2">
                        {item != null && (
                          <ModelProviderIcon resolved={resolveEmbeddingModelIcon(item)} />
                        )}
                        <span className="truncate">{option.label}</span>
                      </span>
                    );
                  }}
                  aria-labelledby="tool-memory-embedding-label"
                  variant="field"
                  className="w-full"
                />
                {selectedEmbedding != null && <EmbeddingMetaChips option={selectedEmbedding} />}
                {embeddingChanged && (
                  <Alert
                    variant="neutral"
                    role="status"
                    icon={<RefreshCw className="size-4" aria-hidden="true" />}
                    className="mt-3"
                  >
                    {localize('com_ui_tars_tool_memory_embedding_switch_notice')}
                  </Alert>
                )}
              </div>
            </div>

            <div className="border-border-light grid grid-cols-1 gap-x-6 gap-y-5 border-t pt-5 md:grid-cols-2">
              <FieldGroup
                id="tool-memory-router-label"
                label={localize('com_ui_tars_tool_memory_router_model')}
                help={localize('com_ui_tars_tool_memory_router_model_help')}
                description={localize('com_ui_tars_tool_memory_router_model_desc')}
              >
                <Dropdown
                  {...dropdownSearch}
                  value={form.router_model_name || SYSTEM_DEFAULT_MODEL}
                  onChange={(value) =>
                    setForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            router_model_name: value === SYSTEM_DEFAULT_MODEL ? '' : value,
                          }
                        : prev,
                    )
                  }
                  options={chatModelOptions}
                  renderValue={renderChatModelValue}
                  aria-labelledby="tool-memory-router-label"
                  variant="field"
                  className="w-full"
                />
              </FieldGroup>

              <FieldGroup
                id="tool-memory-distiller-label"
                label={localize('com_ui_tars_tool_memory_distiller_model')}
                help={localize('com_ui_tars_tool_memory_distiller_model_help')}
                description={localize('com_ui_tars_tool_memory_distiller_model_desc')}
              >
                <Dropdown
                  {...dropdownSearch}
                  value={form.distiller_model_name || SYSTEM_DEFAULT_MODEL}
                  onChange={(value) =>
                    setForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            distiller_model_name: value === SYSTEM_DEFAULT_MODEL ? '' : value,
                          }
                        : prev,
                    )
                  }
                  options={chatModelOptions}
                  renderValue={renderChatModelValue}
                  aria-labelledby="tool-memory-distiller-label"
                  variant="field"
                  className="w-full"
                />
              </FieldGroup>
            </div>
          </SectionCard>

          {/* Section 3: Advanced thresholds and budgets (collapsed by default) */}
          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen} asChild>
            <section className="border-border-light rounded-xl border">
              <header
                className={cn(
                  'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4',
                  advancedOpen && 'border-border-light border-b',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-text-primary flex items-center gap-2 text-base font-medium">
                      <Gauge className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
                      <span>{localize('com_ui_tars_tool_memory_section_budgets')}</span>
                    </h2>
                    <Chip tone="surface" shape="theme">
                      {localize('com_ui_tars_tool_memory_advanced_badge')}
                    </Chip>
                    <HelpHint
                      text={localize('com_ui_tars_tool_memory_section_budgets_help')}
                      field={localize('com_ui_tars_tool_memory_section_budgets')}
                    />
                  </div>
                  <p className="text-text-secondary mt-1 text-xs leading-relaxed">
                    {localize('com_ui_tars_tool_memory_section_budgets_desc')}
                  </p>
                </div>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="quiet" size="sm" className="shrink-0">
                    <span>
                      {localize(
                        advancedOpen
                          ? 'com_ui_tars_tool_memory_advanced_collapse'
                          : 'com_ui_tars_tool_memory_advanced_expand',
                      )}
                    </span>
                    <ChevronDown
                      className={disclosureChevronVariants({
                        expanded: advancedOpen,
                        className: 'ms-1 size-4 shrink-0',
                      })}
                      aria-hidden="true"
                    />
                  </Button>
                </CollapsibleTrigger>
              </header>
              <CollapsibleContent motion="height">
                <div className="grid grid-cols-1 gap-x-6 gap-y-5 p-5 md:grid-cols-2">
                  <FieldGroup
                    htmlFor="tool-memory-threshold"
                    label={localize('com_ui_tars_tool_memory_threshold')}
                    help={localize('com_ui_tars_tool_memory_threshold_help')}
                    description={localize('com_ui_tars_tool_memory_threshold_desc')}
                  >
                    <Input
                      id="tool-memory-threshold"
                      type="number"
                      min={TARS_TOOL_MEMORY_BOUNDS.toolCountThreshold.min}
                      max={TARS_TOOL_MEMORY_BOUNDS.toolCountThreshold.max}
                      value={
                        Number.isFinite(form.tool_count_threshold) ? form.tool_count_threshold : ''
                      }
                      onChange={(e) => setNumericField('tool_count_threshold', e.target.value)}
                    />
                  </FieldGroup>

                  <FieldGroup
                    htmlFor="tool-memory-max-tools"
                    label={localize('com_ui_tars_tool_memory_max_tools')}
                    help={localize('com_ui_tars_tool_memory_max_tools_help')}
                    description={localize('com_ui_tars_tool_memory_max_tools_desc')}
                  >
                    <Input
                      id="tool-memory-max-tools"
                      type="number"
                      min={TARS_TOOL_MEMORY_BOUNDS.maxInitialTools.min}
                      max={TARS_TOOL_MEMORY_BOUNDS.maxInitialTools.max}
                      value={Number.isFinite(form.max_initial_tools) ? form.max_initial_tools : ''}
                      onChange={(e) => setNumericField('max_initial_tools', e.target.value)}
                    />
                  </FieldGroup>

                  <FieldGroup
                    htmlFor="tool-memory-schema-tokens"
                    label={localize('com_ui_tars_tool_memory_schema_tokens')}
                    help={localize('com_ui_tars_tool_memory_schema_tokens_help')}
                    description={localize('com_ui_tars_tool_memory_schema_tokens_desc')}
                  >
                    <Input
                      id="tool-memory-schema-tokens"
                      type="number"
                      min={TARS_TOOL_MEMORY_BOUNDS.maxInitialSchemaTokens.min}
                      max={TARS_TOOL_MEMORY_BOUNDS.maxInitialSchemaTokens.max}
                      value={
                        Number.isFinite(form.max_initial_schema_tokens)
                          ? form.max_initial_schema_tokens
                          : ''
                      }
                      onChange={(e) => setNumericField('max_initial_schema_tokens', e.target.value)}
                    />
                  </FieldGroup>

                  <FieldGroup
                    htmlFor="tool-memory-timeout"
                    label={localize('com_ui_tars_tool_memory_timeout')}
                    help={localize('com_ui_tars_tool_memory_timeout_help')}
                    description={localize('com_ui_tars_tool_memory_timeout_desc')}
                  >
                    <Input
                      id="tool-memory-timeout"
                      type="number"
                      min={TARS_TOOL_MEMORY_BOUNDS.recommendTimeoutMs.min}
                      max={TARS_TOOL_MEMORY_BOUNDS.recommendTimeoutMs.max}
                      value={
                        Number.isFinite(form.recommend_timeout_ms) ? form.recommend_timeout_ms : ''
                      }
                      onChange={(e) => setNumericField('recommend_timeout_ms', e.target.value)}
                    />
                  </FieldGroup>

                  <FieldGroup
                    htmlFor="tool-memory-load-all"
                    label={localize('com_ui_tars_tool_memory_load_all')}
                    help={localize('com_ui_tars_tool_memory_load_all_help')}
                    description={localize('com_ui_tars_tool_memory_load_all_desc')}
                  >
                    <Input
                      id="tool-memory-load-all"
                      type="number"
                      min={TARS_TOOL_MEMORY_BOUNDS.loadAllAfterSearches.min}
                      max={TARS_TOOL_MEMORY_BOUNDS.loadAllAfterSearches.max}
                      value={
                        Number.isFinite(form.load_all_after_searches)
                          ? form.load_all_after_searches
                          : ''
                      }
                      onChange={(e) => setNumericField('load_all_after_searches', e.target.value)}
                    />
                  </FieldGroup>
                </div>
              </CollapsibleContent>
            </section>
          </Collapsible>

          {validationError != null && <Alert variant="error">{validationError}</Alert>}

          <footer className="border-border-light bg-surface-secondary/40 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border px-5 py-3.5">
            <div className="min-w-0">
              {hasUpdateMeta ? (
                <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                  {data.updated_at && (
                    <div className="inline-flex min-w-0 items-center gap-1.5">
                      <dt className="text-text-secondary inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                        <Clock
                          className="text-text-tertiary size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{localize('com_ui_tars_tool_memory_last_updated_label')}</span>
                      </dt>
                      <dd className="text-text-primary tabular-nums">
                        {fmtTimestamp(data.updated_at)}
                      </dd>
                    </div>
                  )}
                  {data.updated_name && (
                    <div className="inline-flex min-w-0 items-center gap-1.5">
                      <dt className="text-text-secondary inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                        <User className="text-text-tertiary size-3.5 shrink-0" aria-hidden="true" />
                        <span>{localize('com_ui_tars_tool_memory_updated_by_label')}</span>
                      </dt>
                      <dd className="text-text-primary truncate font-medium">
                        {data.updated_name}
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <span className="text-text-tertiary inline-flex items-center gap-1.5 text-xs">
                  <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{localize('com_ui_tars_tool_memory_never_updated')}</span>
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={handleResetDefaults}
                disabled={updateMutation.isLoading || !data.defaults}
              >
                <RotateCcw className="me-1.5 size-4" aria-hidden="true" />
                {localize('com_ui_tars_tool_memory_reset_defaults')}
              </Button>
              <Button
                type="button"
                variant="submit"
                onClick={handleSave}
                disabled={!isDirty || validationError != null || updateMutation.isLoading}
              >
                {updateMutation.isLoading ? (
                  <Spinner className="me-1.5 size-4" />
                ) : (
                  <Save className="me-1.5 size-4" aria-hidden="true" />
                )}
                {localize('com_ui_save')}
              </Button>
            </div>
          </footer>
        </div>

        <ToolMemoryFlow form={form} />
      </div>
    </div>
  );
}
