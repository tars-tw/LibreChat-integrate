import { Spinner } from '@librechat/client';
import { useTarsNotificationChannelsQuery } from '~/data-provider';
import LoadFailed from '../LoadFailed';
import EmailSection from './Email';
import TeamsSection from './Teams';

/** 發送管道: the one SMTP account, then every Teams destination. */
export default function ChannelsTab() {
  const channels = useTarsNotificationChannelsQuery();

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

  return (
    <div className="space-y-8">
      <EmailSection channel={channels.data.email} />
      <TeamsSection channels={channels.data.teams} />
    </div>
  );
}
