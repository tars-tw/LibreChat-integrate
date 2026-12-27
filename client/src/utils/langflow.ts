/**
 * The public Langflow address, fixed into the bundle at build time. A relative value resolves
 * against this page, and the trailing slash keeps any path prefix when joining endpoints.
 */
const LANGFLOW_BASE = new URL(
  (import.meta.env.VITE_LANGFLOW_URL || 'http://localhost:7860').replace(/\/*$/, '/'),
  window.location.origin,
);

const langflowEndpoint = (path: string): URL => new URL(path, LANGFLOW_BASE);

/** The origin the Workflow iframe runs on, the only one whose messages this page acts on. */
export const langflowOrigin = (): string => LANGFLOW_BASE.origin;

/** The theme and language Langflow shows while it is embedded here. */
export interface LangflowAppearance {
  theme: 'light' | 'dark';
  language: string;
}

/** What a Workflow sign-in carries besides its ticket. */
export interface LangflowSignIn {
  /** Shown from the first paint when Langflow is embedded here; a whole-page Langflow keeps its own. */
  appearance?: LangflowAppearance;
  /** The path inside Langflow to land on; Langflow checks it again. */
  next?: string;
}

/**
 * Langflow's sign-in address for a one-time Workflow ticket; it redirects into the app. The
 * appearance goes in the fragment, which the browser carries over the redirect, so Langflow has
 * it before its first paint.
 */
export function langflowSignInUrl(
  ticket: string,
  { appearance, next }: LangflowSignIn = {},
): string {
  const url = langflowEndpoint('api/v1/tars/sso');
  url.searchParams.set('ticket', ticket);
  if (next?.startsWith('/') && !next.startsWith('//')) {
    url.searchParams.set('next', next);
  }
  if (appearance) {
    url.hash = new URLSearchParams({
      tars_theme: appearance.theme,
      tars_lang: appearance.language,
    }).toString();
  }
  return url.toString();
}

/** Leaves this page for Langflow, replacing it in the history so Back does not return to a spent ticket. */
export function openLangflow(url: string): void {
  window.location.replace(url);
}

/**
 * Ends the Langflow session alongside LibreChat's, so the next person at this browser cannot
 * open the Langflow address directly as the previous user. Langflow is same-site with this
 * page, so its cookies ride along and the TARS logout clears them — the session and the
 * operator identity the canvas runs TARS components as. `no-cors` because the opaque reply
 * is never read. Best effort: a Langflow that is down has no session to end, and LibreChat's
 * own logout must not wait on it.
 */
export function signOutOfLangflow(): void {
  fetch(langflowEndpoint('api/v1/tars/logout'), {
    method: 'POST',
    mode: 'no-cors',
    credentials: 'include',
    keepalive: true,
  }).catch(() => undefined);
}
