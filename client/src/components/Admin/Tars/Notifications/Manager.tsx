import { useState } from 'react';
import { Info, Settings2 } from 'lucide-react';
import {
  Alert,
  Button,
  Spinner,
  Tabs,
  TabsList,
  TabsContent,
  TabsTrigger,
  useToastContext,
} from '@librechat/client';
import type { RecordJump, RecordRange } from './Records/helpers';
import {
  useTarsNotificationOverviewQuery,
  useUpdateTarsNotificationSettingsMutation,
} from '~/data-provider';
import NotificationSettingsDialog from './Settings';
import NotificationSummary from './Summary';
import { errorMessage } from './helpers';
import TemplatesTab from './Templates';
import LoadFailed from './LoadFailed';
import { useLocalize } from '~/hooks';
import ChannelsTab from './Channels';
import RecordsTab from './Records';
import RulesTab from './Rules';

const RANGES = new Set<string>(['7', '30', '90']);

/** 通知設定: the overview cards and module switches, then the channel, rule, template and record tabs. */
export default function NotificationsManager() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const overview = useTarsNotificationOverviewQuery();
  const update = useUpdateTarsNotificationSettingsMutation();
  const [editingSettings, setEditingSettings] = useState(false);
  const [tab, setTab] = useState('channels');
  const [jump, setJump] = useState<RecordJump | null>(null);
  const settings = overview.data?.settings;

  if (overview.isError) {
    return <LoadFailed onRetry={() => void overview.refetch()} />;
  }

  const turnOn = () =>
    update.mutate(
      { enabled: true },
      {
        onSuccess: () =>
          showToast({ message: localize('com_ui_tars_notif_turned_on'), status: 'success' }),
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  const openRecent = (status: RecordJump['status'], days: number) => {
    const range = String(days);
    setJump({
      status,
      range: RANGES.has(range) ? (range as RecordRange) : 'all',
      nonce: Date.now(),
    });
    setTab('records');
  };
  const switchTab = (next: string) => {
    setTab(next);
    if (next !== 'records') {
      setJump(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="-mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="text-text-secondary text-sm">{localize('com_ui_tars_notif_description')}</p>
          {settings?.enabled === true && settings.site_url === '' && (
            <button
              type="button"
              title={localize('com_ui_tars_notif_no_site_url')}
              onClick={() => setEditingSettings(true)}
              className="bg-status-info-subtle text-status-info focus-visible:ring-ring-primary inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              <Info className="size-3.5" aria-hidden />
              {localize('com_ui_tars_notif_no_site_url_short')}
            </button>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={settings == null}
          onClick={() => setEditingSettings(true)}
        >
          <Settings2 className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_tars_notif_settings_title')}
        </Button>
      </div>

      {settings?.enabled === false && (
        <Alert variant="warning" role="note">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-[14rem] flex-1">{localize('com_ui_tars_notif_disabled_notice')}</p>
            <Button variant="outline" size="xs" onClick={turnOn} disabled={update.isLoading}>
              {update.isLoading ? (
                <Spinner className="size-3.5" />
              ) : (
                localize('com_ui_tars_notif_turn_on')
              )}
            </Button>
          </div>
        </Alert>
      )}

      <NotificationSummary
        overview={overview.data}
        loading={overview.isLoading}
        onOpenRecent={openRecent}
      />

      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList variant="underline">
          <TabsTrigger value="channels" variant="underline">
            {localize('com_ui_tars_notif_tab_channels')}
          </TabsTrigger>
          <TabsTrigger value="rules" variant="underline">
            {localize('com_ui_tars_notif_tab_rules')}
          </TabsTrigger>
          <TabsTrigger value="templates" variant="underline">
            {localize('com_ui_tars_notif_tab_templates')}
          </TabsTrigger>
          <TabsTrigger value="records" variant="underline">
            {localize('com_ui_tars_notif_tab_records')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="channels" flush className="mt-4">
          <ChannelsTab />
        </TabsContent>
        <TabsContent value="rules" flush className="mt-4">
          <RulesTab />
        </TabsContent>
        <TabsContent value="templates" flush className="mt-4">
          <TemplatesTab />
        </TabsContent>
        <TabsContent value="records" flush className="mt-4">
          <RecordsTab key={jump?.nonce ?? 0} jump={jump ?? undefined} />
        </TabsContent>
      </Tabs>

      {editingSettings && settings != null && (
        <NotificationSettingsDialog settings={settings} onClose={() => setEditingSettings(false)} />
      )}
    </div>
  );
}
