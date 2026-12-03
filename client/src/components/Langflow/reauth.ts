/**
 * When Langflow's session ends inside the Workflow page's iframe, Langflow sends the iframe to
 * this app's sign-in page. That page must not pick a workspace of its own (an admin would land
 * in the system account while the switcher still shows another), so it asks the Workflow page
 * framing it for a fresh ticket in the workspace chosen there.
 */
const REAUTH = 'tars:workflow-reauth';
const ACK = 'tars:workflow-reauth-ack';

export type WorkflowReauth = { type: typeof REAUTH; next?: string };

/** The page framing this one when it is this app (same origin); null at the top or in a foreign frame. */
export function framingPage(): Window | null {
  if (window.parent === window) {
    return null;
  }
  try {
    return window.parent.location.origin === window.location.origin ? window.parent : null;
  } catch {
    return null;
  }
}

/** Asks the framing Workflow page to sign the iframe in again; `onAck` runs once it takes over. */
export function requestReauth(
  host: Window,
  next: string | undefined,
  onAck: () => void,
): () => void {
  const onMessage = (event: MessageEvent) => {
    if (
      event.source === host &&
      event.origin === window.location.origin &&
      event.data?.type === ACK
    ) {
      onAck();
    }
  };
  window.addEventListener('message', onMessage);
  const message: WorkflowReauth = { type: REAUTH, next };
  host.postMessage(message, window.location.origin);
  return () => window.removeEventListener('message', onMessage);
}

/**
 * The Workflow page's side: a reauth request from the iframe it shows (and only from it), which it
 * acknowledges before signing the iframe in again.
 */
export function readReauth(
  event: MessageEvent,
  frame: Window | null | undefined,
): WorkflowReauth | null {
  if (!frame || event.source !== frame || event.origin !== window.location.origin) {
    return null;
  }
  const data = event.data as Partial<WorkflowReauth> | null;
  if (data?.type !== REAUTH) {
    return null;
  }
  frame.postMessage({ type: ACK }, window.location.origin);
  return { type: REAUTH, next: typeof data.next === 'string' ? data.next : undefined };
}
