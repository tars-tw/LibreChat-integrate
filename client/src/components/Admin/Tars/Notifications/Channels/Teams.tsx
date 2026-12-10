import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Chip, useToastContext } from '@librechat/client';
import type { TTarsTeamsChannel } from 'librechat-data-provider';
import type { OpenChannelDialog } from './Dialogs';
import { CHANNEL_STATES, TEAMS_KIND_KEYS, channelState, errorMessage } from '../helpers';
import { useSaveTarsTeamsChannelMutation } from '~/data-provider';
import { formatDateTime } from '../../Users/helpers';
import ChannelActions from './Actions';
import { useLocalize } from '~/hooks';
import ChannelIcon from './Icon';

/**
 * One Teams destination in the channel list: what it is, whether a card was confirmed
 * there, and which rules send to it.
 */
export default function TeamsRow({
  channel,
  open,
}: {
  channel: TTarsTeamsChannel;
  open: OpenChannelDialog;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const save = useSaveTarsTeamsChannelMutation();
  const state = CHANNEL_STATES[channelState(channel)];
  const kindKey = TEAMS_KIND_KEYS[channel.config.kind];
  const location = [
    localize('com_ui_tars_notif_type_teams'),
    kindKey != null ? localize(kindKey) : channel.config.kind,
    channel.config.region || channel.config.environment,
  ]
    .filter((part) => part != null && part !== '')
    .join(' · ');

  const toggle = (checked: boolean) =>
    save.mutate(
      { id: channel.id, data: { is_enabled: checked } },
      {
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  return (
    <li className="border-border-light bg-surface-primary flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border p-4">
      <ChannelIcon kind="teams" />
      <div className="min-w-[12rem] flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-text-primary font-medium">{channel.name}</span>
          <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
        </div>
        {channel.description != null && channel.description !== '' && (
          <p className="text-text-secondary text-sm">{channel.description}</p>
        )}
        <p className="text-text-tertiary text-xs">
          {[
            location,
            channel.verified_at != null
              ? localize('com_ui_tars_notif_verified_at', {
                  0: formatDateTime(channel.verified_at, i18n.language),
                })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="text-text-secondary text-xs">
          {channel.rule_count > 0
            ? localize('com_ui_tars_notif_teams_rules', {
                0: String(channel.rule_count),
                1: channel.rules.join('、'),
              })
            : localize('com_ui_tars_notif_teams_no_rules')}
        </p>
        {channel.last_test_status === 'failed' && channel.last_test_detail?.error != null && (
          <p className="text-status-error text-xs">{channel.last_test_detail.error}</p>
        )}
      </div>
      <ChannelActions
        enabled={channel.is_enabled}
        busy={save.isLoading}
        onToggle={toggle}
        primary={{
          label: localize(
            channel.verify_pending
              ? 'com_ui_tars_notif_teams_enter_code'
              : 'com_ui_tars_notif_teams_verify',
          ),
          icon: <ShieldCheck className="icon-sm mr-1" aria-hidden />,
          onClick: () => open({ kind: 'teamsVerify', channel }),
        }}
        onEdit={() => open({ kind: 'teams', channel })}
        onDelete={() => open({ kind: 'teamsDelete', channel })}
      />
    </li>
  );
}
