import { MemoryRouter } from 'react-router-dom';
import { RecoilRoot, useRecoilValue } from 'recoil';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, QueryKeys, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TEndpointsConfig, TMessage } from 'librechat-data-provider';
import type { ChatContract } from '@librechat/chat/react';
import type { MutableSnapshot } from 'recoil';
import type { ReactNode } from 'react';
import { ChatContext } from '~/Providers/ChatContext';
import { useColumnBranch } from '../branch';
import store from '~/store';

/** The request itself is the server's; everything from the hook down to it is real. */
jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService, branchMessage: jest.fn() } };
});

const TARGET = { messageId: 'message-1', agentId: 'agent_reviewer____1' };
const QWEN_COLUMN = 'vLLM__Qwen3.6-35B-A3B___vLLM____1';
const PRIMARY_COLUMN = 'openAI__gpt-6-luna___GPT-6';

const branched = {
  messageId: 'message-2',
  conversationId: 'convo-1',
  text: 'second reply',
} as TMessage;

const endpointsConfig = {
  [EModelEndpoint.openAI]: { order: 0 },
  vLLM: { type: EModelEndpoint.custom, order: 1, modelDisplayLabel: 'vLLM' },
} as TEndpointsConfig;

/** A chat on gpt-6-luna comparing its replies with Qwen's. */
const conversation = {
  conversationId: 'convo-1',
  title: 'Compare',
  endpoint: EModelEndpoint.openAI,
  model: 'gpt-6-luna',
  createdAt: '',
  updatedAt: '',
} as TConversation;

const addedConvo = {
  ...conversation,
  endpoint: 'vLLM' as EModelEndpoint,
  endpointType: EModelEndpoint.custom,
  model: 'Qwen3.6-35B-A3B',
  title: '',
} as TConversation;

const setup = ({ modularChat = true }: { modularChat?: boolean } = {}) => {
  const quiet = () => undefined;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    logger: { log: quiet, warn: quiet, error: quiet },
  });
  queryClient.setQueryData([QueryKeys.endpoints], endpointsConfig);
  const newConversation = jest.fn();
  const chat = { index: 0, conversation, newConversation } as unknown as ChatContract;
  const outcome = { onSuccess: jest.fn(), onError: jest.fn() };
  const initializeState = ({ set }: MutableSnapshot) => {
    set(store.conversationByIndex(0), conversation);
    set(store.conversationByIndex(1), addedConvo);
    set(store.modularChat, modularChat);
  };
  const view = renderHook(
    () => ({
      ...useColumnBranch('convo-1', outcome),
      added: useRecoilValue(store.conversationByIndex(1)),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <RecoilRoot initializeState={initializeState}>
            <MemoryRouter>
              <ChatContext.Provider value={chat}>{children}</ChatContext.Provider>
            </MemoryRouter>
          </RecoilRoot>
        </QueryClientProvider>
      ),
    },
  );
  return { queryClient, outcome, view, newConversation };
};

/** Branches `agentId`'s column and waits for the server's answer to settle. */
const branchColumn = async (view: ReturnType<typeof setup>['view'], agentId: string) => {
  jest.mocked(dataService.branchMessage).mockResolvedValue(branched);
  act(() => view.result.current.branch({ messageId: 'message-1', agentId }));
  await waitFor(() => expect(view.result.current.pending).toBe(false));
};

describe('useColumnBranch', () => {
  afterEach(() => {
    jest.mocked(dataService.branchMessage).mockReset();
  });

  it("asks the server for a branch of the agent's column and reports success", async () => {
    let settle: (message: TMessage) => void = () => undefined;
    const request = jest.mocked(dataService.branchMessage).mockImplementation(
      () =>
        new Promise<TMessage>((resolve) => {
          settle = resolve;
        }),
    );
    const { queryClient, outcome, view } = setup();
    expect(view.result.current.pending).toBe(false);

    act(() => view.result.current.branch(TARGET));

    await waitFor(() => expect(view.result.current.pending).toBe(true));
    expect(request).toHaveBeenCalledWith(TARGET);
    expect(outcome.onSuccess).not.toHaveBeenCalled();

    await act(async () => settle(branched));

    await waitFor(() => expect(outcome.onSuccess).toHaveBeenCalledTimes(1));
    expect(outcome.onError).not.toHaveBeenCalled();
    expect(view.result.current.pending).toBe(false);
    expect(queryClient.getQueryData([QueryKeys.messages, 'convo-1'])).toEqual([branched]);
  });

  it('reports a branch the server refused, leaving the chat as it was', async () => {
    jest.mocked(dataService.branchMessage).mockRejectedValue(new Error('refused'));
    const { outcome, view, newConversation } = setup();

    act(() => view.result.current.branch({ messageId: 'message-1', agentId: QWEN_COLUMN }));

    await waitFor(() => expect(outcome.onError).toHaveBeenCalledTimes(1));
    expect(outcome.onSuccess).not.toHaveBeenCalled();
    expect(view.result.current.pending).toBe(false);
    expect(newConversation).not.toHaveBeenCalled();
    expect(view.result.current.added).toEqual(addedConvo);
  });

  it("carries on the open chat with the branched column's model alone", async () => {
    const { outcome, view, newConversation } = setup();

    await branchColumn(view, QWEN_COLUMN);

    expect(outcome.onSuccess).toHaveBeenCalledTimes(1);
    expect(newConversation).toHaveBeenCalledTimes(1);
    expect(newConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        keepAddedConvos: true,
        template: expect.objectContaining({
          conversationId: 'convo-1',
          endpoint: 'vLLM',
          endpointType: EModelEndpoint.custom,
          model: 'Qwen3.6-35B-A3B',
        }),
      }),
    );
    expect(newConversation.mock.calls[0][0]).not.toHaveProperty('retarget', true);
    expect(view.result.current.added).toBeNull();
  });

  it('switches in place even when Modular Chat is off', async () => {
    const { view, newConversation } = setup({ modularChat: false });

    await branchColumn(view, QWEN_COLUMN);

    expect(newConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        keepAddedConvos: true,
        template: expect.objectContaining({ conversationId: 'convo-1', model: 'Qwen3.6-35B-A3B' }),
      }),
    );
  });

  it("keeps the chat's model and drops the compared one for the chat's own column", async () => {
    const { view, newConversation } = setup();

    await branchColumn(view, PRIMARY_COLUMN);

    expect(newConversation).not.toHaveBeenCalled();
    expect(view.result.current.added).toBeNull();
  });

  it("leaves the chat as it was for a saved agent's column", async () => {
    const { outcome, view, newConversation } = setup();

    await branchColumn(view, TARGET.agentId);

    expect(outcome.onSuccess).toHaveBeenCalledTimes(1);
    expect(newConversation).not.toHaveBeenCalled();
    expect(view.result.current.added).toEqual(addedConvo);
  });
});
