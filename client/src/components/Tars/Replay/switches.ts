import type { TEphemeralAgent } from 'librechat-data-provider';
import type { ReplayCarried, ReplayPlan } from './state';

/** The switches a replayed turn runs with, marked with the message it replays. */
export function replaySwitches(
  { messageId, switches, ragSelection, memory }: ReplayPlan,
  { memories }: ReplayCarried,
): TEphemeralAgent {
  return {
    ...switches,
    ...(ragSelection && { tars_rag_selection: ragSelection }),
    ...(memories > 0 && { tars_replay_memory: memory }),
    tars_replay_of: messageId,
  };
}
