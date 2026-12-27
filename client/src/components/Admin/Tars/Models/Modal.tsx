import { useMemo, useState } from 'react';
import {
  Input,
  Label,
  Button,
  Switch,
  Spinner,
  Dropdown,
  Textarea,
  OGDialog,
  OGDialogTemplate,
} from '@librechat/client';
import {
  isTarsModelType,
  TARS_MODEL_TYPES,
  isTarsModelEndpoint,
  TARS_MODEL_DISPLAY_NAME_MAX,
} from 'librechat-data-provider';
import type {
  TTarsModelType,
  TTarsModelProfile,
  TTarsCloudTypeRules,
  TTarsModelProfileInput,
} from 'librechat-data-provider';
import type { ClipboardEvent } from 'react';
import type { TranslationKeys } from '~/hooks';
import {
  useTarsCloudTypeRulesQuery,
  useCreateTarsModelProfileMutation,
  useUpdateTarsModelProfileMutation,
} from '~/data-provider';
import {
  formatConfig,
  isValidConfig,
  joinDescription,
  isProfileEnabled,
  splitDescription,
  defaultBlockedReason,
} from './helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import FieldLabel from '~/components/Tars/FieldLabel';
import useFeedback from './useFeedback';
import { useLocalize } from '~/hooks';

/** `Dropdown` shows an empty trigger for '', so "nothing chosen" needs a real option value. */
const NO_SOURCE = 'none';
const NO_TYPE = 'none';
const NO_KEY = 'none';

/**
 * Only local models expose their config here; every other type's config is maintained in
 * the database, so the form hides it and a save leaves the stored value untouched.
 */
const CONFIG_EDITABLE_TYPE: TTarsModelType = 'VLLM';

const TYPE_LABELS: Record<TTarsModelType, TranslationKeys> = {
  CLOUD: 'com_ui_tars_models_type_cloud',
  VLLM: 'com_ui_tars_models_type_vllm',
  GOOGLE_VERTEX: 'com_ui_tars_models_type_google_vertex',
  AZURE_OPENAI: 'com_ui_tars_models_type_azure_openai',
};

type FormState = {
  name: string;
  /** Shown instead of the name on screen; blank leaves the name showing. */
  displayName: string;
  type: string;
  version: string;
  endpoint: string;
  apiVersion: string;
  descriptionZh: string;
  descriptionEn: string;
  config: string;
  isDefault: boolean;
  /** Create only, cloud types: the `sys_config` key the model's API key lives under. */
  sysConfigKey: string;
  /** Create only: a value to store under that key; blank keeps what is stored. */
  apiKeyValue: string;
};

type FieldErrors = Partial<
  Record<'name' | 'type' | 'endpoint' | 'config' | 'sysConfigKey' | 'apiKeyValue', TranslationKeys>
>;

/**
 * The `sys_config` keys a cloud type may use: a provider-specific type maps to one key,
 * the generic `CLOUD` type to all of them. Empty for local types or while the rules are
 * not loaded.
 */
const candidateKeysFor = (type: string, rules?: TTarsCloudTypeRules): string[] => {
  const upper = type.trim().toUpperCase();
  if (!rules || !rules.cloud_types.includes(upper)) {
    return [];
  }
  const single = rules.type_to_key[upper];
  return single ? [single] : rules.all_keys;
};

const toFormState = (profile?: TTarsModelProfile): FormState => {
  const description = splitDescription(profile?.description);
  return {
    name: profile?.name ?? '',
    displayName: profile?.display_name ?? '',
    type: profile?.type ?? '',
    version: profile?.version ?? '',
    endpoint: profile?.endpoint ?? '',
    apiVersion: profile?.api_version ?? '',
    descriptionZh: description.zh,
    descriptionEn: description.en,
    config: formatConfig(profile?.config ?? ''),
    isDefault: profile?.is_default === true,
    sysConfigKey: '',
    apiKeyValue: '',
  };
};

/** The fields saved as typed; the description and the default mark are handled on their own. */
const toFields = (state: FormState) => ({
  name: state.name.trim(),
  displayName: state.displayName.trim(),
  type: state.type.trim(),
  version: state.version.trim(),
  endpoint: state.endpoint.trim(),
  apiVersion: state.apiVersion.trim(),
  config: state.config.trim(),
});

function FieldError({ messageKey }: { messageKey?: TranslationKeys }) {
  const localize = useLocalize();
  if (!messageKey) {
    return null;
  }
  return <p className="text-text-destructive mt-1 text-xs">{localize(messageKey)}</p>;
}

export default function ModelProfileModal({
  profile,
  profiles,
  assigned = false,
  unavailable = false,
  onOpenChange,
}: {
  /** Absent when creating. */
  profile?: TTarsModelProfile;
  /** Every profile, for the copy source and the duplicate-name check. */
  profiles: TTarsModelProfile[];
  /** Whether the model is assigned to anyone in particular, which rules it out as the default. */
  assigned?: boolean;
  /** Whether the chat cannot use the model right now, which is worth knowing before making it the default. */
  unavailable?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { notifySuccess, notifyError } = useFeedback();
  const isEdit = profile != null;
  const initial = useMemo(() => toFormState(profile), [profile]);

  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [copySource, setCopySource] = useState(NO_SOURCE);
  const [endpointSource, setEndpointSource] = useState(NO_SOURCE);
  /** Hosts the help tooltips, which the form's own scroll area would otherwise cut off. */
  const [dialogElement, setDialogElement] = useState<HTMLDivElement | null>(null);
  const showConfig = form.type === CONFIG_EDITABLE_TYPE;

  /**
   * pwc_tars refuses a cloud model created without the `sys_config` key its API key is
   * read from, so the create form asks for it. An existing model keeps its key: the
   * rules are not needed when editing.
   */
  const rulesQuery = useTarsCloudTypeRulesQuery({ enabled: !isEdit });
  const cloudRules = isEdit ? undefined : rulesQuery.data;
  const candidateKeys = useMemo(
    () => (isEdit ? [] : candidateKeysFor(form.type, cloudRules)),
    [isEdit, form.type, cloudRules],
  );
  const isCloudType =
    !isEdit &&
    cloudRules != null &&
    cloudRules.cloud_types.includes(form.type.trim().toUpperCase());
  /** A single candidate is the key; several leave the choice to the admin. */
  const effectiveKey = candidateKeys.length === 1 ? candidateKeys[0] : form.sysConfigKey;
  const keyConfigured = effectiveKey !== '' && cloudRules?.key_status[effectiveKey] === true;
  /** Without the rules a cloud type cannot be told apart or given its key, so it waits. */
  const awaitingRules =
    !isEdit && cloudRules == null && form.type !== '' && form.type !== CONFIG_EDITABLE_TYPE;

  const createMutation = useCreateTarsModelProfileMutation({
    onSuccess: () => {
      notifySuccess(localize('com_ui_tars_models_created'));
      onOpenChange(false);
    },
    onError: notifyError,
  });
  const updateMutation = useUpdateTarsModelProfileMutation({
    onSuccess: ({ sync }) => {
      notifySuccess(localize('com_ui_tars_models_updated'), sync);
      onOpenChange(false);
    },
    onError: notifyError,
  });
  const isSaving = createMutation.isLoading || updateMutation.isLoading;

  const blockedReason = defaultBlockedReason({
    enabled: profile == null || isProfileEnabled(profile),
    assigned,
    config: form.config,
  });
  /** The model that loses the mark when this one takes it. */
  const replacedDefault = profiles.find((item) => item.is_default && item.id !== profile?.id);

  const sourceOptions = useMemo(
    () => [
      { value: NO_SOURCE, label: localize('com_ui_tars_models_copy_none') },
      ...profiles.map((item) => ({ value: item.id, label: item.name })),
    ],
    [profiles, localize],
  );

  const endpointSourceOptions = useMemo(
    () => [
      { value: NO_SOURCE, label: localize('com_ui_tars_models_endpoint_copy_none') },
      ...profiles
        .filter((item) => item.endpoint?.trim())
        .map((item) => ({ value: item.id, label: item.name })),
    ],
    [profiles, localize],
  );

  /** A row still carrying a pre-normalisation type keeps it on offer until another is picked. */
  const typeOptions = useMemo(() => {
    const legacy = initial.type.trim();
    return [
      ...(form.type ? [] : [{ value: NO_TYPE, label: localize('com_ui_tars_models_type_select') }]),
      ...TARS_MODEL_TYPES.map((type) => ({ value: type, label: localize(TYPE_LABELS[type]) })),
      ...(legacy && !isTarsModelType(legacy)
        ? [{ value: legacy, label: localize('com_ui_tars_models_type_legacy', { type: legacy }) }]
        : []),
    ];
  }, [form.type, initial.type, localize]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key in errors) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  /** A new type gets a fresh key choice: the old one may not be valid for it. */
  const handleTypeChange = (value: string) => {
    setForm((prev) => ({
      ...prev,
      type: value === NO_TYPE ? '' : value,
      sysConfigKey: '',
      apiKeyValue: '',
    }));
    setErrors((prev) => ({
      ...prev,
      type: undefined,
      sysConfigKey: undefined,
      apiKeyValue: undefined,
    }));
  };

  const keyOptions = useMemo(
    () => [
      ...(form.sysConfigKey
        ? []
        : [{ value: NO_KEY, label: localize('com_ui_tars_models_api_key_select') }]),
      ...candidateKeys.map((key) => ({
        value: key,
        label: `${cloudRules?.key_labels[key] ?? key} — ${localize(
          cloudRules?.key_status[key] === true
            ? 'com_ui_tars_models_api_key_configured'
            : 'com_ui_tars_models_api_key_not_configured',
        )}`,
      })),
    ],
    [candidateKeys, cloudRules, form.sysConfigKey, localize],
  );

  /** Settings come across as-is; type and endpoint only fill fields still left blank. */
  const handleCopy = (sourceId: string) => {
    setCopySource(sourceId);
    const source = profiles.find((item) => item.id === sourceId);
    if (!source) {
      return;
    }
    const copiedType = isTarsModelType(source.type) ? source.type : '';
    setForm((prev) => ({
      ...prev,
      config: formatConfig(source.config ?? ''),
      apiVersion: source.api_version ?? '',
      type: prev.type || copiedType,
      endpoint: prev.endpoint.trim() ? prev.endpoint : (source.endpoint ?? ''),
    }));
    setErrors({});
  };

  const handleEndpointCopy = (sourceId: string) => {
    setEndpointSource(sourceId);
    const source = profiles.find((item) => item.id === sourceId);
    setForm((prev) => ({ ...prev, endpoint: source?.endpoint ?? '' }));
    setErrors((prev) => ({ ...prev, endpoint: undefined }));
  };

  const handleEndpointBlur = () => {
    if (form.endpoint.trim() && !isTarsModelEndpoint(form.endpoint)) {
      setErrors((prev) => ({ ...prev, endpoint: 'com_ui_tars_models_endpoint_invalid' }));
    }
  };

  /**
   * A config pasted as one JSON line is laid out with indentation right away so
   * its keys can be read; anything that is not yet a whole JSON object pastes
   * as typed.
   */
  const handleConfigPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart, selectionEnd } = event.currentTarget;
    const next =
      value.slice(0, selectionStart) +
      event.clipboardData.getData('text') +
      value.slice(selectionEnd);
    if (!next.trim() || !isValidConfig(next)) {
      return;
    }
    event.preventDefault();
    update('config', formatConfig(next));
  };

  const handleConfigBlur = () => {
    if (!isValidConfig(form.config)) {
      setErrors((prev) => ({ ...prev, config: 'com_ui_tars_models_config_invalid' }));
      return;
    }
    update('config', formatConfig(form.config));
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const name = form.name.trim();
    if (!name) {
      next.name = 'com_ui_tars_models_required';
    } else if (
      name.toLowerCase() !== (profile?.name ?? '').trim().toLowerCase() &&
      profiles.some((item) => item.name.trim().toLowerCase() === name.toLowerCase())
    ) {
      next.name = 'com_ui_tars_models_name_taken';
    }
    if (!form.type.trim()) {
      next.type = 'com_ui_tars_models_required';
    }
    if (!form.endpoint.trim()) {
      next.endpoint = 'com_ui_tars_models_required';
    } else if (!isTarsModelEndpoint(form.endpoint)) {
      next.endpoint = 'com_ui_tars_models_endpoint_invalid';
    }
    if (showConfig && !isValidConfig(form.config)) {
      next.config = 'com_ui_tars_models_config_invalid';
    }
    if (isCloudType) {
      if (!effectiveKey) {
        next.sysConfigKey = 'com_ui_tars_models_api_key_select_required';
      } else if (!keyConfigured && !form.apiKeyValue.trim()) {
        next.apiKeyValue = 'com_ui_tars_models_api_key_required';
      }
    }
    return next;
  };

  const handleSave = () => {
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    const { config, ...rest } = toFields(form);
    const fields: Partial<ReturnType<typeof toFields>> = showConfig ? { ...rest, config } : rest;
    const description = joinDescription(
      profile?.description,
      form.descriptionZh,
      form.descriptionEn,
    );
    if (!isEdit) {
      createMutation.mutate({
        ...fields,
        description,
        ...(form.isDefault ? { isDefault: true } : {}),
        ...(isCloudType
          ? { sysConfigKey: effectiveKey, apiKeyValue: form.apiKeyValue.trim() }
          : {}),
      });
      return;
    }

    /**
     * Only what changed is sent: pwc_tars keeps omitted fields, so an untouched
     * legacy plain-text description is not rewritten as JSON and an untouched
     * config keeps its stored formatting.
     */
    const baseline = toFields(initial);
    const changes: TTarsModelProfileInput = {};
    for (const key of Object.keys(fields) as Array<keyof typeof baseline>) {
      if (fields[key] !== baseline[key]) {
        changes[key] = fields[key];
      }
    }
    if (
      form.descriptionZh !== initial.descriptionZh ||
      form.descriptionEn !== initial.descriptionEn
    ) {
      changes.description = description;
    }
    if (form.isDefault !== initial.isDefault) {
      changes.isDefault = form.isDefault;
    }
    if (Object.keys(changes).length === 0) {
      onOpenChange(false);
      return;
    }
    updateMutation.mutate({ id: profile.id, data: changes });
  };

  const renamed = isEdit && form.name.trim() !== '' && form.name.trim() !== profile.name;

  return (
    <OGDialog open={true} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        ref={setDialogElement}
        title={isEdit ? localize('com_ui_tars_models_edit') : localize('com_ui_tars_models_add')}
        showCloseButton={true}
        className="w-11/12 md:max-w-3xl"
        main={
          <div className="max-h-[65vh] space-y-4 overflow-y-auto px-1">
            {isEdit && (
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_models_id')}:{' '}
                <span className="font-mono break-all select-all">{profile.id}</span>
              </p>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <FieldLabel
                  htmlFor="tars-model-name"
                  label={localize('com_ui_tars_models_name')}
                  help={localize('com_ui_tars_models_name_help')}
                  required={true}
                  portalElement={dialogElement}
                />
                <Input
                  id="tars-model-name"
                  className="placeholder:text-text-muted mt-1"
                  value={form.name}
                  autoComplete="off"
                  aria-invalid={errors.name != null}
                  placeholder={localize('com_ui_tars_models_name_placeholder')}
                  onChange={(e) => update('name', e.target.value)}
                />
                <FieldError messageKey={errors.name} />
                {renamed && errors.name == null && (
                  <p className="text-text-secondary mt-1 text-xs">
                    {localize('com_ui_tars_models_rename_hint')}
                  </p>
                )}
              </div>
              <div>
                <FieldLabel
                  htmlFor="tars-model-display-name"
                  label={localize('com_ui_tars_models_display_name')}
                  help={localize('com_ui_tars_models_display_name_help')}
                  portalElement={dialogElement}
                />
                <Input
                  id="tars-model-display-name"
                  className="placeholder:text-text-muted mt-1"
                  value={form.displayName}
                  autoComplete="off"
                  maxLength={TARS_MODEL_DISPLAY_NAME_MAX}
                  placeholder={form.name.trim() || localize('com_ui_tars_models_name_placeholder')}
                  onChange={(e) => update('displayName', e.target.value)}
                />
              </div>
              <div>
                <Label id="tars-model-type-label">
                  {localize('com_ui_tars_models_type')}
                  <span className="text-status-error-strong"> *</span>
                </Label>
                <Dropdown
                  {...dropdownSearch}
                  value={form.type || NO_TYPE}
                  options={typeOptions}
                  onChange={handleTypeChange}
                  variant="field"
                  aria-labelledby="tars-model-type-label"
                  className="mt-1"
                />
                <FieldError messageKey={errors.type} />
              </div>
              <div>
                <Label htmlFor="tars-model-version">{localize('com_ui_tars_models_version')}</Label>
                <Input
                  id="tars-model-version"
                  className="placeholder:text-text-muted mt-1"
                  value={form.version}
                  autoComplete="off"
                  placeholder={localize('com_ui_tars_models_version_placeholder')}
                  onChange={(e) => update('version', e.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <Label htmlFor="tars-model-endpoint">
                  {localize('com_ui_tars_models_endpoint')}
                  <span className="text-status-error-strong"> *</span>
                </Label>
                {!isEdit && endpointSourceOptions.length > 1 && (
                  <div className="mt-1">
                    <Label id="tars-model-endpoint-copy-label" className="text-xs">
                      {localize('com_ui_tars_models_endpoint_copy_from')}
                    </Label>
                    <Dropdown
                      {...dropdownSearch}
                      value={endpointSource}
                      options={endpointSourceOptions}
                      onChange={handleEndpointCopy}
                      variant="field"
                      aria-labelledby="tars-model-endpoint-copy-label"
                      className="mt-1"
                    />
                  </div>
                )}
                <Input
                  id="tars-model-endpoint"
                  className="placeholder:text-text-muted mt-2 font-mono"
                  value={form.endpoint}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={errors.endpoint != null}
                  onBlur={handleEndpointBlur}
                  placeholder={localize('com_ui_tars_models_endpoint_placeholder')}
                  onChange={(e) => {
                    update('endpoint', e.target.value);
                    setEndpointSource(NO_SOURCE);
                  }}
                />
                <FieldError messageKey={errors.endpoint} />
              </div>
              <div>
                <Label htmlFor="tars-model-api-version">
                  {localize('com_ui_tars_models_api_version')}
                </Label>
                <Input
                  id="tars-model-api-version"
                  className="placeholder:text-text-muted mt-1 font-mono"
                  value={form.apiVersion}
                  autoComplete="off"
                  placeholder={localize('com_ui_tars_models_api_version_placeholder')}
                  onChange={(e) => update('apiVersion', e.target.value)}
                />
                <p className="text-text-secondary mt-1 text-xs">
                  {localize('com_ui_tars_models_api_version_hint')}
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="tars-model-default">
                    {localize('com_ui_tars_models_default')}
                  </Label>
                  <Switch
                    id="tars-model-default"
                    aria-label={localize('com_ui_tars_models_default')}
                    aria-describedby="tars-model-default-hint"
                    checked={form.isDefault}
                    disabled={blockedReason != null && !form.isDefault}
                    onCheckedChange={(checked) => update('isDefault', checked)}
                  />
                </div>
                <div
                  id="tars-model-default-hint"
                  className="text-text-secondary mt-1 space-y-1 text-xs"
                >
                  <p>{localize('com_ui_tars_models_default_hint')}</p>
                  {blockedReason != null && (
                    <p className="text-text-destructive">{localize(blockedReason)}</p>
                  )}
                  {form.isDefault && unavailable && (
                    <p className="text-status-warning">
                      {localize('com_ui_tars_models_default_unavailable_hint')}
                    </p>
                  )}
                  {form.isDefault && !initial.isDefault && replacedDefault != null && (
                    <p>
                      {localize('com_ui_tars_models_default_replaces', {
                        name: replacedDefault.name,
                      })}
                    </p>
                  )}
                  {!form.isDefault && initial.isDefault && (
                    <p>{localize('com_ui_tars_models_default_none')}</p>
                  )}
                </div>
              </div>
            </div>

            {awaitingRules && rulesQuery.isError && (
              <p className="text-text-destructive text-xs">
                {localize('com_ui_tars_models_api_key_rules_unavailable')}
              </p>
            )}

            {isCloudType && (
              <div>
                <p className="text-text-primary text-sm">
                  {localize('com_ui_tars_models_api_key')}
                  <span className="text-status-error-strong"> *</span>
                </p>
                <p className="text-text-secondary mt-1 text-xs">
                  {localize('com_ui_tars_models_api_key_hint')}
                </p>
                {candidateKeys.length > 1 ? (
                  <div className="mt-2">
                    <Label id="tars-model-api-key-label" className="text-xs">
                      {localize('com_ui_tars_models_api_key_source')}
                    </Label>
                    <Dropdown
                      {...dropdownSearch}
                      value={form.sysConfigKey || NO_KEY}
                      options={keyOptions}
                      onChange={(value) => {
                        update('sysConfigKey', value === NO_KEY ? '' : value);
                        update('apiKeyValue', '');
                      }}
                      variant="field"
                      aria-labelledby="tars-model-api-key-label"
                      className="mt-1"
                    />
                    <FieldError messageKey={errors.sysConfigKey} />
                  </div>
                ) : (
                  <p className="mt-2 text-xs">
                    <span className="text-text-primary font-medium">
                      {cloudRules?.key_labels[effectiveKey] ?? effectiveKey}
                    </span>{' '}
                    <span
                      className={keyConfigured ? 'text-text-secondary' : 'text-text-destructive'}
                    >
                      {localize(
                        keyConfigured
                          ? 'com_ui_tars_models_api_key_configured'
                          : 'com_ui_tars_models_api_key_not_configured',
                      )}
                    </span>
                  </p>
                )}
                {effectiveKey !== '' && (
                  <div className="mt-2">
                    <Label htmlFor="tars-model-api-key-value" className="text-xs">
                      {localize('com_ui_tars_models_api_key_value')}
                    </Label>
                    <Input
                      id="tars-model-api-key-value"
                      type="password"
                      className="mt-1"
                      value={form.apiKeyValue}
                      autoComplete="new-password"
                      spellCheck={false}
                      aria-invalid={errors.apiKeyValue != null}
                      placeholder={localize(
                        keyConfigured
                          ? 'com_ui_tars_models_api_key_value_keep'
                          : 'com_ui_tars_models_api_key_value_required',
                      )}
                      onChange={(e) => update('apiKeyValue', e.target.value)}
                    />
                    <FieldError messageKey={errors.apiKeyValue} />
                  </div>
                )}
              </div>
            )}

            <div>
              <p className="text-text-primary text-sm">
                {localize('com_ui_tars_models_description')}
              </p>
              <p className="text-text-secondary mt-1 text-xs">
                {localize('com_ui_tars_models_description_hint')}
              </p>
              <div className="mt-2 grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="tars-model-description-zh" className="text-xs">
                    {localize('com_ui_tars_models_description_zh')}
                  </Label>
                  <Textarea
                    id="tars-model-description-zh"
                    rows={2}
                    className="mt-1"
                    value={form.descriptionZh}
                    onChange={(e) => update('descriptionZh', e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="tars-model-description-en" className="text-xs">
                    {localize('com_ui_tars_models_description_en')}
                  </Label>
                  <Textarea
                    id="tars-model-description-en"
                    rows={2}
                    className="mt-1"
                    value={form.descriptionEn}
                    onChange={(e) => update('descriptionEn', e.target.value)}
                  />
                </div>
              </div>
            </div>

            {showConfig && (
              <div>
                <Label htmlFor="tars-model-config">{localize('com_ui_tars_models_config')}</Label>
                <p className="text-text-secondary mt-1 text-xs">
                  {localize('com_ui_tars_models_config_hint')}
                </p>
                {!isEdit && profiles.length > 0 && (
                  <div className="mt-2">
                    <Label id="tars-model-copy-label" className="text-xs">
                      {localize('com_ui_tars_models_copy_from')}
                    </Label>
                    <Dropdown
                      {...dropdownSearch}
                      value={copySource}
                      options={sourceOptions}
                      onChange={handleCopy}
                      variant="field"
                      aria-labelledby="tars-model-copy-label"
                      className="mt-1"
                    />
                    <p className="text-text-secondary mt-1 text-xs">
                      {localize('com_ui_tars_models_copy_from_hint')}
                    </p>
                  </div>
                )}
                <Textarea
                  id="tars-model-config"
                  rows={12}
                  spellCheck={false}
                  className="placeholder:text-text-muted mt-1 mt-2 resize-y font-mono text-xs"
                  value={form.config}
                  aria-invalid={errors.config != null}
                  placeholder={localize('com_ui_tars_models_config_placeholder')}
                  onChange={(e) => update('config', e.target.value)}
                  onPaste={handleConfigPaste}
                  onBlur={handleConfigBlur}
                />
                <FieldError messageKey={errors.config} />
              </div>
            )}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={handleSave} disabled={isSaving || awaitingRules}>
            {isSaving ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
