import { useMemo, useState } from 'react';
import { useHref } from 'react-router-dom';
import { MessageSquarePlus } from 'lucide-react';
import { SystemRoles } from 'librechat-data-provider';
import { Button, TooltipAnchor, useToastContext } from '@librechat/client';
import type { TTarsMessageTrace, TTarsReplayPicks } from 'librechat-data-provider';
import type { ReplayInclude } from '~/components/Tars/Replay/state';
import { openReplay, REPLAY_PATH } from '~/components/Tars/Replay/session';
import Experimental from '~/components/Tars/Replay/Experimental';
import ReplayDialog from '~/components/Tars/Replay/Dialog';
import { useAuthContext, useLocalize } from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import { summarizeTrace } from './summary';
import { replayPlanOf } from './plan';

/** A trace the panel cannot read has no settings to offer; the body says what went wrong. */
function readPlan(data: TTarsMessageTrace) {
  try {
    return replayPlanOf(summarizeTrace(data));
  } catch {
    return null;
  }
}

/** Opens the turn again in a chat of the reader's own, with what they choose to bring along. */
export default function TraceReplay({ data }: { data: TTarsMessageTrace }) {
  const localize = useLocalize();
  const href = useHref(REPLAY_PATH);
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const shown = startupConfig?.tarsMessageReplayEnabled === true;
  const [choosing, setChoosing] = useState(false);
  const plan = useMemo(() => readPlan(data), [data]);
  /** Only an admin may open an agent nobody shared with them. */
  if (!shown || !plan || (plan.switches == null && user?.role !== SystemRoles.ADMIN)) {
    return null;
  }

  const open = (include: ReplayInclude, picks: TTarsReplayPicks) => {
    const outcome = openReplay({ plan: { ...plan, picks }, include }, href);
    if (outcome === 'opened') {
      setChoosing(false);
      return;
    }
    showToast({
      message: localize(
        outcome === 'blocked' ? 'com_ui_tars_replay_blocked' : 'com_ui_tars_replay_unstored',
      ),
      status: 'error',
    });
  };

  return (
    <>
      <TooltipAnchor
        side="bottom"
        description={`${localize('com_ui_tars_replay_experimental')}${localize('com_ui_tars_audit_trace_inline_separator')}${localize('com_ui_tars_replay_open_desc')}`}
        render={
          <Button variant="quiet" size="xs" onClick={() => setChoosing(true)}>
            <MessageSquarePlus className="size-[1.125rem]" aria-hidden />
            {localize('com_ui_tars_replay_open')}
            <Experimental />
          </Button>
        }
      />
      {choosing && <ReplayDialog plan={plan} onClose={() => setChoosing(false)} onConfirm={open} />}
    </>
  );
}
