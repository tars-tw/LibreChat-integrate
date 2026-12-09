/**
 * Same-origin channel the callback page announces a finished account link on. A popup cannot use
 * `window.opener`: the provider's pages sit on another origin and the app's
 * Cross-Origin-Opener-Policy severs the popup from the page that opened it.
 */
export const TARS_MCP_OAUTH_CHANNEL = 'tars-mcp-oauth';

/** Where a full-page sign-in returns to once the callback page is done; also marks that flow. */
export const TARS_MCP_OAUTH_RETURN_KEY = 'tars_mcp_oauth_return';

export interface TarsMcpOAuthNotice {
  ok: boolean;
  message?: string;
  account?: string;
}

function isNotice(value: unknown): value is TarsMcpOAuthNotice {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as TarsMcpOAuthNotice).ok === 'boolean' &&
    ['undefined', 'string'].includes(typeof (value as TarsMcpOAuthNotice).message) &&
    ['undefined', 'string'].includes(typeof (value as TarsMcpOAuthNotice).account)
  );
}

/** Tells every same-origin window how the link ended (BroadcastChannel, with a storage event fallback). */
export function announceTarsMcpOAuth(notice: TarsMcpOAuthNotice): void {
  const payload = { ...notice, at: Date.now() };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(TARS_MCP_OAUTH_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    /* The storage event below still reaches the other windows. */
  }
  try {
    localStorage.setItem(TARS_MCP_OAUTH_CHANNEL, JSON.stringify(payload));
    localStorage.removeItem(TARS_MCP_OAUTH_CHANNEL);
  } catch {
    /* Storage can be blocked; the window that started the link also refetches on focus. */
  }
}

/** Calls back once per announced link; returns the function that stops listening. */
export function watchTarsMcpOAuth(onNotice: (notice: TarsMcpOAuthNotice) => void): () => void {
  let lastAt: unknown;
  const receive = (value: unknown) => {
    if (!isNotice(value)) {
      return;
    }
    // The same announcement can arrive on both transports
    const at = (value as { at?: unknown }).at;
    if (at !== undefined && at === lastAt) {
      return;
    }
    lastAt = at;
    onNotice({ ok: value.ok, message: value.message, account: value.account });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== TARS_MCP_OAUTH_CHANNEL || !event.newValue) {
      return;
    }
    try {
      receive(JSON.parse(event.newValue));
    } catch {
      /* Not ours. */
    }
  };
  let channel: BroadcastChannel | undefined;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(TARS_MCP_OAUTH_CHANNEL);
      channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => receive(data));
    }
  } catch {
    /* Storage events still work. */
  }
  window.addEventListener('storage', onStorage);
  return () => {
    channel?.close();
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Opens the provider's sign-in in a popup so the page keeps its state; when popups are blocked
 * the whole page goes there and the callback page brings the user back. Returns true for a popup.
 */
export function openTarsMcpOAuth(url: string): boolean {
  // Cleared first: a popup may start with a copy of this window's session storage
  sessionStorage.removeItem(TARS_MCP_OAUTH_RETURN_KEY);
  const popup = window.open(url, 'tars-mcp-oauth', 'width=520,height=680');
  if (popup != null) {
    return true;
  }
  sessionStorage.setItem(
    TARS_MCP_OAUTH_RETURN_KEY,
    `${window.location.pathname}${window.location.search}`,
  );
  window.location.assign(url);
  return false;
}
