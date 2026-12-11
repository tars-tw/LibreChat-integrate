import { useId, useCallback } from 'react';
import { Chip, Alert, Label, Radio, Checkbox, useToastContext } from '@librechat/client';
import type {
  TTarsNotificationEvent,
  TTarsNotificationOption,
  TTarsNotificationNotifyMode,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { ChannelState } from '../helpers';
import type { TranslationKeys } from '~/hooks';
import { MODE_LABEL_KEYS, modeLabelKey, fixedNotifyMode } from './form';
import { CHANNEL_STATES } from '../helpers';
import { useLocalize } from '~/hooks';

const MODE_HINT_KEYS: Record<TTarsNotificationNotifyMode, TranslationKeys> = {
  on_change: 'com_ui_tars_notif_mode_on_change_hint',
  every: 'com_ui_tars_notif_mode_every_hint',
};

export const toggleIn = (list: string[], value: string, checked: boolean): string[] =>
  checked ? [...list.filter((entry) => entry !== value), value] : list.filter((v) => v !== value);

/** The red star after a required field's label; screen readers hear 「必填」 instead. */
export function RequiredMark() {
  const localize = useLocalize();
  return (
    <>
      <span className="text-status-error-strong ml-0.5" aria-hidden>
        *
      </span>
      <span className="sr-only">{localize('com_ui_field_required')}</span>
    </>
  );
}

/** A titled block of a dialog form, ruled off from the one before it. */
export function Section({
  title,
  hint,
  required = false,
  children,
}: {
  title: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="border-border-light space-y-3 border-t pt-4 first:border-t-0 first:pt-0"
    >
      <div>
        <h3 id={titleId} className="text-text-primary text-sm font-semibold">
          {title}
          {required && <RequiredMark />}
        </h3>
        {hint != null && <p className="text-text-secondary text-xs">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Marked so a dialog can scroll to the first one when a save is refused. */
export function Problem({ messageKey }: { messageKey?: TranslationKeys }) {
  const localize = useLocalize();
  if (messageKey == null) {
    return null;
  }
  return (
    <p className="text-status-error-strong text-xs" data-problem="">
      {localize(messageKey)}
    </p>
  );
}

/**
 * For a save refused over missing fields: a toast saying what is missing, then the first
 * problem scrolled into view once it has rendered. Returns whether the save was refused.
 */
export function useRefuseIncomplete() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  return useCallback(
    (problems: Partial<Record<string, TranslationKeys>>, container: ParentNode | null): boolean => {
      const keys = Object.values(problems).filter((key): key is TranslationKeys => key != null);
      if (keys.length === 0) {
        return false;
      }
      showToast({ message: keys.map((key) => localize(key)).join(' '), status: 'warning' });
      requestAnimationFrame(() =>
        container
          ?.querySelector('[data-problem]')
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
      return true;
    },
    [localize, showToast],
  );
}

/** Which results of a run notify. */
export function OutcomesField({
  options,
  value,
  onChange,
  problem,
}: {
  options: TTarsNotificationOption[];
  value: string[];
  onChange: (outcomes: string[]) => void;
  problem?: TranslationKeys;
}) {
  const localize = useLocalize();
  const id = useId();
  return (
    <fieldset className="space-y-2">
      <legend className="text-text-primary text-sm font-medium">
        {localize('com_ui_tars_notif_rule_outcomes')}
        <RequiredMark />
      </legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {options.map((outcome) => {
          const optionId = `${id}-${outcome.value}`;
          return (
            <div key={outcome.value} className="flex items-center gap-2">
              <Checkbox
                id={optionId}
                aria-labelledby={`${optionId}-label`}
                checked={value.includes(outcome.value)}
                onCheckedChange={(checked) =>
                  onChange(toggleIn(value, outcome.value, checked === true))
                }
              />
              <Label id={`${optionId}-label`} htmlFor={optionId}>
                {outcome.label}
              </Label>
            </div>
          );
        })}
      </div>
      <Problem messageKey={problem} />
    </fieldset>
  );
}

/** Every matching run, or only when the result changes. */
export function NotifyModeField({
  value,
  onChange,
}: {
  value: TTarsNotificationNotifyMode;
  onChange: (mode: TTarsNotificationNotifyMode) => void;
}) {
  const localize = useLocalize();
  const id = useId();
  return (
    <div className="space-y-2">
      <Label id={id}>{localize('com_ui_tars_notif_rule_mode')}</Label>
      <Radio
        aria-labelledby={id}
        options={(['on_change', 'every'] as const).map((mode) => ({
          value: mode,
          label: localize(MODE_LABEL_KEYS[mode]),
        }))}
        value={value}
        onChange={(next) => onChange(next as TTarsNotificationNotifyMode)}
      />
      <p className="text-text-secondary text-xs">{localize(MODE_HINT_KEYS[value])}</p>
    </div>
  );
}

/**
 * Which results notify, and when. A single result needs no choosing, and an event that fixes
 * the timing (one that cannot change) shows it instead of offering the choice.
 */
export function TimingFields({
  event,
  outcomes,
  notifyMode,
  onOutcomesChange,
  onNotifyModeChange,
  problem,
}: {
  event: Pick<TTarsNotificationEvent, 'outcomes' | 'fixed_notify_mode'>;
  outcomes: string[];
  notifyMode: TTarsNotificationNotifyMode;
  onOutcomesChange: (outcomes: string[]) => void;
  onNotifyModeChange: (mode: TTarsNotificationNotifyMode) => void;
  problem?: TranslationKeys;
}) {
  const localize = useLocalize();
  const fixedMode = fixedNotifyMode(event);
  return (
    <>
      {event.outcomes.length > 1 ? (
        <OutcomesField
          options={event.outcomes}
          value={outcomes}
          onChange={onOutcomesChange}
          problem={problem}
        />
      ) : (
        <Problem messageKey={problem} />
      )}
      {fixedMode == null ? (
        <NotifyModeField value={notifyMode} onChange={onNotifyModeChange} />
      ) : (
        <div className="space-y-1">
          <p className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_notif_rule_mode')}
          </p>
          <p className="text-text-primary text-sm">{localize(modeLabelKey(event, fixedMode))}</p>
          <p className="text-text-secondary text-xs">
            {localize('com_ui_tars_notif_rule_mode_fixed_hint')}
          </p>
        </div>
      )}
    </>
  );
}

/** What mail stands as, reduced to what a rule needs to know. */
export type EmailReadiness = { configured: boolean; is_enabled: boolean; verified: boolean };

/** Why mail would not go out as expected; nothing when it would. */
export function EmailNote({ email }: { email: EmailReadiness }) {
  const localize = useLocalize();
  if (!email.configured) {
    return (
      <Alert variant="warning" role="note">
        {localize('com_ui_tars_notif_rule_email_missing')}
      </Alert>
    );
  }
  if (!email.is_enabled) {
    return (
      <Alert variant="warning" role="note">
        {localize('com_ui_tars_notif_rule_email_disabled')}
      </Alert>
    );
  }
  if (!email.verified) {
    return (
      <Alert variant="info" role="note">
        {localize('com_ui_tars_notif_rule_email_unverified')}
      </Alert>
    );
  }
  return null;
}

export type TeamsChoice = {
  id: string;
  name: string;
  description?: string | null;
  state: ChannelState;
};

/** The Teams destinations an admin set up, each with whether it can deliver. */
export function TeamsChecklist({
  channels,
  value,
  onChange,
  emptyText,
}: {
  channels: TeamsChoice[];
  value: string[];
  onChange: (ids: string[]) => void;
  emptyText: string;
}) {
  const localize = useLocalize();
  const id = useId();
  if (channels.length === 0) {
    return (
      <p className="border-border-medium text-text-secondary rounded-lg border border-dashed px-4 py-4 text-center text-sm">
        {emptyText}
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {channels.map((channel) => {
        const optionId = `${id}-${channel.id}`;
        const state = CHANNEL_STATES[channel.state];
        return (
          <li
            key={channel.id}
            className="border-border-light flex items-center gap-3 rounded-lg border px-3 py-2"
          >
            <Checkbox
              id={optionId}
              aria-labelledby={`${optionId}-label`}
              checked={value.includes(channel.id)}
              onCheckedChange={(checked) => onChange(toggleIn(value, channel.id, checked === true))}
            />
            <Label id={`${optionId}-label`} htmlFor={optionId} className="min-w-0 flex-1">
              <span className="block truncate">{channel.name}</span>
              {channel.description != null && channel.description !== '' && (
                <span className="text-text-secondary block truncate text-xs">
                  {channel.description}
                </span>
              )}
            </Label>
            <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
          </li>
        );
      })}
    </ul>
  );
}
