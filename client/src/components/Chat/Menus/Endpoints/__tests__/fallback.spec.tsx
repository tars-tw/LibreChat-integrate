import { createStore, Provider } from 'jotai';
import { act, render } from '@testing-library/react';
import { isSubmittingFamily } from '@librechat/chat/react';
import type { TEndpointsConfig, TStartupConfig } from 'librechat-data-provider';
import type { Endpoint } from '~/common';
import { ModelSelectorChatProvider } from '../ModelSelectorChatContext';
import { ModelSelectorProvider } from '../ModelSelectorContext';

const mockSelectEndpoint = jest.fn();
let mockConversation: Record<string, string | undefined>;
let mockEndpoints: Endpoint[];
let mockEndpointsConfig: TEndpointsConfig;
let mockAllowed: { data?: string[] | null; isLoading: boolean; isError?: boolean };
let mockDefaultModel: string | undefined;

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: (key: string) => mockConversation[key],
  useSetRecoilState: () => jest.fn(),
}));
jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    conversationByIndex: () => 'conversation',
    conversationSpecByIndex: () => 'spec',
    conversationModelByIndex: () => 'model',
    conversationAgentIdByIndex: () => 'agent_id',
    conversationEndpointByIndex: () => 'endpoint',
  },
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: undefined }),
  useGetConversation: () => () => mockConversation,
  useNewConvo: () => ({ newConversation: jest.fn() }),
  useSelectorEffects: jest.fn(),
  useKeyDialog: () => ({ keyDialogOpen: false, onOpenChange: jest.fn() }),
  useEndpoints: () => ({
    mappedEndpoints: mockEndpoints,
    endpointRequiresUserKey: () => false,
  }),
}));
jest.mock('~/Providers', () => ({
  useAgentsMapContext: () => ({}),
  useLiveAnnouncer: () => ({ announcePolite: jest.fn() }),
}));
jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: mockEndpointsConfig }),
  useListAgentsQuery: () => ({ data: [] }),
  useTarsAllowedModelsQuery: () => mockAllowed,
  useTarsModelLabelsQuery: () => ({ data: undefined }),
  useTarsModelsQuery: () => ({ data: { models: null, defaultModel: mockDefaultModel } }),
}));
jest.mock('~/hooks/Input/useSelectMention', () => ({
  __esModule: true,
  default: () => ({ onSelectEndpoint: mockSelectEndpoint, onSelectSpec: jest.fn() }),
}));
jest.mock('~/hooks/useCatalogWarmup', () => ({ useCatalogReady: () => true }));
jest.mock('~/hooks/Agents/specs', () => ({ __esModule: true, default: () => [] }));

const openAI: Endpoint = {
  value: 'openAI',
  label: 'OpenAI',
  hasModels: true,
  icon: null,
  models: [{ name: 'gpt-5.4-mini' }],
};
const azure: Endpoint = {
  value: 'Azure',
  label: 'Azure',
  hasModels: true,
  icon: null,
  models: [{ name: 'my-deployment' }],
};
const vllm: Endpoint = {
  value: 'vLLM',
  label: 'vLLM',
  hasModels: true,
  isLoading: true,
  icon: null,
};

let store: ReturnType<typeof createStore>;

const tree = (tarsAuth = true) => (
  <Provider store={store}>
    <ModelSelectorChatProvider>
      <ModelSelectorProvider startupConfig={{ tarsAuth } as TStartupConfig}>
        <div />
      </ModelSelectorProvider>
    </ModelSelectorChatProvider>
  </Provider>
);

beforeEach(() => {
  jest.clearAllMocks();
  store = createStore();
  mockConversation = { conversationId: 'new', endpoint: 'openAI', model: 'gpt-5.4-mini' };
  mockEndpoints = [openAI, azure];
  mockEndpointsConfig = {
    openAI: { order: 0, userProvide: true },
    vLLM: { order: 1, type: 'custom' },
    Azure: { order: 2, type: 'custom' },
  } as unknown as TEndpointsConfig;
  mockAllowed = { data: ['my-deployment'], isLoading: false };
  mockDefaultModel = undefined;
});

describe('a new chat on an endpoint the picker leaves out', () => {
  it('moves to the first available model when the provider has no key', () => {
    mockAllowed = { data: null, isLoading: false };
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('moves when the provider has a key but no allowed model', () => {
    mockEndpointsConfig = {
      ...mockEndpointsConfig,
      openAI: { order: 0, userProvide: false },
    } as TEndpointsConfig;
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('moves off a local endpoint with nothing loaded, which has no model at all', () => {
    mockConversation = { conversationId: 'new', endpoint: 'vLLM' };
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('moves off a provider with a key whose model list came back empty', () => {
    mockConversation = { conversationId: 'new', endpoint: 'google' };
    mockEndpoints = [{ ...openAI, value: 'google', hasModels: false, models: [] }, azure];
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('waits while the allowed models cannot be read, and moves once a retry reads them', () => {
    mockAllowed = { data: undefined, isLoading: false, isError: true };
    const { rerender } = render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();

    mockAllowed = { data: ['my-deployment'], isLoading: false };
    rerender(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('skips an endpoint whose model list failed to load', () => {
    mockEndpoints = [openAI, { ...vllm, isLoading: false, isUnavailable: true }, azure];
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('never interrupts a message being sent, and moves if the chat is still new after it', () => {
    store.set(isSubmittingFamily(0), true);
    render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();

    act(() => store.set(isSubmittingFamily(0), false));
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);
  });

  it('stays put when no endpoint has a model', () => {
    mockEndpoints = [openAI];
    render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();
  });

  it('waits for the allowed models, so it never picks one that is not allowed', () => {
    mockAllowed = { data: undefined, isLoading: true };
    mockEndpoints = [
      openAI,
      { ...azure, models: [{ name: 'z-not-allowed' }, { name: 'my-deployment' }] },
    ];
    const { rerender } = render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();

    mockAllowed = { data: ['my-deployment'], isLoading: false };
    rerender(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('moves again when a later new chat starts on the endpoint it left', () => {
    const { rerender } = render(tree());
    mockConversation = { conversationId: 'new', endpoint: 'Azure', model: 'my-deployment' };
    rerender(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);

    mockConversation = { conversationId: 'new', endpoint: 'openAI', model: 'gpt-5.4-mini' };
    rerender(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(2);
  });

  it('waits for endpoints listed earlier, then moves once', () => {
    mockEndpoints = [openAI, vllm, azure];
    const { rerender } = render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();

    mockEndpoints = [openAI, azure];
    rerender(tree());
    mockEndpoints = [openAI, { ...azure }];
    rerender(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an available endpoint', { conversationId: 'new', endpoint: 'Azure', model: 'my-deployment' }],
    [
      'an endpoint still loading its models',
      { conversationId: 'new', endpoint: 'vLLM' },
      [vllm, azure],
    ],
    [
      'an endpoint whose models can be retried',
      { conversationId: 'new', endpoint: 'vLLM' },
      [{ ...vllm, isLoading: false, isUnavailable: true }, azure],
    ],
    ['a model spec', { conversationId: 'new', endpoint: 'openAI', spec: 'house-spec' }],
    ['an agent', { conversationId: 'new', endpoint: 'agents', agent_id: 'agent_1' }],
    ['a saved conversation', { conversationId: 'c1', endpoint: 'openAI', model: 'gpt-5.4-mini' }],
  ])('leaves %s alone', (_name, conversation, listed: Endpoint[] = mockEndpoints) => {
    mockConversation = conversation;
    mockEndpoints = listed;
    render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();
  });

  it('does nothing without TARS', () => {
    render(tree(false));
    expect(mockSelectEndpoint).not.toHaveBeenCalled();
  });
});

describe('with a default model', () => {
  const other: Endpoint = { ...azure, value: 'Other', label: 'Other', models: [{ name: 'house' }] };

  beforeEach(() => {
    mockEndpoints = [openAI, azure, other];
    mockEndpointsConfig = {
      ...mockEndpointsConfig,
      Other: { order: 3, type: 'custom' },
    } as unknown as TEndpointsConfig;
    mockAllowed = { data: ['my-deployment', 'house'], isLoading: false };
    mockDefaultModel = 'House';
  });

  it('moves a new chat to it rather than to the first available model', () => {
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Other', { model: 'house' });
  });

  it('falls back to the first available model while no endpoint lists it', () => {
    mockEndpoints = [openAI, azure];
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Azure', { model: 'my-deployment' });
  });

  it('leaves a chat on an allowed model of its own alone', () => {
    mockConversation = { conversationId: 'new', endpoint: 'Azure', model: 'my-deployment' };
    render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();
  });

  it('moves a new chat to it when its model is no longer allowed', () => {
    mockConversation = { conversationId: 'new', endpoint: 'Azure', model: 'retired' };
    render(tree());
    expect(mockSelectEndpoint).toHaveBeenCalledTimes(1);
    expect(mockSelectEndpoint).toHaveBeenCalledWith('Other', { model: 'house' });
  });

  /** Its model is swapped in place (`staleModel.test.tsx`): a new conversation would navigate. */
  it('starts no new conversation for an open chat whose model is no longer allowed', () => {
    mockConversation = { conversationId: 'c1', endpoint: 'Azure', model: 'retired' };
    render(tree());
    expect(mockSelectEndpoint).not.toHaveBeenCalled();
  });
});
