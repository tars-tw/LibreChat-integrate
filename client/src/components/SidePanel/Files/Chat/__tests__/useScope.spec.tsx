import { createStore, Provider } from 'jotai';
import { Constants } from 'librechat-data-provider';
import { RecoilRoot, useSetRecoilState } from 'recoil';
import { act, renderHook } from '@testing-library/react';
import { isSubmittingFamily } from '@librechat/chat/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { TConversation } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import { navigationGenerationAtom } from '~/store/navigation';
import useScope from '../useScope';
import store from '~/store';

const NEW_CHAT = Constants.NEW_CONVO as string;

const chat = (conversationId: string) => ({ conversationId }) as TConversation;

type Atoms = ReturnType<typeof createStore>;

/** The panel's scope beside the pieces of the app that move it: the route, the chat state and
 *  the count of navigations. */
function setup(
  conversationId: string,
  { path = `/c/${conversationId}`, atoms = createStore() } = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={atoms}>
      <RecoilRoot
        initializeState={({ set }) => set(store.conversationByIndex(0), chat(conversationId))}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/c/:conversationId" element={children} />
            <Route path="*" element={children} />
          </Routes>
        </MemoryRouter>
      </RecoilRoot>
    </Provider>
  );
  const view = renderHook(
    () => ({
      ...useScope(),
      navigate: useNavigate(),
      setChat: useSetRecoilState(store.conversationByIndex(0)),
    }),
    { wrapper },
  );
  return { ...view, atoms };
}

/** Opens another chat the way the sidebar does: the navigation is counted, then the route and
 *  the chat state follow. */
function open(view: ReturnType<typeof setup>, conversationId: string) {
  act(() => {
    view.atoms.set(navigationGenerationAtom, (count) => count + 1);
    view.result.current.navigate(`/c/${conversationId}`);
    view.result.current.setChat(chat(conversationId));
  });
}

const sending = (atoms: Atoms, value: boolean) => atoms.set(isSubmittingFamily(0), value);

describe('useScope', () => {
  it("starts from the open chat's own files", () => {
    const { result } = setup('convo-1');

    expect(result.current).toMatchObject({ chatId: 'convo-1', scope: 'chat' });
  });

  it.each([
    ['a new chat', NEW_CHAT, `/c/${NEW_CHAT}`],
    ['a page with no chat', 'convo-1', '/search'],
  ])('lists every file on %s, where there is no chat to narrow to', (_where, id, path) => {
    const { result } = setup(id, { path });

    expect(result.current).toMatchObject({ chatId: undefined, scope: 'all' });

    act(() => result.current.setScope('chat'));
    expect(result.current.scope).toBe('all');
  });

  it('switches to every file and back', () => {
    const { result } = setup('convo-1');

    act(() => result.current.setScope('all'));
    expect(result.current.scope).toBe('all');

    act(() => result.current.setScope('chat'));
    expect(result.current.scope).toBe('chat');
  });

  it('keeps the choice while the panel is closed and opened again on the same chat', () => {
    const { result, unmount, atoms } = setup('convo-1');
    act(() => result.current.setScope('all'));
    unmount();

    expect(setup('convo-1', { atoms }).result.current.scope).toBe('all');
  });

  it("starts from a chat's own files each time one is opened, the same one included", () => {
    const view = setup('convo-1');
    act(() => view.result.current.setScope('all'));

    open(view, 'convo-2');
    expect(view.result.current).toMatchObject({ chatId: 'convo-2', scope: 'chat' });

    open(view, 'convo-1');
    expect(view.result.current).toMatchObject({ chatId: 'convo-1', scope: 'chat' });
  });

  it('keeps the list a first message was sent under when that message gives the chat its id', () => {
    const { result, atoms } = setup(NEW_CHAT);

    act(() => sending(atoms, true));
    act(() => result.current.setChat(chat('convo-1')));
    expect(result.current).toMatchObject({ chatId: 'convo-1', scope: 'all' });

    act(() => sending(atoms, false));
    expect(result.current.scope).toBe('all');

    act(() => result.current.setScope('chat'));
    expect(result.current.scope).toBe('chat');
  });

  it("opens a saved chat from a new one on that chat's own files", () => {
    const view = setup(NEW_CHAT);

    open(view, 'convo-1');

    expect(view.result.current).toMatchObject({ chatId: 'convo-1', scope: 'chat' });
  });
});
