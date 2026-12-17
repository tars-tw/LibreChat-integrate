import type { TarsReplayRequest } from './source';
import { applyResumeRequest, pickResumeContext } from '~/agents/hitl/policy';
import { tarsReplayMemory, tarsReplaySource } from './source';

const off = { config: { tars: { messageReplay: { enabled: false } } } };
const marked = {
  ephemeralAgent: {
    tars_replay_of: 'm-0',
    tars_replay_memory: [{ memory_type: 'profile', content: 'Prefers tables' }],
  },
};

describe('tarsReplaySource', () => {
  it("ignores a request's own mark and memory while the replay is turned off", () => {
    expect(tarsReplaySource({ body: marked })).toBe('m-0');
    expect(tarsReplayMemory({ body: marked })).toHaveLength(1);
    expect(tarsReplaySource({ body: marked, config: off })).toBeNull();
    expect(tarsReplayMemory({ body: marked, config: off })).toEqual([]);
  });

  it('keeps a conversation that is already a replay one, even then', () => {
    const resolvedConversation = { tarsReplayOf: 'm-0' };
    expect(tarsReplaySource({ resolvedConversation, config: off })).toBe('m-0');
  });

  /** A first turn that pauses has not been mirrored, so no conversation holds its mark yet. */
  it('survives a pause for human review on the first turn', () => {
    const resumed = { body: { conversationId: 'c-1' }, resolvedConversation: {} };
    applyResumeRequest(resumed, pickResumeContext(marked));
    expect(tarsReplaySource(resumed as TarsReplayRequest)).toBe('m-0');
  });
});
