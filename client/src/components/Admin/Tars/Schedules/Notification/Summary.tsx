import { Bell } from 'lucide-react';
import { Spinner } from '@librechat/client';
import type { TTarsScheduleNotification, TTarsNotificationRule } from 'librechat-data-provider';
import { useTarsScheduleNotificationQuery } from '~/data-provider';
import { MODE_LABEL_KEYS } from '../../Notifications/Rules/form';
import { Block, Field, Fields } from '../../Operations/Detail';
import { Blockers, OtherRules } from './Fields';
import { useLocalize } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

const outcomesText = (data: TTarsScheduleNotification, rule: TTarsNotificationRule): string =>
  data.event.outcomes
    .filter((outcome) => rule.outcomes.includes(outcome.value))
    .map((outcome) => outcome.label)
    .join('、');

function emailText(rule: TTarsNotificationRule, localize: Localize): string {
  if (!rule.send_email) {
    return localize('com_ui_tars_sched_notif_none');
  }
  return rule.recipients_display
    .map((item) =>
      item.status === 'missing'
        ? localize('com_ui_tars_notif_recipient_deleted')
        : (item.name ?? item.value ?? item.id ?? ''),
    )
    .join('、');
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
      <Blockers data={data} />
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
          value={emailText(rule, localize)}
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
