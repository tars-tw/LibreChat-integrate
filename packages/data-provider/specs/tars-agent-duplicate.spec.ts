import request from '../src/request';
import { duplicateAgent } from '../src/data-service';

afterEach(() => jest.restoreAllMocks());

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

it('sends the browser time zone so the copy is stamped in local time', async () => {
  const post = jest.spyOn(request, 'post').mockResolvedValue({ agent: {}, actions: [] });
  await duplicateAgent({ agent_id: 'agent_a' });
  expect(post).toHaveBeenCalledWith('/api/agents/agent_a/duplicate', {
    timeZone: browserZone(),
  });
});

it('sends a caller-chosen time zone as is', async () => {
  const post = jest.spyOn(request, 'post').mockResolvedValue({ agent: {}, actions: [] });
  await duplicateAgent({ agent_id: 'agent_a', timeZone: 'Asia/Taipei' });
  expect(post.mock.calls[0][1]).toEqual({ timeZone: 'Asia/Taipei' });
});
