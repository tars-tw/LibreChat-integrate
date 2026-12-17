import type { ReplayRequest } from './state';

const SESSION_KEY = 'tarsReplay';

export const REPLAY_PATH = '/audit/replay';

/** `unstored`: the browser refused to keep the request, for example past its storage quota. */
export type OpenOutcome = 'opened' | 'blocked' | 'unstored';

/**
 * Opens a tab that starts from `request`. A tab opened by script begins with a copy of this one's
 * session storage, so the question reaches it without going through a URL, a server log or the
 * storage other tabs share.
 */
export function openReplay(request: ReplayRequest, href: string): OpenOutcome {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(request));
  } catch (error) {
    console.error('[openReplay] Could not hold the replay for the new tab', error);
    return 'unstored';
  }
  try {
    return window.open(href, '_blank') != null ? 'opened' : 'blocked';
  } finally {
    forgetReplay();
  }
}

/** Whether a stored value has every part the replay reads, as one from another version may not. */
function isReplayRequest(value: Partial<ReplayRequest> | null): value is ReplayRequest {
  const { plan, include } = value ?? {};
  return (
    include != null &&
    plan?.settings != null &&
    typeof plan.messageId === 'string' &&
    typeof plan.prompt === 'string' &&
    [
      plan.picks?.quotes,
      plan.picks?.manualSkills,
      plan.servers,
      plan.knowledgeBases,
      plan.history,
      plan.memory,
      plan.leftOut,
    ].every(Array.isArray)
  );
}

export function readReplay(): ReplayRequest | null {
  try {
    const request = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
    return isReplayRequest(request) ? request : null;
  } catch {
    return null;
  }
}

export function forgetReplay(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch (error) {
    console.error('[forgetReplay] Could not clear the held replay', error);
  }
}
