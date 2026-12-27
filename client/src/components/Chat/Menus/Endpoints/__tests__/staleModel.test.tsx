/**
 * A remembered or linked model the pwc_tars whitelist no longer exposes is swapped for the
 * first allowed one in place. Starting a new conversation instead navigated, the route then
 * re-applied the remembered model, and the two traded places until React aborted the render
 * (`/c/new` crashed for anyone whose last model had been removed from LiteLLM).
 */
import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { RecoilRoot, useRecoilState, useRecoilValue } from 'recoil';
import type { TConversation } from 'librechat-data-provider';
import type { Endpoint } from '~/common';
import { ModelSelectorProvider, useModelSelectorContext } from '../ModelSelectorContext';
import store from '~/store';

const mockOnSelectEndpoint = jest.fn();
const mockNewConversation = jest.fn();

const openAI: Endpoint = {
  value: 'openAI',
  label: 'OpenAI',
  hasModels: true,
  icon: null,
  models: [{ name: 'gpt-4o' }, { name: 'gpt-6-astra' }, { name: 'gpt-5.5' }],
};

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: { openAI: {} } }),
  useListAgentsQuery: () => ({ data: [] }),
  useTarsModelLabelsQuery: () => ({ data: undefined }),
  useTarsModelsQuery: () => ({ data: undefined }),
  useTarsAllowedModelsQuery: () => ({ data: ['gpt-6-astra', 'gpt-5.5'] }),
}));

jest.mock('~/Providers', () => ({
  useAgentsMapContext: () => ({}),
  useAssistantsMapContext: () => ({}),
  useLiveAnnouncer: () => ({ announcePolite: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useSelectorEffects: jest.requireActual('~/hooks/Endpoint/useSelectorEffects').default,
  useKeyDialog: () => ({}),
  useEndpoints: () => ({ mappedEndpoints: [openAI], endpointRequiresUserKey: () => false }),
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: undefined }),
}));

jest.mock('../ModelSelectorChatContext', () => {
  const recoil = jest.requireActual<typeof import('recoil')>('recoil');
  const { default: recoilStore } = jest.requireActual<typeof import('~/store')>('~/store');
  return {
    useModelSelectorChatContext: () => {
      const convo = recoil.useRecoilValue(recoilStore.conversationByIndex(0));
      return {
        endpoint: convo?.endpoint,
        model: convo?.model,
        spec: convo?.spec,
        agent_id: convo?.agent_id,
        getConversation: () => convo,
        newConversation: mockNewConversation,
      };
    },
  };
});

jest.mock('~/hooks/Input/useSelectMention', () => ({
  __esModule: true,
  default: () => ({ onSelectEndpoint: mockOnSelectEndpoint, onSelectSpec: jest.fn() }),
}));
jest.mock('~/hooks/useCatalogWarmup', () => ({ useCatalogReady: () => true }));
jest.mock('~/hooks/Agents/specs', () => ({ __esModule: true, default: () => [] }));
jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  isTarsProviderKeyMissing: () => false,
}));

const draft = (model: string): TConversation =>
  ({
    conversationId: 'new',
    endpoint: 'openAI',
    model,
    title: 'New Chat',
    createdAt: '',
    updatedAt: '',
  }) as TConversation;

let restore: ((model: string) => void) | null = null;

function Probe() {
  const [convo, setConvo] = useRecoilState(store.conversationByIndex(0));
  const { selectedValues } = useModelSelectorContext();
  restore = (model) => setConvo(draft(model));
  return (
    <div>
      <span data-testid="convo">{convo?.model}</span>
      <span data-testid="selected">{selectedValues.model}</span>
    </div>
  );
}

function ConvoModel() {
  return <span data-testid="model">{useRecoilValue(store.conversationByIndex(0))?.model}</span>;
}

function renderSelector(model: string) {
  return render(
    <RecoilRoot
      initializeState={({ set }) => {
        set(store.conversationByIndex(0), draft(model));
      }}
    >
      <ModelSelectorProvider startupConfig={undefined}>
        <Probe />
      </ModelSelectorProvider>
      <ConvoModel />
    </RecoilRoot>,
  );
}

beforeEach(() => {
  mockOnSelectEndpoint.mockClear();
  mockNewConversation.mockClear();
  restore = null;
});

describe('a selected model outside the pwc_tars whitelist', () => {
  it('is swapped for the first allowed model on the current conversation, without a new one', async () => {
    const { getByTestId } = renderSelector('gpt-4o');

    await waitFor(() => expect(getByTestId('model')).toHaveTextContent('gpt-6-astra'));
    expect(getByTestId('selected')).toHaveTextContent('gpt-6-astra');
    expect(mockOnSelectEndpoint).not.toHaveBeenCalled();
    expect(mockNewConversation).not.toHaveBeenCalled();
  });

  it('is swapped once: something restoring the same stale model does not start a loop', async () => {
    const { getByTestId } = renderSelector('gpt-4o');
    await waitFor(() => expect(getByTestId('model')).toHaveTextContent('gpt-6-astra'));

    act(() => restore?.('gpt-4o'));
    await waitFor(() => expect(getByTestId('selected')).toHaveTextContent('gpt-4o'));
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(getByTestId('model')).toHaveTextContent('gpt-4o');
    expect(mockOnSelectEndpoint).not.toHaveBeenCalled();
  });

  it('leaves an allowed model alone', async () => {
    const { getByTestId } = renderSelector('gpt-5.5');
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(getByTestId('model')).toHaveTextContent('gpt-5.5');
    expect(getByTestId('selected')).toHaveTextContent('gpt-5.5');
  });
});
