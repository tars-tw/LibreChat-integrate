import { Constants } from 'librechat-data-provider';
import { RecoilRoot, useSetRecoilState } from 'recoil';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import type { TConversation } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import useScope from '../useScope';
import store from '~/store';

const NEW_CHAT = Constants.NEW_CONVO as string;

const chat = (conversationId: string) => ({ conversationId }) as TConversation;

/** The panel's scope beside the pieces of the app that move it: the route, the chat state and
 *  the sidebar it sits in. */
function setup(conversationId: string, { path = `/c/${conversationId}` } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RecoilRoot
      initializeState={({ set }) => {
        set(store.sidebarExpanded, true);
        set(store.conversationByIndex(0), chat(conversationId));
      }}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/c/:conversationId" element={children} />
          <Route path="*" element={children} />
        </Routes>
      </MemoryRouter>
    </RecoilRoot>
  );
  return renderHook(
    () => ({
      ...useScope(),
      navigate: useNavigate(),
      setChat: useSetRecoilState(store.conversationByIndex(0)),
      setExpanded: useSetRecoilState(store.sidebarExpanded),
    }),
    { wrapper },
  );
}

/** Opens another chat the way the sidebar does: the route and the chat state change. */
function open(view: ReturnType<typeof setup>, conversationId: string) {
  act(() => {
    view.result.current.navigate(`/c/${conversationId}`);
    view.result.current.setChat(chat(conversationId));
  });
}

describe('useScope', () => {
  it('starts from every file on a saved chat, which it can narrow to', () => {
    const { result } = setup('convo-1');
    expect(result.current).toMatchObject({ chatId: 'convo-1', scope: 'all' });

    act(() => result.current.setScope('chat'));
    expect(result.current.scope).toBe('chat');

    act(() => result.current.setScope('all'));
    expect(result.current.scope).toBe('all');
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

  it('starts from every file each time the panel is opened', () => {
    const { result, unmount } = setup('convo-1');
    act(() => result.current.setScope('chat'));
    unmount();

    expect(setup('convo-1').result.current.scope).toBe('all');
  });

  it('starts from every file again when the sidebar around it is reopened, not as it closes', () => {
    const { result } = setup('convo-1');
    act(() => result.current.setScope('chat'));

    act(() => result.current.setExpanded(false));
    expect(result.current.scope).toBe('chat');

    act(() => result.current.setExpanded(true));
    expect(result.current.scope).toBe('all');
  });

  it('starts from every file each time another chat is opened', () => {
    const view = setup('convo-1');
    act(() => view.result.current.setScope('chat'));

    open(view, 'convo-2');
    expect(view.result.current).toMatchObject({ chatId: 'convo-2', scope: 'all' });

    open(view, 'convo-1');
    expect(view.result.current).toMatchObject({ chatId: 'convo-1', scope: 'all' });
  });

  it('keeps every file listed when a first message gives the new chat its id', () => {
    const { result } = setup(NEW_CHAT);

    act(() => result.current.setChat(chat('convo-1')));

    expect(result.current).toMatchObject({ chatId: 'convo-1', scope: 'all' });
  });
});
