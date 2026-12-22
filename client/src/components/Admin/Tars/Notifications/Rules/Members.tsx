import { Fragment, useState } from 'react';
import { Button } from '@librechat/client';
import type { TTarsNotificationDynamicMember } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

/** Names shown before the rest fold behind 顯示全部. */
export const MEMBER_PREVIEW = 5;

/** What each dynamic recipient means, for a rule whose scope leaves its people unknown. */
export const DYNAMIC_DEFINITION_KEYS: Partial<Record<string, TranslationKeys>> = {
  kb_managers: 'com_ui_tars_notif_rule_dynamic_def_kb_managers',
  schedule_creator: 'com_ui_tars_notif_rule_dynamic_def_schedule_creator',
  system_admins: 'com_ui_tars_notif_rule_dynamic_def_system_admins',
  target_user: 'com_ui_tars_notif_rule_dynamic_def_target_user',
};

export const receivesEmail = (member: TTarsNotificationDynamicMember): boolean =>
  member.status === 'active' && member.has_email;

function noteKey(member: TTarsNotificationDynamicMember): TranslationKeys | null {
  if (member.status === 'inactive') {
    return 'com_ui_tars_notif_rule_dynamic_inactive';
  }
  if (!member.has_email) {
    return 'com_ui_tars_notif_rule_dynamic_no_email';
  }
  return null;
}

function MemberName({ member }: { member: TTarsNotificationDynamicMember }) {
  const localize = useLocalize();
  if (member.status === 'missing' || member.name == null) {
    return (
      <span className="text-text-secondary">
        {localize('com_ui_tars_notif_rule_dynamic_deleted')}
      </span>
    );
  }
  const note = noteKey(member);
  return (
    <span>
      {member.name}
      {note != null && <span className="text-text-secondary">{localize(note)}</span>}
    </span>
  );
}

/**
 * The people a dynamic recipient (知識庫管理者 …) stands for right now, each with why mail
 * would not reach them; past {@link MEMBER_PREVIEW} names the rest fold behind 顯示全部.
 */
export default function DynamicMembers({ members }: { members: TTarsNotificationDynamicMember[] }) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);

  if (members.length === 0) {
    return (
      <span className="text-text-secondary">{localize('com_ui_tars_notif_rule_dynamic_none')}</span>
    );
  }

  const folds = members.length > MEMBER_PREVIEW;
  const shown = folds && !expanded ? members.slice(0, MEMBER_PREVIEW) : members;
  const unreachable = members.filter((member) => !receivesEmail(member)).length;
  const count = { 0: String(members.length) };

  return (
    <span>
      {shown.map((member, index) => (
        <Fragment key={member.id}>
          {index > 0 && '、'}
          <MemberName member={member} />
        </Fragment>
      ))}
      {folds && !expanded && ` ${localize('com_ui_tars_notif_rule_dynamic_more', count)}`}
      {(expanded || !folds) &&
        members.length > 1 &&
        localize('com_ui_tars_notif_rule_dynamic_total', count)}
      {unreachable > 0 && members.length > 1 && (
        <span className="text-text-secondary">
          {' · '}
          {localize('com_ui_tars_notif_rule_dynamic_unreachable', { 0: String(unreachable) })}
        </span>
      )}
      {folds && (
        <Button
          type="button"
          variant="link-accent"
          size="bare-xs"
          className="ml-2"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {localize(expanded ? 'com_ui_collapse' : 'com_ui_show_all')}
        </Button>
      )}
    </span>
  );
}
