import type { TEphemeralAgent, TTarsReplayMemory } from 'librechat-data-provider';

/** No longer than any message id, since the request's own value is stored. */
const MAX_ID_CHARS = 128;
/** Well past what pwc_tars recalls for one turn. */
const MAX_MEMORIES = 50;
const MAX_MEMORY_CHARS = 20_000;

/** The part of `tars` in librechat.yaml the replay reads. */
type ReplaySwitch = { messageReplay?: { enabled?: boolean } };

/** The request fields that say a turn replays an audited one. */
export interface TarsReplayRequest {
  body?: { ephemeralAgent?: TEphemeralAgent | null } | null;
  resolvedConversation?: { tarsReplayOf?: string | null } | null;
  config?: { config?: { tars?: ReplaySwitch } | null } | null;
}

/** Whether this deployment offers the replay: yes, unless librechat.yaml turns it off. */
export const isTarsMessageReplayEnabled = (tars?: ReplaySwitch | null): boolean =>
  tars?.messageReplay?.enabled !== false;

export const isReplayId = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_ID_CHARS;

/**
 * The audited message this turn's conversation replays, or null. The conversation keeps it from
 * the first turn on; the request carries it until then. A request's own mark counts only while
 * the replay is offered, but a conversation already marked stays one, so turning the replay off
 * never lets someone else's question into the reader's memory.
 */
export function tarsReplaySource(req: TarsReplayRequest): string | null {
  const requested = isTarsMessageReplayEnabled(req.config?.config?.tars)
    ? req.body?.ephemeralAgent?.tars_replay_of
    : null;
  const id = req.resolvedConversation?.tarsReplayOf || requested;
  return isReplayId(id) ? id : null;
}

/**
 * The audited user's recalled memory, which the reader chose to bring along. It comes from the
 * trace the reader has open and reaches only their own turn, so it is bounded rather than looked
 * up again.
 */
export function tarsReplayMemory(req: TarsReplayRequest): TTarsReplayMemory[] {
  const sent: unknown = req.body?.ephemeralAgent?.tars_replay_memory;
  if (!Array.isArray(sent) || !isTarsMessageReplayEnabled(req.config?.config?.tars)) {
    return [];
  }
  let room = MAX_MEMORY_CHARS;
  return sent.slice(0, MAX_MEMORIES).flatMap((item: Partial<TTarsReplayMemory> | null) => {
    const content = typeof item?.content === 'string' ? item.content.trim().slice(0, room) : '';
    room -= content.length;
    const memory_type = typeof item?.memory_type === 'string' ? item.memory_type : null;
    return content ? [{ memory_type, content }] : [];
  });
}
