import { announceTarsMcpOAuth, openTarsMcpOAuth, watchTarsMcpOAuth } from '../oauthLink';

describe('oauthLink', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    sessionStorage.clear();
  });

  it('reaches other windows through BroadcastChannel and the storage event, once', () => {
    const posted: unknown[] = [];
    const listeners: ((event: { data: unknown }) => void)[] = [];
    class FakeChannel {
      postMessage(data: unknown) {
        posted.push(data);
      }

      addEventListener(_type: string, listener: (event: { data: unknown }) => void) {
        listeners.push(listener);
      }

      close() {
        return undefined;
      }
    }
    (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = FakeChannel;
    const seen: unknown[] = [];
    const stop = watchTarsMcpOAuth((notice) => seen.push(notice));

    announceTarsMcpOAuth({ ok: true, account: 'alice@contoso.com' });
    listeners.forEach((listener) => listener({ data: posted[0] }));
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'tars-mcp-oauth', newValue: JSON.stringify(posted[0]) }),
    );
    stop();
    delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;

    expect(seen).toEqual([{ ok: true, account: 'alice@contoso.com', message: undefined }]);
  });

  it('marks a full-page sign-in, and clears the mark before opening a popup', () => {
    sessionStorage.setItem('tars_mcp_oauth_return', '/stale');
    jest.spyOn(window, 'open').mockReturnValue({} as Window);

    expect(openTarsMcpOAuth('https://idp.example.com/authorize')).toBe(true);
    expect(sessionStorage.getItem('tars_mcp_oauth_return')).toBeNull();
  });
});
