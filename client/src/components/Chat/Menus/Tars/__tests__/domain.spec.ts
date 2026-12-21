import { renderHook } from '@testing-library/react';
import { EModelEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import { useTarsDomain } from '../domain';

const mockNewConversation = jest.fn();
const mockSetConversation = jest.fn();
let mockConversation: Partial<TConversation> | null = null;
let mockMessages: unknown[] = [];

jest.mock('~/Providers/ChatContext', () => ({
  useChatContext: () => ({
    conversation: mockConversation,
    setConversation: mockSetConversation,
    getMessages: () => mockMessages,
  }),
}));
jest.mock('~/data-provider', () => ({
  useTarsDomainsQuery: () => ({ data: [{ id: 100, name: '通用腦' }] }),
}));
jest.mock('~/hooks', () => ({
  useNewConvo: () => ({ newConversation: mockNewConversation }),
}));

/** A custom endpoint, named in librechat.yaml rather than in `EModelEndpoint`. */
const vLLM = 'vLLM' as EModelEndpoint;
const model = { endpoint: vLLM, model: 'Qwen3.6-35B-A3B', agent_id: undefined };

describe('useTarsDomain', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMessages = [];
  });

  it('names a saved agent as the selection and nothing for a model chat', () => {
    mockConversation = { endpoint: EModelEndpoint.agents, agent_id: 'agent_a', domain_id: '100' };
    expect(renderHook(() => useTarsDomain()).result.current.selectedAgentId).toBe('agent_a');

    mockConversation = { endpoint: vLLM, agent_id: 'ephemeral', domain_id: '100' };
    expect(renderHook(() => useTarsDomain()).result.current.selectedAgentId).toBeNull();
  });

  it('leaves an agent for 通用腦 in another conversation of the same project', () => {
    mockConversation = {
      conversationId: 'c-1',
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_a',
      domain_id: '100',
      chatProjectId: 'p-1',
    };
    mockMessages = [{ messageId: 'm-1' }];
    const { result } = renderHook(() => useTarsDomain());

    result.current.selectDomain('100', model);

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({ ...model, domain_id: '100', chatProjectId: 'p-1' }),
    });
  });

  it('starts outside any project when the agent chat was in none', () => {
    mockConversation = {
      conversationId: 'new',
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_a',
      domain_id: '100',
    };
    const { result } = renderHook(() => useTarsDomain());

    result.current.selectDomain('100', model);

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({ chatProjectId: null }),
    });
  });
});
