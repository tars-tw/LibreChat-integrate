import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Save, Undo2, HelpCircle } from 'lucide-react';
import { Chip, Input, Label, Radio, Button, Spinner, useToastContext } from '@librechat/client';
import type { TTarsTokenConfig } from 'librechat-data-provider';
import type { TokenResetType } from './helpers';
import LimitInput, {
  toLimitField,
  readableLimit,
  fromLimitField,
  isUnlimitedField,
  isValidLimitField,
} from './LimitInput';
import { useTarsTokenDefaultsQuery, useUpdateTarsTokenDefaultMutation } from '~/data-provider';
import { RESET_TYPES, TOKEN_PROVIDERS, RESET_LABEL_KEYS, usesResetDay } from './helpers';
import TokenQuotaInfo from './TokenQuotaInfo';
import { providerLook } from './Provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface DefaultForm {
  defaultUserLimit: string;
  resetType: string;
  resetDay: string;
  warningPercent: string;
}

const formOf = (config: TTarsTokenConfig | undefined): DefaultForm => ({
  defaultUserLimit: toLimitField(config?.default_user_limit),
  resetType: config?.reset_type ?? 'monthly',
  resetDay: String(config?.reset_day ?? 1),
  warningPercent: String(Math.round((config?.warning_threshold ?? 0.8) * 100)),
});

const sameForm = (a: DefaultForm, b: DefaultForm): boolean =>
  a.defaultUserLimit === b.defaultUserLimit &&
  a.resetType === b.resetType &&
  (!usesResetDay(a.resetType) || a.resetDay === b.resetDay) &&
  a.warningPercent === b.warningPercent;

/**
 * One provider's fallback rule, saved on its own so a slip cannot touch the
 * others. The card says in one sentence what the rule does, marks unsaved
 * changes, and saves or reverts only when there is something to. The
 * system-wide total is not editable: it is never sent, so whatever the
 * database holds (unlimited) stays as it is.
 */
function ProviderDefault({
  provider,
  config,
}: {
  provider: string;
  config: TTarsTokenConfig | undefined;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const resetLabelId = useId();
  const [saved, setSaved] = useState<DefaultForm>(() => formOf(config));
  const [form, setForm] = useState<DefaultForm>(saved);
  const look = providerLook(provider);

  const set = <K extends keyof DefaultForm>(key: K, value: DefaultForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const updateMutation = useUpdateTarsTokenDefaultMutation({
    onSuccess: () => {
      setSaved(form);
      showToast({ message: localize('com_ui_tars_quota_saved'), status: 'success' });
    },
    onError: (error: unknown) => {
      const relayed = (error as { response?: { data?: { error?: string } } })?.response?.data
        ?.error;
      showToast({ message: relayed ?? localize('com_ui_tars_admin_error'), status: 'error' });
    },
  });

  const percent = Number(form.warningPercent);
  const day = Number(form.resetDay);
  const invalid =
    !isValidLimitField(form.defaultUserLimit) ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    (usesResetDay(form.resetType) && (!Number.isInteger(day) || day < 1 || day > 31));
  const dirty = !sameForm(form, saved);

  const handleSave = () =>
    updateMutation.mutate({
      provider,
      default_user_limit: fromLimitField(form.defaultUserLimit),
      reset_type: form.resetType,
      reset_day: usesResetDay(form.resetType) ? Number(form.resetDay) : 1,
      warning_threshold: Number(form.warningPercent) / 100,
    });

  const resetLabel = RESET_TYPES.includes(form.resetType as TokenResetType)
    ? localize(RESET_LABEL_KEYS[form.resetType as TokenResetType])
    : form.resetType;
  const cycle = usesResetDay(form.resetType)
    ? `${resetLabel} ${localize('com_ui_tars_quota_day', { 0: form.resetDay || '1' })}`
    : resetLabel;
  const readable = readableLimit(form.defaultUserLimit, i18n.language);
  let ceiling = '—';
  if (isUnlimitedField(form.defaultUserLimit)) {
    ceiling = localize('com_ui_tars_quota_unlimited');
  } else if (readable != null) {
    ceiling = `${readable} ${localize('com_ui_tars_quota_token_unit')}`;
  }
  const summary = localize('com_ui_tars_quota_default_summary', {
    0: ceiling,
    1: cycle,
    2: form.warningPercent || '—',
  });

  return (
    <section
      aria-label={look.label}
      className={cn(
        'bg-surface-primary rounded-xl border transition-colors',
        dirty ? 'border-status-warning-border' : 'border-border-light',
      )}
    >
      <header className="border-border-light flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <h3 className="text-text-primary flex items-center gap-2 text-base font-semibold">
          <span aria-hidden="true" className={cn('size-2.5 rounded-full', look.dot)} />
          {look.label}
        </h3>
        <div className="flex items-center gap-2">
          {config == null && (
            <Chip tone="neutral">{localize('com_ui_tars_quota_default_missing')}</Chip>
          )}
          {dirty && <Chip tone="warning">{localize('com_ui_tars_quota_unsaved')}</Chip>}
        </div>
      </header>

      <div className="grid gap-x-6 gap-y-4 p-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,1.6fr)]">
        <LimitInput
          id={`tars-default-user-${provider}`}
          label={localize('com_ui_tars_quota_default_user_limit')}
          value={form.defaultUserLimit}
          onChange={(value) => set('defaultUserLimit', value)}
        />

        <div className="space-y-1.5">
          <Label htmlFor={`tars-default-threshold-${provider}`}>
            {localize('com_ui_tars_quota_warning_threshold')}
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={`tars-default-threshold-${provider}`}
              type="number"
              min="0"
              max="100"
              value={form.warningPercent}
              onChange={(event) => set('warningPercent', event.target.value)}
              className="min-w-0 flex-1"
            />
            <span aria-hidden="true" className="text-text-secondary shrink-0 text-sm">
              %
            </span>
          </div>
          <p className="text-text-secondary text-xs">
            {localize('com_ui_tars_quota_warning_hint')}
          </p>
        </div>

        <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
          <Label id={resetLabelId}>{localize('com_ui_tars_quota_col_reset')}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Radio
              tone="accent"
              aria-labelledby={resetLabelId}
              value={form.resetType}
              onChange={(value) => set('resetType', value)}
              wrap
              options={RESET_TYPES.map((resetType) => ({
                value: resetType,
                label: localize(RESET_LABEL_KEYS[resetType]),
              }))}
            />
            {usesResetDay(form.resetType) && (
              <div className="flex items-center gap-2">
                <Input
                  id={`tars-default-day-${provider}`}
                  type="number"
                  min="1"
                  max="31"
                  aria-label={localize('com_ui_tars_quota_reset_day')}
                  value={form.resetDay}
                  onChange={(event) => set('resetDay', event.target.value)}
                  className="w-20"
                />
                <span className="text-text-secondary text-sm">
                  {localize('com_ui_tars_quota_reset_day_unit')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="border-border-light flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
        <p className="text-text-secondary flex min-w-0 items-start gap-1.5 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{summary}</span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {dirty && (
            <Button type="button" variant="outline" onClick={() => setForm(saved)}>
              <Undo2 className="size-4" aria-hidden="true" />
              {localize('com_ui_tars_quota_revert')}
            </Button>
          )}
          <Button
            type="button"
            variant="submit"
            onClick={handleSave}
            disabled={updateMutation.isLoading || invalid || !dirty}
          >
            {updateMutation.isLoading ? (
              <Spinner className="size-4" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            {localize('com_ui_save')}
          </Button>
        </div>
      </footer>
    </section>
  );
}

/**
 * The per-provider fallback rules — config rows with neither brain nor group.
 * Anyone without a personal quota is held to these, so a missing one means that
 * provider is effectively unmetered for them.
 */
export default function Defaults() {
  const localize = useLocalize();
  const { data: defaults = [], isLoading } = useTarsTokenDefaultsQuery();
  const [showInfo, setShowInfo] = useState(false);

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-border-light bg-surface-secondary flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
        <p className="text-text-secondary flex min-w-0 flex-1 items-start gap-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{localize('com_ui_tars_quota_defaults_intro')}</span>
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setShowInfo(true)}>
          <HelpCircle className="size-4" aria-hidden="true" />
          {localize('com_ui_tars_quota_info_title')}
        </Button>
      </div>

      {showInfo && <TokenQuotaInfo open={showInfo} onOpenChange={setShowInfo} />}

      {TOKEN_PROVIDERS.map((provider) => (
        <ProviderDefault
          key={`${provider}-${defaults.find((config) => config.provider === provider)?.updated_at ?? ''}`}
          provider={provider}
          config={defaults.find((config) => config.provider === provider)}
        />
      ))}
    </div>
  );
}
