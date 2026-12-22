import { Bell } from 'lucide-react';
import { Spinner } from '@librechat/client';
import type {
  TTarsNotificationRule,
  TTarsScheduleNotification,
  TTarsNotificationRecipientView,
} from 'librechat-data-provider';
import { useTarsScheduleNotificationQuery } from '~/data-provider';
import { MODE_LABEL_KEYS } from '../../Notifications/Rules/form';
import DynamicMembers from '../../Notifications/Rules/Members';
import { Block, Field, Fields } from '../../Operations/Detail';
import { Blockers, OtherRules } from './Fields';
import { deliveryBlockers } from './form';
import { useLocalize } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

const outcomesText = (data: TTarsScheduleNotification, rule: TTarsNotificationRule): string =>
  data.event.outcomes
    .filter((outcome) => rule.outcomes.includes(outcome.value))
    .map((outcome) => outcome.label)
    .join('、');

const recipientName = (item: TTarsNotificationRecipientView, localize: Localize): string =>
  item.status === 'missing'
    ? localize('com_ui_tars_notif_recipient_deleted')
    : (item.name ?? item.value ?? item.id ?? '');

/**
 * Who the rule mails: each dynamic recipient on its own line with the people it stands for
 * right now, then everyone named directly.
 */
function EmailRecipients({
  rule,
  members,
}: {
  rule: TTarsNotificationRule;
  members: TTarsScheduleNotification['dynamic_members'];
}) {
  const localize = useLocalize();
  if (!rule.send_email) {
    return <>{localize('com_ui_tars_sched_notif_none')}</>;
  }
  const dynamic = rule.recipients_display.filter((item) => item.type === 'dynamic');
  const named = rule.recipients_display.filter((item) => item.type !== 'dynamic');
  return (
    <div className="min-w-0 space-y-1">
      {dynamic.map((item) => {
        const people = item.id != null ? members?.[item.id] : undefined;
        return (
          <p key={item.id ?? item.name}>
            {people == null ? (
              recipientName(item, localize)
            ) : (
              <>
                <span className="text-text-secondary mr-2">{recipientName(item, localize)}</span>
                <DynamicMembers members={people} />
              </>
            )}
          </p>
        );
      })}
      {named.length > 0 && <p>{named.map((item) => recipientName(item, localize)).join('、')}</p>}
    </div>
  );
}

function teamsText(rule: TTarsNotificationRule, localize: Localize): string {
  if (rule.teams_channels.length === 0) {
    return localize('com_ui_tars_sched_notif_none');
  }
  return rule.teams_channels
    .map((channel) => channel.name ?? localize('com_ui_tars_sched_notif_teams_deleted'))
    .join('、');
}

function Body({ data }: { data: TTarsScheduleNotification }) {
  const localize = useLocalize();
  const rule = data.rule;
  if (rule == null || !rule.is_enabled) {
    return (
      <>
        <Fields>
          <Field
            label={localize('com_ui_tars_sched_notif_state')}
            value={localize('com_ui_tars_sched_notif_off')}
            wide
          />
        </Fields>
        <OtherRules data={data} />
      </>
    );
  }
  return (
    <>
      <Blockers blockers={deliveryBlockers(data, rule.send_email)} />
      <Fields>
        <Field
          label={localize('com_ui_tars_notif_rule_outcomes')}
          value={outcomesText(data, rule)}
        />
        <Field
          label={localize('com_ui_tars_notif_rule_mode')}
          value={localize(MODE_LABEL_KEYS[rule.notify_mode])}
        />
        <Field
          label={localize('com_ui_tars_notif_rule_email')}
          value={<EmailRecipients rule={rule} members={data.dynamic_members} />}
          wide
        />
        <Field
          label={localize('com_ui_tars_notif_rule_teams')}
          value={teamsText(rule, localize)}
          wide
        />
      </Fields>
      <OtherRules data={data} />
    </>
  );
}

/** The schedule's notification settings in its detail panel; they are changed in 編輯. */
export default function ScheduleNotificationBlock({ scheduleId }: { scheduleId: string }) {
  const localize = useLocalize();
  const query = useTarsScheduleNotificationQuery(scheduleId);
  const body = () => {
    if (query.isLoading) {
      return <Spinner className="size-4" />;
    }
    if (query.data == null) {
      return (
        <p className="text-text-secondary text-sm">
          {localize('com_ui_tars_sched_notif_load_failed')}
        </p>
      );
    }
    return <Body data={query.data} />;
  };
  return (
    <Block
      icon={Bell}
      tint="bg-series-5/15 text-series-5"
      title={localize('com_ui_tars_sched_notif')}
    >
      {body()}
    </Block>
  );
}
