import type { GetReplayMessages } from './thread';
import { copyTarsReplayThread, fileIdsOf } from './thread';

type Stored = Awaited<ReturnType<GetReplayMessages>>;

it('skips the parts of a stored message that cannot be read', () => {
  expect(fileIdsOf([null, {}, { file_id: 'f-1' }])).toEqual(['f-1']);
  const reply = {
    messageId: 'a-1',
    isCreatedByUser: false,
    text: 'Done',
    content: [
      null,
      { type: 'tool_call', tool_call: 'broken' },
      { type: 'tool_call', tool_call: { id: 't-1', name: 'search', args: '{}', output: 'found' } },
    ],
  };
  const [copy] = copyTarsReplayThread([reply] as unknown as Stored, { tools: true });
  expect(copy.content).toHaveLength(1);
});
