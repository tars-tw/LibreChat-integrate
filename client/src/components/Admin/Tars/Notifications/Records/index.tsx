import { useState } from 'react';
import { Radio } from '@librechat/client';
import { useLocalize } from '~/hooks';
import Dispatches from './Dispatches';
import DispatchSheet from './Detail';
import Logs from './Logs';

type View = 'dispatches' | 'logs';

/**
 * 發送紀錄: the notifications events raised, or every delivery to one recipient; either
 * opens a notification's record beside the list, where failed deliveries can be resent.
 */
export default function RecordsTab() {
  const localize = useLocalize();
  const [view, setView] = useState<View>('dispatches');
  const [openId, setOpenId] = useState<string | null>(null);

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
          onChange={(value) => setView(value as View)}
        />
      </div>
      {view === 'dispatches' ? <Dispatches onOpen={setOpenId} /> : <Logs onOpen={setOpenId} />}
      {openId != null && <DispatchSheet dispatchId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
