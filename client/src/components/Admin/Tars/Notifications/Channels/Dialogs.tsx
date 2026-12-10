import { useToastContext } from '@librechat/client';
import type { TTarsEmailChannel, TTarsTeamsChannel } from 'librechat-data-provider';
import {
  useDeleteTarsTeamsChannelMutation,
  useDeleteTarsEmailChannelMutation,
} from '~/data-provider';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import { EmailTestDialog } from './Probe';
import { errorMessage } from '../helpers';
import WorkflowDialog from './Workflow';
import { useLocalize } from '~/hooks';
import VerifyDialog from './Verify';
import SmtpDialog from './Smtp';

/** The one dialog the channels tab has open; a new channel is `channel: null`. */
export type ChannelDialog =
  | { kind: 'smtp'; channel: TTarsEmailChannel | null }
  | { kind: 'emailTest'; channel: TTarsEmailChannel }
  | { kind: 'emailDelete'; channel: TTarsEmailChannel }
  | { kind: 'teams'; channel: TTarsTeamsChannel | null }
  | { kind: 'teamsVerify'; channel: TTarsTeamsChannel }
  | { kind: 'teamsDelete'; channel: TTarsTeamsChannel };

export type OpenChannelDialog = (dialog: ChannelDialog | null) => void;

function useErrorToast() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  return (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });
}

function EmailDelete({ channel, onClose }: { channel: TTarsEmailChannel; onClose: () => void }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const onError = useErrorToast();
  const remove = useDeleteTarsEmailChannelMutation();

  const confirm = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_tars_notif_deleted'), status: 'success' });
        onClose();
      },
      onError,
    });

  return (
    <ConfirmDialog
      title={localize('com_ui_tars_notif_smtp_delete_title')}
      message={localize('com_ui_tars_notif_smtp_delete_message')}
      note={
        channel.rule_count > 0
          ? localize('com_ui_tars_notif_smtp_delete_note', { 0: String(channel.rule_count) })
          : undefined
      }
      confirmLabel={localize('com_ui_delete')}
      destructive
      isBusy={remove.isLoading}
      onConfirm={confirm}
      onClose={onClose}
    />
  );
}

/** pwc_tars refuses to delete a destination a rule still sends to, and names those rules. */
function TeamsDelete({ channel, onClose }: { channel: TTarsTeamsChannel; onClose: () => void }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const onError = useErrorToast();
  const remove = useDeleteTarsTeamsChannelMutation();

  const confirm = () =>
    remove.mutate(channel.id, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_tars_notif_deleted'), status: 'success' });
        onClose();
      },
      onError: (error) => {
        onError(error);
        onClose();
      },
    });

  return (
    <ConfirmDialog
      title={localize('com_ui_tars_notif_teams_delete_title')}
      message={localize('com_ui_tars_notif_teams_delete_message', { 0: channel.name })}
      note={
        channel.rule_count > 0
          ? localize('com_ui_tars_notif_teams_delete_blocked', { 0: String(channel.rule_count) })
          : undefined
      }
      confirmLabel={localize('com_ui_delete')}
      destructive
      isBusy={remove.isLoading}
      onConfirm={confirm}
      onClose={onClose}
    />
  );
}

/**
 * Hosts whichever channel dialog is open. Saving a channel that still needs proof it
 * delivers goes straight on to that proof: the test mail for SMTP, the code for Teams.
 */
export default function ChannelDialogs({
  dialog,
  open,
}: {
  dialog: ChannelDialog;
  open: OpenChannelDialog;
}) {
  const close = () => open(null);

  switch (dialog.kind) {
    case 'smtp':
      return (
        <SmtpDialog
          channel={dialog.channel}
          onClose={close}
          onSaved={(saved) =>
            open(
              saved.is_enabled && saved.verified_at == null
                ? { kind: 'emailTest', channel: saved }
                : null,
            )
          }
        />
      );
    case 'emailTest':
      return <EmailTestDialog channel={dialog.channel} onClose={close} />;
    case 'emailDelete':
      return <EmailDelete channel={dialog.channel} onClose={close} />;
    case 'teams':
      return (
        <WorkflowDialog
          channel={dialog.channel}
          onClose={close}
          onSaved={(saved, needsVerify) =>
            open(needsVerify ? { kind: 'teamsVerify', channel: saved } : null)
          }
        />
      );
    case 'teamsVerify':
      return <VerifyDialog channel={dialog.channel} onClose={close} />;
    case 'teamsDelete':
      return <TeamsDelete channel={dialog.channel} onClose={close} />;
  }
}
