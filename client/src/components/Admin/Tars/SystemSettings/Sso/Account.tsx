import { useState } from 'react';
import { Chip } from '@librechat/client';
import { Ban, UserX, Network, UserPlus, UserCheck, ShieldAlert, TriangleAlert } from 'lucide-react';
import type { TTarsWhitelistAccount, TTarsWhitelistGroup } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { WhitelistStatus } from './rows';
import { accountStatus } from './rows';
import { useLocalize } from '~/hooks';

type ChipTone = React.ComponentProps<typeof Chip>['tone'];

type StatusStyle = {
  labelKey: TranslationKeys;
  icon: LucideIcon;
  tone: ChipTone;
};

/** Every status pairs its colour with an icon and a word, so none is told by colour alone. */
export const STATUS_STYLE: Record<WhitelistStatus, StatusStyle> = {
  none: { labelKey: 'com_ui_tars_sso_account_none', icon: UserPlus, tone: 'warning' },
  active: { labelKey: 'com_ui_tars_users_enabled', icon: UserCheck, tone: 'success' },
  inactive: { labelKey: 'com_ui_tars_users_disabled', icon: Ban, tone: 'neutral' },
  conflict: { labelKey: 'com_ui_tars_sso_account_conflict', icon: TriangleAlert, tone: 'warning' },
  missing: { labelKey: 'com_ui_tars_sso_whitelist_not_found', icon: UserX, tone: 'warning' },
};

/** An account of the same name that is not this person's, in orange so it never reads as "not created". */
function ConflictStatus({ account }: { account: TTarsWhitelistAccount }) {
  const localize = useLocalize();

  return (
    <span
      className="flex flex-col items-start gap-1"
      title={localize('com_ui_tars_sso_account_conflict_hint')}
    >
      <span className="border-accent-primary bg-accent-primary/10 text-text-primary inline-flex min-h-6 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium">
        <TriangleAlert className="text-accent-primary size-3.5 shrink-0" aria-hidden="true" />
        {localize('com_ui_tars_sso_account_conflict')}
      </span>
      <span className="text-text-secondary text-xs break-words">
        {account.state === 'other_ad'
          ? localize('com_ui_tars_sso_account_other_ad', { name: account.ad_name ?? '' })
          : localize('com_ui_tars_sso_account_local')}
      </span>
    </span>
  );
}

/** Whether the whitelisted person has a TARS account, and whose it is when it is not theirs. */
export function AccountStatus({ account }: { account: TTarsWhitelistAccount }) {
  const localize = useLocalize();
  const status = accountStatus(account.state);
  if (status === 'conflict') {
    return <ConflictStatus account={account} />;
  }
  const { labelKey, icon: Icon, tone } = STATUS_STYLE[status];

  return (
    <Chip tone={tone} leading={<Icon className="size-3.5 shrink-0" aria-hidden="true" />}>
      {localize(labelKey)}
    </Chip>
  );
}

const groupTone = (group: TTarsWhitelistGroup): ChipTone => {
  if (!group.enabled) {
    return 'surface';
  }
  if (group.admin) {
    return 'error';
  }
  return group.synced ? 'neutral' : 'info';
};

function GroupChip({ group }: { group: TTarsWhitelistGroup }) {
  const localize = useLocalize();
  const notes = [
    group.admin && localize('com_ui_tars_sso_group_admin'),
    group.synced && localize('com_ui_tars_sso_group_synced'),
    !group.enabled && localize('com_ui_tars_sso_group_disabled'),
  ].filter(Boolean);
  const label = group.enabled
    ? group.name
    : `${group.name} · ${localize('com_ui_tars_users_disabled')}`;

  return (
    <Chip
      size="xs"
      tone={groupTone(group)}
      title={[group.name, ...notes].join('\n')}
      leading={
        <>
          {group.admin && (
            <ShieldAlert
              className="size-3 shrink-0"
              role="img"
              aria-label={localize('com_ui_tars_sso_group_admin')}
            />
          )}
          {group.synced && (
            <Network
              className="size-3 shrink-0"
              role="img"
              aria-label={localize('com_ui_tars_sso_group_synced')}
            />
          )}
        </>
      }
    >
      {label}
    </Chip>
  );
}

/** What one row shows before the rest folds behind a "+N" button; a single extra is just shown. */
const VISIBLE_GROUPS = 2;

/** Admin groups first, as the ones to notice, then hand-made ones, then those AD manages. */
const groupRank = (group: TTarsWhitelistGroup): number => {
  if (group.admin) {
    return 0;
  }
  return group.synced ? 2 : 1;
};

export function AccountGroups({ account }: { account: TTarsWhitelistAccount }) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);
  const { state, groups } = account;

  if (state !== 'active' && state !== 'inactive') {
    return <span className="text-text-secondary">—</span>;
  }
  if (groups.length === 0) {
    return (
      <span className="text-text-secondary text-xs">{localize('com_ui_tars_sso_group_none')}</span>
    );
  }

  const ordered = [...groups].sort((a, b) => groupRank(a) - groupRank(b));
  const extra = ordered.length - VISIBLE_GROUPS;
  const hidden = extra > 1 ? extra : 0;
  const visible = expanded || hidden === 0 ? ordered : ordered.slice(0, VISIBLE_GROUPS);

  return (
    <span className="flex flex-wrap items-center gap-1">
      {visible.map((group) => (
        <GroupChip key={group.id} group={group} />
      ))}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            expanded
              ? localize('com_ui_tars_sso_group_show_less')
              : localize('com_ui_tars_sso_group_show_more', { count: hidden })
          }
          title={ordered.map((group) => group.name).join('\n')}
          onClick={() => setExpanded(!expanded)}
          className="text-text-secondary hover:bg-surface-tertiary hover:text-text-primary h-5 rounded-full px-1.5 text-xs"
        >
          {expanded ? localize('com_ui_tars_sso_group_show_less') : `+${hidden}`}
        </button>
      )}
    </span>
  );
}
