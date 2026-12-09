import { useId, useRef, useMemo, useState } from 'react';
import {
  Alert,
  Input,
  Label,
  Radio,
  Button,
  Switch,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TPrincipal,
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationChannels,
  TTarsNotificationScopeType,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { RuleForm, RuleProblem } from './form';
import type { EmailReadiness } from './fields';
import type { TranslationKeys } from '~/hooks';
import {
  Problem,
  EmailNote,
  RequiredMark,
  TimingFields,
  TeamsChecklist,
  useRefuseIncomplete,
} from './fields';
import { SCOPE_LABEL_KEYS, RULE_NAME_LIMIT, toRuleForm, toRuleInput, ruleProblems } from './form';
import { useTarsKnowledgeBasesQuery, useSaveTarsNotificationRuleMutation } from '~/data-provider';
import { withPeople } from '~/components/Tars/AssignDialog';
import { channelState, errorMessage } from '../helpers';
import RecipientsEditor from './Recipients';
import Picker from '../../Audit/Picker';
import { useLocalize } from '~/hooks';
import { scopeText } from './Row';

const DIALOG_LAYOUT = 'flex max-h-[90dvh] w-11/12 flex-col overflow-hidden md:max-w-3xl';

function Section({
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

/** The SMTP account as the shared mail note reads it. */
const emailReadiness = (email: TTarsNotificationChannels['email']): EmailReadiness => ({
  configured: email != null,
  is_enabled: email?.is_enabled === true,
  verified: email != null && channelState(email) === 'verified',
});

/**
 * Adds or edits one rule: which runs notify (scope, outcomes, when), then who hears about
 * it by mail and which Teams destinations get a card. A schedule's own rule keeps its
 * scope; it is set from the schedule. Mounts per opening.
 */
export default function RuleDialog({
  rule,
  event,
  channels,
  onClose,
}: {
  rule: TTarsNotificationRule | null;
  event: TTarsNotificationEvent;
  channels: TTarsNotificationChannels;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const save = useSaveTarsNotificationRuleMutation();
  const nameId = useId();
  const scopeId = useId();
  const initial = useMemo(() => toRuleForm(rule, event), [rule, event]);
  const [form, setForm] = useState<RuleForm>(initial.form);
  /** Checked in the people picker but not added with its Add button yet — saved all the same. */
  const [pending, setPending] = useState<TPrincipal[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const refuseIncomplete = useRefuseIncomplete();

  const scheduleScope = rule?.scope_type === 'schedule';
  const scopeChoices = event.scope_types.filter(
    (type): type is Exclude<TTarsNotificationScopeType, 'schedule'> => type !== 'schedule',
  );
  const knowledgeBases = useTarsKnowledgeBasesQuery({
    enabled: !scheduleScope && form.scopeType === 'knowledge_base',
  });
  const knowledgeOptions = useMemo(() => {
    const options = (knowledgeBases.data ?? []).map((kb) => ({ value: kb.id, label: kb.name }));
    const current = rule?.scope_type === 'knowledge_base' ? rule.scope : null;
    if (current?.id != null && !options.some((option) => option.value === current.id)) {
      options.push({
        value: current.id,
        label: current.name ?? localize('com_ui_tars_notif_scope_deleted'),
      });
    }
    return options;
  }, [knowledgeBases.data, rule, localize]);

  const effective = useMemo(
    () => ({ ...form, people: withPeople(form.people, pending) }),
    [form, pending],
  );
  const problems = ruleProblems(effective);
  const shown: Partial<Record<RuleProblem, TranslationKeys>> = submitted ? problems : {};
  const update = (patch: Partial<RuleForm>) => setForm((current) => ({ ...current, ...patch }));

  const submit = () => {
    setSubmitted(true);
    if (refuseIncomplete(problems, mainRef.current)) {
      return;
    }
    const data = toRuleInput(effective, event.code);
    if (scheduleScope) {
      delete data.scope_type;
      delete data.scope_id;
    }
    save.mutate(
      { id: rule?.id, data },
      {
        onSuccess: () => {
          showToast({
            message: localize(
              rule == null ? 'com_ui_tars_notif_rule_created' : 'com_ui_tars_notif_rule_saved',
            ),
            status: 'success',
          });
          onClose();
        },
      },
    );
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && !save.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize(
          rule == null ? 'com_ui_tars_notif_rule_add' : 'com_ui_tars_notif_rule_edit',
        )}
        description={event.name}
        showCloseButton={true}
        className={DIALOG_LAYOUT}
        mainClassName="min-h-0 flex-1 overflow-y-auto"
        main={
          <div ref={mainRef} className="space-y-5 pr-1 pb-2">
            <Section title={localize('com_ui_tars_notif_rule_basic')}>
              <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
                <div>
                  <Label htmlFor={nameId}>{localize('com_ui_tars_notif_rule_name')}</Label>
                  <Input
                    id={nameId}
                    className="mt-1"
                    value={form.name}
                    maxLength={RULE_NAME_LIMIT}
                    placeholder={localize('com_ui_tars_notif_rule_name_placeholder')}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                  <Problem messageKey={shown.name} />
                </div>
                <div className="flex items-center gap-2 pb-2">
                  <Switch
                    id={`${nameId}-enabled`}
                    aria-labelledby={`${nameId}-enabled-label`}
                    checked={form.isEnabled}
                    onCheckedChange={(checked) => update({ isEnabled: checked })}
                  />
                  <Label id={`${nameId}-enabled-label`} htmlFor={`${nameId}-enabled`}>
                    {localize('com_ui_tars_notif_rule_enabled')}
                  </Label>
                </div>
              </div>
            </Section>

            <Section
              title={localize('com_ui_tars_notif_rule_when')}
              hint={localize('com_ui_tars_notif_rule_when_hint')}
            >
              <div className="space-y-2">
                <Label id={scopeId}>{localize('com_ui_tars_notif_rule_scope')}</Label>
                {scheduleScope && rule != null ? (
                  <p className="text-text-primary text-sm">
                    {scopeText(rule.scope, localize)}
                    <span className="text-text-secondary block text-xs">
                      {localize('com_ui_tars_notif_rule_scope_schedule_hint')}
                    </span>
                  </p>
                ) : (
                  <>
                    {scopeChoices.length > 1 ? (
                      <Radio
                        aria-labelledby={scopeId}
                        options={scopeChoices.map((type) => ({
                          value: type,
                          label: localize(SCOPE_LABEL_KEYS[type]),
                        }))}
                        value={form.scopeType}
                        onChange={(value) =>
                          update({
                            scopeType: value as TTarsNotificationScopeType,
                            scopeId: value === rule?.scope_type ? rule.scope_id : null,
                          })
                        }
                      />
                    ) : (
                      <p className="text-text-primary text-sm">
                        {localize(SCOPE_LABEL_KEYS[form.scopeType])}
                      </p>
                    )}
                    {form.scopeType === 'knowledge_base' && (
                      <div className="space-y-1">
                        <Label htmlFor={`${scopeId}-kb`}>
                          {localize('com_ui_tars_notif_rule_kb')}
                          <RequiredMark />
                        </Label>
                        <Picker
                          id={`${scopeId}-kb`}
                          options={knowledgeOptions}
                          selected={form.scopeId != null ? [form.scopeId] : []}
                          onChange={(values) => update({ scopeId: values[0] ?? null })}
                          placeholder={localize(
                            knowledgeBases.isLoading
                              ? 'com_ui_loading'
                              : 'com_ui_tars_notif_rule_pick_kb',
                          )}
                          single
                        />
                      </div>
                    )}
                  </>
                )}
                <Problem messageKey={shown.scope} />
              </div>

              <TimingFields
                event={event}
                outcomes={form.outcomes}
                notifyMode={form.notifyMode}
                onOutcomesChange={(outcomes) => update({ outcomes })}
                onNotifyModeChange={(notifyMode) => update({ notifyMode })}
                problem={shown.outcomes}
              />
            </Section>

            <Section
              title={localize('com_ui_tars_notif_rule_email')}
              hint={localize('com_ui_tars_notif_rule_email_hint')}
            >
              <div className="flex items-center gap-2">
                <Switch
                  id={`${nameId}-email`}
                  aria-labelledby={`${nameId}-email-label`}
                  checked={form.sendEmail}
                  onCheckedChange={(checked) => update({ sendEmail: checked })}
                />
                <Label id={`${nameId}-email-label`} htmlFor={`${nameId}-email`}>
                  {localize('com_ui_tars_notif_rule_send_email')}
                </Label>
              </div>
              {form.sendEmail && (
                <>
                  <EmailNote email={emailReadiness(channels.email)} />
                  {initial.dropped > 0 && (
                    <Alert variant="info" role="note">
                      {localize('com_ui_tars_notif_rule_dropped', {
                        0: String(initial.dropped),
                      })}
                    </Alert>
                  )}
                  <RecipientsEditor
                    dynamicOptions={event.dynamic_recipients}
                    dynamic={form.dynamic}
                    onDynamicChange={(dynamic) => update({ dynamic })}
                    people={form.people}
                    onPeopleChange={(people) => update({ people })}
                    onPendingChange={setPending}
                    emails={form.emails}
                    onEmailsChange={(emails) => update({ emails })}
                  />
                  <Problem messageKey={shown.recipients} />
                </>
              )}
            </Section>

            <Section
              title={localize('com_ui_tars_notif_rule_teams')}
              hint={localize('com_ui_tars_notif_rule_teams_hint')}
              required={!form.sendEmail}
            >
              <TeamsChecklist
                channels={channels.teams.map((channel) => ({
                  id: channel.id,
                  name: channel.name,
                  description: channel.description,
                  state: channelState(channel),
                }))}
                value={form.teams}
                onChange={(teams) => update({ teams })}
                emptyText={localize('com_ui_tars_notif_rule_teams_empty')}
              />
              <Problem messageKey={shown.delivery} />
            </Section>

            {save.isError && (
              <Alert variant="error">
                {errorMessage(save.error) ?? localize('com_ui_tars_admin_error')}
              </Alert>
            )}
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
