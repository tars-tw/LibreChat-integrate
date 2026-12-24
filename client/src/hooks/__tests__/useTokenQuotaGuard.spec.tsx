import { renderHook } from '@testing-library/react';
import { useTarsMyTokenQuotasQuery, useGetAgentByIdQuery } from '~/data-provider';
import useTokenQuotaGuard from '../useTokenQuotaGuard';

jest.mock('~/data-provider', () => ({
  useTarsMyTokenQuotasQuery: jest.fn(),
  useGetAgentByIdQuery: jest.fn(),
}));

const spentGemini = {
  provider: 'gemini',
  limit: 1000,
  used: 1500,
  quota_exceeded: true,
  quota_warning: false,
  unlimited: false,
};

const guard = (conversation: { model?: string; agent_id?: string }, agentModel?: string) => {
  (useTarsMyTokenQuotasQuery as jest.Mock).mockReturnValue({ data: [spentGemini] });
  (useGetAgentByIdQuery as jest.Mock).mockReturnValue({
    data: agentModel == null ? undefined : { model: agentModel },
  });
  return renderHook(() => useTokenQuotaGuard({ model: null, ...conversation })).result.current;
};

describe('useTokenQuotaGuard', () => {
  it('holds a chat to the quota of its own model', () => {
    expect(guard({ model: 'gemini-3.6-flash' }).exceeded).toBe(true);
    expect(guard({ model: 'gpt-5.4-mini' }).exceeded).toBe(false);
  });

  it("holds a saved agent's chat to the quota of the agent's model", () => {
    expect(guard({ agent_id: 'agent_1' }, 'gemini-3.6-flash').exceeded).toBe(true);
    expect(guard({ agent_id: 'agent_1', model: 'gemini-3.6-flash' }, 'gpt-5.4-mini').exceeded).toBe(
      false,
    );
  });
});
