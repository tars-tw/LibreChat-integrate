import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, Button, Switch, useToastContext } from '@librechat/client';
import { Plus, Pencil, Trash2, ShieldCheck, MessagesSquare } from 'lucide-react';
import type { TTarsTeamsChannel } from 'librechat-data-provider';
import {
  useSaveTarsTeamsChannelMutation,
  useDeleteTarsTeamsChannelMutation,
} from '~/data-provider';
import { CHANNEL_STATES, TEAMS_KIND_KEYS, channelState, errorMessage } from '../helpers';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import WorkflowDialog, { TeamsHelp } from './Workflow';
import { formatDateTime } from '../../Users/helpers';
import { useLocalize } from '~/hooks';
import VerifyDialog from './Verify';

/** One destination: what it is, whether a card was confirmed there, and who sends to it. */
function TeamsRow({
  channel,
  onVerify,
  onEdit,
  onDelete,
}: {
  channel: TTarsTeamsChannel;
  onVerify: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const save = useSaveTarsTeamsChannelMutation();
  const state = CHANNEL_STATES[channelState(channel)];
  const kindKey = TEAMS_KIND_KEYS[channel.config.kind];
  const location = [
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
      <span className="bg-series-2/15 flex size-9 shrink-0 items-center justify-center rounded-lg">
        <MessagesSquare className="text-series-2 size-4.5" aria-hidden />
      </span>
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
      <div className="flex items-center gap-2">
        <Switch
          aria-label={localize('com_ui_tars_notif_channel_toggle')}
          checked={channel.is_enabled}
          disabled={save.isLoading}
          onCheckedChange={toggle}
        />
        <Button variant="outline" size="sm" onClick={onVerify}>
          <ShieldCheck className="icon-sm mr-1" aria-hidden />
          {localize(
            channel.verify_pending
              ? 'com_ui_tars_notif_teams_enter_code'
              : 'com_ui_tars_notif_teams_verify',
          )}
        </Button>
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Pencil className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_edit')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={localize('com_ui_delete')}
          title={localize('com_ui_delete')}
          onClick={onDelete}
        >
          <Trash2 className="icon-sm text-status-error" aria-hidden />
        </Button>
      </div>
    </li>
  );
}

/**
 * The Teams channels and group chats notifications can post to, each through its own
 * Workflows URL. A new or re-pointed destination goes straight to verification, and one
 * a rule still sends to cannot be deleted (pwc_tars names the rules).
 */
export default function TeamsSection({ channels }: { channels: TTarsTeamsChannel[] }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [editing, setEditing] = useState<TTarsTeamsChannel | 'new' | null>(null);
  const [verifying, setVerifying] = useState<TTarsTeamsChannel | null>(null);
  const [deleting, setDeleting] = useState<TTarsTeamsChannel | null>(null);
  const remove = useDeleteTarsTeamsChannelMutation();

  const confirmDelete = () => {
    if (deleting == null) {
      return;
    }
    remove.mutate(deleting.id, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_tars_notif_deleted'), status: 'success' });
        setDeleting(null);
      },
      onError: (error) => {
        showToast({
          message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
          status: 'error',
        });
        setDeleting(null);
      },
    });
  };

  return (
    <section aria-labelledby="tars-notif-teams-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="tars-notif-teams-heading" className="text-text-primary text-base font-semibold">
            {localize('com_ui_tars_notif_card_teams')}
          </h2>
          <p className="text-text-secondary text-sm">{localize('com_ui_tars_notif_teams_intro')}</p>
        </div>
        <Button variant="submit" onClick={() => setEditing('new')}>
          <Plus className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_tars_notif_teams_add')}
        </Button>
      </div>

      {channels.length === 0 ? (
        <div className="border-border-medium text-text-secondary space-y-2 rounded-xl border border-dashed px-4 py-6 text-sm">
          <div className="flex flex-col items-center gap-2 text-center">
            <MessagesSquare className="text-text-tertiary size-8" aria-hidden />
            <p>{localize('com_ui_tars_notif_teams_empty')}</p>
          </div>
          <TeamsHelp />
        </div>
      ) : (
        <ul className="space-y-2">
          {channels.map((channel) => (
            <TeamsRow
              key={channel.id}
              channel={channel}
              onVerify={() => setVerifying(channel)}
              onEdit={() => setEditing(channel)}
              onDelete={() => setDeleting(channel)}
            />
          ))}
        </ul>
      )}

      {editing != null && (
        <WorkflowDialog
          channel={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, needsVerify) => {
            setEditing(null);
            if (needsVerify) {
              setVerifying(saved);
            }
          }}
        />
      )}
      {verifying != null && <VerifyDialog channel={verifying} onClose={() => setVerifying(null)} />}
      {deleting != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_notif_teams_delete_title')}
          message={localize('com_ui_tars_notif_teams_delete_message', { 0: deleting.name })}
          note={
            deleting.rule_count > 0
              ? localize('com_ui_tars_notif_teams_delete_blocked', {
                  0: String(deleting.rule_count),
                })
              : undefined
          }
          confirmLabel={localize('com_ui_delete')}
          destructive
          isBusy={remove.isLoading}
          onConfirm={confirmDelete}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}
