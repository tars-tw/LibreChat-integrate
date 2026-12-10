import { useState } from 'react';
import { Spinner } from '@librechat/client';
import type { ChannelDialog } from './Dialogs';
import { useTarsNotificationChannelsQuery } from '~/data-provider';
import { AddMenu, EmailMissing, EmptyChoices } from './Add';
import ChannelDialogs from './Dialogs';
import LoadFailed from '../LoadFailed';
import { useLocalize } from '~/hooks';
import EmailRow from './Email';
import TeamsRow from './Teams';

/**
 * 發送管道: one list of the SMTP account and every Teams destination, added from
 * 「新增管道」. With none yet, the two kinds are offered side by side instead.
 */
export default function ChannelsTab() {
  const localize = useLocalize();
  const channels = useTarsNotificationChannelsQuery();
  const [dialog, setDialog] = useState<ChannelDialog | null>(null);

  if (channels.isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (channels.isError || channels.data == null) {
    return <LoadFailed onRetry={() => void channels.refetch()} />;
  }

  const { email, teams } = channels.data;
  const empty = email == null && teams.length === 0;
  const addEmail = () => setDialog({ kind: 'smtp', channel: null });
  const addTeams = () => setDialog({ kind: 'teams', channel: null });

  return (
    <section className="space-y-3" aria-label={localize('com_ui_tars_notif_tab_channels')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-secondary max-w-3xl min-w-[14rem] flex-1 text-sm">
          {localize('com_ui_tars_notif_channels_intro')}
        </p>
        {!empty && <AddMenu hasEmail={email != null} onAddEmail={addEmail} onAddTeams={addTeams} />}
      </div>

      {empty ? (
        <EmptyChoices onAddEmail={addEmail} onAddTeams={addTeams} />
      ) : (
        <ul className="space-y-2">
          {email != null && <EmailRow channel={email} open={setDialog} />}
          {teams.map((channel) => (
            <TeamsRow key={channel.id} channel={channel} open={setDialog} />
          ))}
        </ul>
      )}
      {!empty && email == null && <EmailMissing onAdd={addEmail} />}

      {dialog != null && <ChannelDialogs dialog={dialog} open={setDialog} />}
    </section>
  );
}
