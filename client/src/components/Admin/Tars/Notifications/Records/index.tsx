import { useState } from 'react';
import { Radio } from '@librechat/client';
import type { TTarsNotificationEventCounts } from 'librechat-data-provider';
import type { ComponentProps } from 'react';
import type { RecordJump, RecordFilters } from './helpers';
import { useTarsNotificationEventsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import Dispatches from './Dispatches';
import DispatchSheet from './Detail';
import EventNav from '../Events';
import Logs from './Logs';

type View = 'dispatches' | 'logs';

/** How many records an event has under the other filters: failures in red, else the total. */
function EventCount({ counts }: { counts?: { total: number; failed: number } }) {
  const localize = useLocalize();
  if (counts == null || counts.total === 0) {
    return null;
  }
  const label = localize('com_ui_tars_notif_record_event_counts', {
    0: String(counts.total),
    1: String(counts.failed),
  });
  const failed = counts.failed > 0;
  return (
    <span
      title={label}
      className={
        failed
          ? 'bg-status-error-subtle text-status-error rounded-full px-2 py-0.5 text-xs font-medium tabular-nums'
          : 'bg-surface-tertiary text-text-secondary rounded-full px-2 py-0.5 text-xs tabular-nums'
      }
    >
      <span aria-hidden>{failed ? counts.failed : counts.total}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * 發送紀錄: the notifications events raised, or every delivery to one recipient, beside the
 * events as on 通知規則 and 通知範本. The event, channel and period carry over between the two
 * lists; either opens a notification's record beside the list, where failed deliveries can be resent.
 */
export default function RecordsTab({ jump }: { jump?: RecordJump }) {
  const localize = useLocalize();
  const events = useTarsNotificationEventsQuery();
  const [view, setView] = useState<View>(jump != null ? 'logs' : 'dispatches');
  const [filters, setFilters] = useState<RecordFilters>({
    event: '',
    channel: 'all',
    range: jump?.range ?? '30',
  });
  const [logPreset, setLogPreset] = useState<ComponentProps<typeof Logs>['initial']>(
    jump != null ? { status: jump.status, kind: 'live' } : undefined,
  );
  const [counts, setCounts] = useState<TTarsNotificationEventCounts | undefined>();
  const [openId, setOpenId] = useState<string | null>(null);

  const update = (patch: Partial<RecordFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));
  const shared = { filters, onFilters: update, onCounts: setCounts, onOpen: setOpenId };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-secondary max-w-3xl flex-1 text-sm">
          {localize('com_ui_tars_notif_records_intro')}
        </p>
        <Radio
          aria-label={localize('com_ui_tars_notif_tab_records')}
          size="sm"
          options={[
            { value: 'dispatches', label: localize('com_ui_tars_notif_records_dispatches') },
            { value: 'logs', label: localize('com_ui_tars_notif_records_logs') },
          ]}
          value={view}
          onChange={(value) => {
            setView(value as View);
            setLogPreset(undefined);
          }}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6">
        <EventNav
          events={events.data ?? []}
          selected={filters.event}
          onSelect={(event) => update({ event })}
          badge={(event) => <EventCount counts={counts?.[event.code]} />}
          all={{ label: localize('com_ui_tars_notif_records_all_events') }}
        />
        <div className="min-w-0">
          {view === 'dispatches' ? (
            <Dispatches {...shared} />
          ) : (
            <Logs {...shared} initial={logPreset} />
          )}
        </div>
      </div>
      {openId != null && <DispatchSheet dispatchId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
