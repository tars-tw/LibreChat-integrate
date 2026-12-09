import { useState } from 'react';
import { Eye, EyeOff, ChevronDown, Lightbulb } from 'lucide-react';
import {
  Input,
  Label,
  Alert,
  Button,
  Switch,
  Spinner,
  Dropdown,
  OGDialog,
  Collapsible,
  OGDialogTemplate,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsSmtpConfig,
  TTarsSmtpSecurity,
  TTarsEmailChannel,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  SMTP_PRESETS,
  SMTP_SECURITY,
  DEFAULT_SMTP_CONFIG,
  presetFor,
  errorMessage,
} from '../helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useSaveTarsEmailChannelMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { EmailProbe } from './Probe';
import { cn } from '~/utils';

type Form = Omit<TTarsSmtpConfig, 'port' | 'timeout_seconds' | 'max_recipients'> & {
  port: string;
  timeout_seconds: string;
  max_recipients: string;
};

const toForm = (config: TTarsSmtpConfig): Form => ({
  ...config,
  port: String(config.port),
  timeout_seconds: String(config.timeout_seconds),
  max_recipients: String(config.max_recipients),
});

const toConfig = (form: Form): TTarsSmtpConfig => ({
  ...form,
  host: form.host.trim(),
  username: form.username.trim(),
  from_address: form.from_address.trim(),
  from_name: form.from_name.trim(),
  reply_to: form.reply_to.trim(),
  helo_name: form.helo_name.trim(),
  port: Number(form.port),
  timeout_seconds: Number(form.timeout_seconds),
  max_recipients: Number(form.max_recipients),
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inRange = (value: string, min: number, max: number) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
};

/** What the form would refuse, keyed by field; pwc_tars checks again and says why in its own words. */
function problems(form: Form): Partial<Record<keyof Form, TranslationKeys>> {
  const found: Partial<Record<keyof Form, TranslationKeys>> = {};
  if (form.host.trim() === '') {
    found.host = 'com_ui_tars_notif_smtp_host_required';
  }
  if (!inRange(form.port, 1, 65535)) {
    found.port = 'com_ui_tars_notif_smtp_port_invalid';
  }
  if (!EMAIL_PATTERN.test(form.from_address.trim())) {
    found.from_address = 'com_ui_tars_notif_smtp_from_invalid';
  }
  if (form.reply_to.trim() !== '' && !EMAIL_PATTERN.test(form.reply_to.trim())) {
    found.reply_to = 'com_ui_tars_notif_smtp_reply_to_invalid';
  }
  if (!inRange(form.timeout_seconds, 5, 120)) {
    found.timeout_seconds = 'com_ui_tars_notif_smtp_timeout_invalid';
  }
  if (!inRange(form.max_recipients, 1, 500)) {
    found.max_recipients = 'com_ui_tars_notif_smtp_max_recipients_invalid';
  }
  return found;
}

/**
 * Sets up the one SMTP account every email notification is sent from. The password is
 * never sent back by pwc_tars, so on an edit a blank field keeps the stored one. The
 * same form can be tested before saving; a test of unsaved values is not recorded, so
 * the card asks for one more test after a save that changed the connection.
 */
export default function SmtpDialog({
  channel,
  onSaved,
  onClose,
}: {
  channel: TTarsEmailChannel | null;
  onSaved: (channel: TTarsEmailChannel) => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();
  const [form, setForm] = useState<Form>(() => toForm(channel?.config ?? DEFAULT_SMTP_CONFIG));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const save = useSaveTarsEmailChannelMutation();

  const found = problems(form);
  const preset = presetFor(form.host);
  const needsPassword = form.username.trim() !== '' && !channel?.has_secret && password === '';

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** Moves the port along with the encryption, unless the admin typed one of their own. */
  const setSecurity = (security: TTarsSmtpSecurity) =>
    setForm((prev) => {
      const wasDefault = SMTP_SECURITY.some((option) => String(option.port) === prev.port);
      const port = SMTP_SECURITY.find((option) => option.value === security)?.port;
      return {
        ...prev,
        security,
        port: wasDefault && port != null ? String(port) : prev.port,
      };
    });

  const applyPreset = (id: string) => {
    const chosen = SMTP_PRESETS.find((item) => item.id === id);
    if (chosen == null) {
      return;
    }
    setForm((prev) => ({
      ...prev,
      host: chosen.host,
      port: String(chosen.port),
      security: chosen.security,
    }));
  };

  const submit = () => {
    if (Object.keys(found).length > 0 || needsPassword) {
      setShowErrors(true);
      if (found.reply_to || found.timeout_seconds || found.max_recipients) {
        setAdvanced(true);
      }
      return;
    }
    save.mutate(
      { config: toConfig(form), password },
      {
        onSuccess: (reply) => {
          showToast({ message: reply.message ?? localize('com_ui_saved'), status: 'success' });
          if (reply.data != null) {
            onSaved(reply.data);
          }
        },
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );
  };

  const fieldError = (key: keyof Form) =>
    showErrors && found[key] != null ? (
      <p className="text-status-error-strong mt-1 text-xs">{localize(found[key])}</p>
    ) : null;

  const textField = (
    key: keyof Form,
    labelKey: TranslationKeys,
    options: {
      placeholder?: string;
      required?: boolean;
      type?: string;
      hintKey?: TranslationKeys;
    } = {},
  ) => (
    <div>
      <Label htmlFor={`tars-notif-smtp-${key}`}>
        {localize(labelKey)}
        {options.required === true && <span className="text-status-error-strong"> *</span>}
      </Label>
      <Input
        id={`tars-notif-smtp-${key}`}
        type={options.type ?? 'text'}
        name={`tars-notif-smtp-${key}`}
        autoComplete="off"
        className="mt-1"
        placeholder={options.placeholder}
        value={String(form[key])}
        aria-invalid={showErrors && found[key] != null}
        onChange={(event) => set(key, event.target.value as Form[typeof key])}
      />
      {options.hintKey != null && (
        <p className="text-text-secondary mt-1 text-xs">{localize(options.hintKey)}</p>
      )}
      {fieldError(key)}
    </div>
  );

  return (
    <OGDialog open onOpenChange={(open) => !open && !save.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize(
          channel == null ? 'com_ui_tars_notif_smtp_add' : 'com_ui_tars_notif_smtp_edit',
        )}
        showCloseButton
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-text-secondary text-xs">
                {localize('com_ui_tars_notif_smtp_presets')}
              </span>
              {SMTP_PRESETS.map((item) => (
                <Button
                  key={item.id}
                  size="xs"
                  variant={preset?.id === item.id ? 'submit' : 'outline'}
                  onClick={() => applyPreset(item.id)}
                >
                  {localize(item.labelKey)}
                </Button>
              ))}
            </div>
            {preset != null && (
              <Alert variant="info" role="note" icon={<Lightbulb className="size-4" aria-hidden />}>
                {localize(preset.hintKey)}
              </Alert>
            )}

            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_7rem_12rem]">
              {textField('host', 'com_ui_tars_notif_smtp_host', {
                placeholder: 'smtp.example.com',
                required: true,
              })}
              {textField('port', 'com_ui_tars_notif_smtp_port', { type: 'number', required: true })}
              <div>
                <Label id="tars-notif-smtp-security-label">
                  {localize('com_ui_tars_notif_smtp_security')}
                </Label>
                <Dropdown
                  {...dropdownSearch}
                  value={form.security}
                  options={SMTP_SECURITY.map((option) => ({
                    value: option.value,
                    label: localize(option.labelKey),
                  }))}
                  onChange={(value) => setSecurity(value as TTarsSmtpSecurity)}
                  aria-labelledby="tars-notif-smtp-security-label"
                  variant="field"
                  className="mt-1 w-full"
                />
              </div>
            </div>
            {form.security === 'none' && (
              <Alert variant="warning" role="note">
                {localize('com_ui_tars_notif_smtp_none_warning')}
              </Alert>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {textField('username', 'com_ui_tars_notif_smtp_username', {
                placeholder: 'tars@example.com',
                hintKey: 'com_ui_tars_notif_smtp_username_hint',
              })}
              <div>
                <Label htmlFor="tars-notif-smtp-password">
                  {localize('com_ui_tars_notif_smtp_password')}
                </Label>
                <div className="mt-1 flex gap-2">
                  <Input
                    id="tars-notif-smtp-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    disabled={form.username.trim() === ''}
                    placeholder={
                      channel?.has_secret === true
                        ? localize('com_ui_tars_notif_smtp_password_keep')
                        : undefined
                    }
                    aria-invalid={showErrors && needsPassword}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <Button
                    variant="outline"
                    aria-label={localize(
                      showPassword
                        ? 'com_ui_tars_notif_hide_password'
                        : 'com_ui_tars_notif_show_password',
                    )}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? <EyeOff className="icon-sm" /> : <Eye className="icon-sm" />}
                  </Button>
                </div>
                {showErrors && needsPassword && (
                  <p className="text-status-error-strong mt-1 text-xs">
                    {localize('com_ui_tars_notif_smtp_password_required')}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {textField('from_address', 'com_ui_tars_notif_smtp_from', {
                placeholder: 'tars@example.com',
                required: true,
                hintKey: 'com_ui_tars_notif_smtp_from_hint',
              })}
              {textField('from_name', 'com_ui_tars_notif_smtp_from_name', {
                placeholder: 'TARS 通知',
              })}
            </div>

            <Collapsible open={advanced} onOpenChange={setAdvanced}>
              <CollapsibleTrigger asChild>
                <Button variant="quiet" size="sm" className="-ml-2">
                  <ChevronDown
                    className={cn('icon-sm mr-1 transition-transform', advanced && 'rotate-180')}
                    aria-hidden
                  />
                  {localize('com_ui_tars_notif_smtp_advanced')}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2">
                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    {textField('reply_to', 'com_ui_tars_notif_smtp_reply_to', {
                      placeholder: 'it-support@example.com',
                      hintKey: 'com_ui_tars_notif_smtp_reply_to_hint',
                    })}
                    {textField('helo_name', 'com_ui_tars_notif_smtp_helo', {
                      placeholder: 'tars.example.com',
                      hintKey: 'com_ui_tars_notif_smtp_helo_hint',
                    })}
                    {textField('timeout_seconds', 'com_ui_tars_notif_smtp_timeout', {
                      type: 'number',
                      hintKey: 'com_ui_tars_notif_smtp_timeout_hint',
                    })}
                    {textField('max_recipients', 'com_ui_tars_notif_smtp_max_recipients', {
                      type: 'number',
                      hintKey: 'com_ui_tars_notif_smtp_max_recipients_hint',
                    })}
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label htmlFor="tars-notif-smtp-verify-tls">
                        {localize('com_ui_tars_notif_smtp_verify_tls')}
                      </Label>
                      <p className="text-text-secondary mt-0.5 text-xs">
                        {localize('com_ui_tars_notif_smtp_verify_tls_hint')}
                      </p>
                    </div>
                    <Switch
                      id="tars-notif-smtp-verify-tls"
                      aria-label={localize('com_ui_tars_notif_smtp_verify_tls')}
                      checked={form.verify_tls}
                      onCheckedChange={(checked) => set('verify_tls', checked)}
                    />
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>

            <section
              aria-labelledby="tars-notif-smtp-test-heading"
              className="border-border-light space-y-2 border-t pt-4"
            >
              <h3
                id="tars-notif-smtp-test-heading"
                className="text-text-primary text-sm font-medium"
              >
                {localize('com_ui_tars_notif_smtp_test_form')}
              </h3>
              <EmailProbe config={toConfig(form)} password={password} />
            </section>
          </div>
        }
        buttons={
          <Button variant="submit" onClick={submit} disabled={save.isLoading}>
            {save.isLoading ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
