import { createStore, Provider } from 'jotai';
import { RecoilRoot, useRecoilState } from 'recoil';
import { QueryKeys } from 'librechat-data-provider';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TMessage } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import { siblingIdxFamily, siblingKey } from '~/components/Chat/Messages/Thread/state';
import useVisit from '../useVisit';
import store from '~/store';

const CHAT = 'convo-1';

const message = (messageId: string, parentMessageId: string | null): TMessage =>
  ({
    messageId,
    parentMessageId,
    conversationId: CHAT,
    isCreatedByUser: true,
    text: messageId,
  }) as TMessage;

/** The narrow window draws the sidebar over the chat; less motion lets a visit land at once. */
function setViewport(narrow: boolean): void {
  jest.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query.includes('prefers-reduced-motion') || (narrow && query.includes('max-width')),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  }));
}

function setup(messages: TMessage[]) {
  const atoms = createStore();
  const queryClient = new QueryClient();
  queryClient.setQueryData([QueryKeys.messages, CHAT], messages);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <Provider store={atoms}>
        <RecoilRoot>{children}</RecoilRoot>
      </Provider>
    </QueryClientProvider>
  );
  const { result } = renderHook(
    () => {
      const [isOpen, setIsOpen] = useRecoilState(store.sidebarExpanded);
      return { visit: useVisit(CHAT), isOpen, setIsOpen };
    },
    { wrapper },
  );
  /** A narrow window starts with it closed; the reader opened it to get to the files. */
  act(() => result.current.setIsOpen(true));
  return { atoms, result };
}

/** The message as the thread draws it. */
function drawRow(id: string): HTMLElement {
  const thread = document.createElement('div');
  thread.className = 'scrollbar-gutter-stable';
  const row = document.createElement('div');
  row.id = id;
  thread.append(row);
  document.body.append(thread);
  return row;
}

afterEach(() => {
  window.dispatchEvent(new Event('wheel'));
  document.body.innerHTML = '';
});

describe('useVisit', () => {
  it('takes the reader to the message and leaves a wide sidebar open', async () => {
    setViewport(false);
    const { result } = setup([message('question', null)]);
    const row = drawRow('question');

    act(() => result.current.visit('question'));

    await waitFor(() => expect(row).toHaveFocus());
    expect(result.current.isOpen).toBe(true);
  });

  it('shows every branch on the way to the message', () => {
    setViewport(false);
    const { atoms, result } = setup([
      message('root', null),
      message('early', 'root'),
      message('late', 'root'),
      message('early-1', 'early'),
      message('early-2', 'early'),
      message('early-3', 'early'),
    ]);
    const shown = (parent: string) => atoms.get(siblingIdxFamily(siblingKey(parent)));

    act(() => result.current.visit('early-2'));
    expect([shown('root'), shown('early')]).toEqual([1, 1]);

    act(() => result.current.visit('late'));
    expect(shown('root')).toBe(0);
  });

  it('shows the branch of a first message that was edited', () => {
    setViewport(false);
    const { atoms, result } = setup([message('first', null), message('edited', null)]);

    act(() => result.current.visit('first'));

    expect(atoms.get(siblingIdxFamily(siblingKey(CHAT)))).toBe(1);
  });

  it('closes a sidebar that covers the chat, then goes to the message', async () => {
    setViewport(true);
    const { result } = setup([message('question', null)]);
    const row = drawRow('question');
    expect(result.current.isOpen).toBe(true);

    act(() => result.current.visit('question'));

    expect(result.current.isOpen).toBe(false);
    await waitFor(() => expect(row).toHaveFocus());
  });
});
