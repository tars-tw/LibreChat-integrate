import { useId } from 'react';
import { Alert, Label, Switch } from '@librechat/client';
import type { TPrincipal, TTarsScopedNotification } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { RuleForm, RuleProblem } from '../../Notifications/Rules/form';
import type { NotificationValue } from './form';
import type { TranslationKeys } from '~/hooks';
import {
  Problem,
  EmailNote,
  RequiredMark,
  TimingFields,
  TeamsChecklist,
} from '../../Notifications/Rules/fields';
import RecipientsEditor from '../../Notifications/Rules/Recipients';
import { channelSummaryState } from '../../Notifications/helpers';
import { useLocalize } from '~/hooks';

/** What keeps every rule from sending, whatever this one says. */
export function Blockers({ data }: { data: TTarsScopedNotification }) {
  const localize = useLocalize();
  const keys: TranslationKeys[] = [];
  if (!data.notifications_enabled) {
    keys.push('com_ui_tars_sched_notif_master_off');
  }
  if (!data.event.is_enabled) {
    keys.push('com_ui_tars_sched_notif_event_off');
  }
  if (keys.length === 0) {
    return null;
  }
  return (
    <Alert variant="warning" role="note">
      {keys.map((key) => (
        <span key={key} className="block">
          {localize(key)}
        </span>
      ))}
    </Alert>
  );
}

/** Admin rules for every knowledge base or the schedule's own also notify about it. */
export function OtherRules({ data }: { data: TTarsScopedNotification }) {
  const localize = useLocalize();
  if (data.other_rules.length === 0) {
    return null;
  }
  return (
    <p className="text-text-secondary text-xs">
      {localize('com_ui_tars_sched_notif_other_rules', {
        0: String(data.other_rules.length),
        1: data.other_rules.map((rule) => rule.label).join('、'),
      })}
    </p>
  );
}

function Part({
  title,
  hint,
  required = false,
  children,
}: {
  title: string;
  hint: string;
  required?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="space-y-2">
      <div>
        <h4 id={titleId} className="text-text-primary text-sm font-medium">
          {title}
          {required && <RequiredMark />}
        </h4>
        <p className="text-text-secondary text-xs">{hint}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * A schedule's notification settings inside its dialogs: a switch, and when it is on,
 * which results notify, when, who gets mail and which Teams destinations get a card.
 * Turning it off keeps what was chosen, so turning it back on restores it.
 */
export default function ScheduleNotificationFields({
  data,
  value,
  onChange,
  onPendingChange,
  problems,
  dropped,
}: {
  data: TTarsScopedNotification;
  value: NotificationValue;
  onChange: (value: NotificationValue) => void;
  onPendingChange: (people: TPrincipal[]) => void;
  /** Shown only once a save was tried. */
  problems: Partial<Record<RuleProblem, TranslationKeys>>;
  dropped: number;
}) {
  const localize = useLocalize();
  const switchId = useId();
  const { form } = value;
  const update = (patch: Partial<RuleForm>) => onChange({ ...value, form: { ...form, ...patch } });

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <Label id={`${switchId}-label`} htmlFor={switchId}>
            {localize('com_ui_tars_sched_notif_switch')}
          </Label>
          <p className="text-text-secondary text-xs">
            {localize('com_ui_tars_sched_notif_switch_hint')}
          </p>
        </div>
        <Switch
          id={switchId}
          aria-labelledby={`${switchId}-label`}
          checked={value.enabled}
          onCheckedChange={(enabled) => onChange({ ...value, enabled })}
        />
      </div>

      {value.enabled && <Blockers data={data} />}
      <OtherRules data={data} />

      {value.enabled && (
        <div className="border-border-light space-y-5 rounded-lg border p-3">
          <TimingFields
            event={data.event}
            outcomes={form.outcomes}
            notifyMode={form.notifyMode}
            onOutcomesChange={(outcomes) => update({ outcomes })}
            onNotifyModeChange={(notifyMode) => update({ notifyMode })}
            problem={problems.outcomes}
          />

          <Part
            title={localize('com_ui_tars_notif_rule_email')}
            hint={localize('com_ui_tars_notif_rule_email_hint')}
          >
            <div className="flex items-center gap-2">
              <Switch
                id={`${switchId}-email`}
                aria-labelledby={`${switchId}-email-label`}
                checked={form.sendEmail}
                onCheckedChange={(sendEmail) => update({ sendEmail })}
              />
              <Label id={`${switchId}-email-label`} htmlFor={`${switchId}-email`}>
                {localize('com_ui_tars_notif_rule_send_email')}
              </Label>
            </div>
            {form.sendEmail && (
              <>
                <EmailNote email={data.email} />
                {dropped > 0 && (
                  <Alert variant="info" role="note">
                    {localize('com_ui_tars_notif_rule_dropped', { 0: String(dropped) })}
                  </Alert>
                )}
                <RecipientsEditor
                  dynamicOptions={data.event.dynamic_recipients}
                  dynamic={form.dynamic}
                  onDynamicChange={(dynamic) => update({ dynamic })}
                  people={form.people}
                  onPeopleChange={(people) => update({ people })}
                  onPendingChange={onPendingChange}
                  emails={form.emails}
                  onEmailsChange={(emails) => update({ emails })}
                  canEditEmails={data.can_add_external_email}
                />
                <Problem messageKey={problems.recipients} />
              </>
            )}
          </Part>

          <Part
            title={localize('com_ui_tars_notif_rule_teams')}
            hint={localize('com_ui_tars_notif_rule_teams_hint')}
            required={!form.sendEmail}
          >
            <TeamsChecklist
              channels={data.teams_channels.map((channel) => ({
                id: channel.id,
                name: channel.name,
                state: channelSummaryState(channel),
              }))}
              value={form.teams}
              onChange={(teams) => update({ teams })}
              emptyText={localize('com_ui_tars_sched_notif_teams_empty')}
            />
            <Problem messageKey={problems.delivery} />
          </Part>
        </div>
      )}
    </div>
  );
}
