import { History, X } from 'lucide-react';
import { IconButton } from '@librechat/client';
import type { TConversation } from 'librechat-data-provider';
import type { ReplayCarried, ReplayPlan } from './state';
import useDifferences from './useDifferences';
import { useLocalize } from '~/hooks';
import useReplay from './useReplay';
import usePicks from './usePicks';

/** Reminds the reader, above the composer, what their replay holds until they send its question. */
export default function ReplayNotice({
  conversationId,
  conversation,
  sending,
}: {
  conversationId: string;
  conversation: TConversation | null;
  sending: boolean;
}) {
  const { pending, activePlan, dismiss } = useReplay(conversationId, sending);
  usePicks(activePlan, conversationId, conversation);
  return pending ? (
    <Reminder plan={pending.plan} carried={pending.carried} onDismiss={dismiss} />
  ) : null;
}

function Reminder({
  plan,
  carried: { messages, toolCalls, files, memories },
  onDismiss,
}: {
  plan: ReplayPlan;
  carried: ReplayCarried;
  onDismiss: () => void;
}) {
  const localize = useLocalize();
  const differences = useDifferences(plan);
  const items = [
    localize('com_ui_tars_replay_carried_settings'),
    messages > 0 && localize('com_ui_tars_replay_carried_history', { count: messages }),
    toolCalls > 0 && localize('com_ui_tars_replay_carried_tools', { count: toolCalls }),
    files > 0 && localize('com_ui_tars_replay_carried_files', { count: files }),
    memories > 0 && localize('com_ui_tars_replay_carried_memory', { count: memories }),
  ].filter(Boolean);

  return (
    <div role="status" className="mb-1 flex w-full items-start gap-2 ps-3 pe-1 text-xs">
      <History className="text-text-secondary mt-1.5 size-4 shrink-0" aria-hidden />
      <div className="text-text-secondary min-w-0 flex-1 space-y-0.5 py-1.5">
        <p>
          <span className="text-text-primary me-2 font-medium">
            {localize('com_ui_tars_replay_title')}
          </span>
          {localize('com_ui_tars_replay_carried', {
            items: items.join(localize('com_ui_tars_audit_trace_list_separator')),
          })}
        </p>
        {differences.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <IconButton size="sm" label={localize('com_ui_dismiss')} onClick={onDismiss}>
        <X className="size-4" aria-hidden />
      </IconButton>
    </div>
  );
}
