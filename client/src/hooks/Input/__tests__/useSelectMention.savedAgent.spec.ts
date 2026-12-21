import { renderHook } from '@testing-library/react';
import { Constants, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TEndpointsConfig } from 'librechat-data-provider';
import useSelectMention from '../useSelectMention';

jest.mock('recoil', () => ({
  useRecoilValue: (key: string) => (key === 'modularChat' ? true : []),
}));
jest.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams()] }));
jest.mock('~/hooks', () => ({
  useDefaultConvo:
    () =>
    ({ conversation }: { conversation: Partial<TConversation> }) =>
      conversation,
}));
jest.mock('~/store', () => ({
  __esModule: true,
  default: { modularChat: 'modularChat', availableTools: 'availableTools' },
}));

const endpointsConfig = {
  [EModelEndpoint.agents]: { order: 0 },
  [EModelEndpoint.openAI]: { order: 1 },
  vLLM: { order: 2, type: EModelEndpoint.custom },
} as TEndpointsConfig;

/** A custom endpoint, named in librechat.yaml rather than in `EModelEndpoint`. */
const vLLM = 'vLLM' as EModelEndpoint;
const general = {
  conversationId: 'c-1',
  endpoint: vLLM,
  endpointType: EModelEndpoint.custom,
  model: 'Qwen3.6-35B-A3B',
  agent_id: Constants.EPHEMERAL_AGENT_ID,
  chatProjectId: 'p-1',
} as TConversation;
const onAgent = (agent_id: string) =>
  ({
    conversationId: 'c-1',
    endpoint: EModelEndpoint.agents,
    agent_id,
    chatProjectId: 'p-1',
  }) as TConversation;

type Selection = { endpoint: string; agent_id?: string; model?: string };

/** Picks `next` from the header or a sidebar pin, and returns what was handed to `newConversation`. */
const pick = (conversation: TConversation, next: Selection) => {
  const newConversation = jest.fn();
  const { result } = renderHook(() =>
    useSelectMention({
      modularChat: true,
      modelSpecs: [],
      endpointsConfig,
      newConversation,
      returnHandlers: true,
      getConversation: () => conversation,
    }),
  );
  const { endpoint, ...kwargs } = next;
  result.current.onSelectEndpoint?.(endpoint, kwargs);
  expect(newConversation).toHaveBeenCalledTimes(1);
  return newConversation.mock.calls[0][0];
};

describe('useSelectMention: a change of saved agent', () => {
  it('starts another conversation when an agent is picked on 通用腦', () => {
    const options = pick(general, { endpoint: EModelEndpoint.agents, agent_id: 'agent_a' });
    expect(options.template).toMatchObject({
      conversationId: 'new',
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_a',
      chatProjectId: 'p-1',
    });
    expect(options.keepAddedConvos).toBe(false);
  });

  it('starts another conversation when a model is picked on an agent', () => {
    const options = pick(onAgent('agent_a'), { endpoint: 'vLLM', model: 'Qwen3.6-35B-A3B' });
    expect(options.template).toMatchObject({ conversationId: 'new', endpoint: 'vLLM' });
    expect(options.keepAddedConvos).toBe(false);
  });

  it('starts another conversation when another agent is picked', () => {
    const options = pick(onAgent('agent_a'), {
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_b',
    });
    expect(options.template).toMatchObject({ conversationId: 'new', agent_id: 'agent_b' });
    expect(options.keepAddedConvos).toBe(false);
  });

  it('keeps the conversation when 通用腦 changes model', () => {
    const options = pick(general, { endpoint: EModelEndpoint.openAI, model: 'gpt-5.4-mini' });
    expect(options.template).toMatchObject({ conversationId: 'c-1' });
    expect(options.keepAddedConvos).toBe(true);
  });

  it('keeps the conversation when the same agent is picked again', () => {
    const options = pick(onAgent('agent_a'), {
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_a',
    });
    expect(options.template).toMatchObject({ conversationId: 'c-1', agent_id: 'agent_a' });
  });
});
