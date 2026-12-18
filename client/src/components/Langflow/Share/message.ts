import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Marks what the Workflow iframe posts (langflow_tars `customization/utils/tars-workflow-share.ts`). */
export const WORKFLOW_MESSAGE_SOURCE = 'tars-workflow';

const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_LIMIT = 200;

/** The project someone picked 分享 on in the Workflow iframe. */
export interface WorkflowShareRequest {
  projectId: string;
  /** As the iframe named it; the dialog shows Langflow's own name once it has it. */
  projectName: string;
}

interface WorkflowMessage {
  source?: unknown;
  type?: unknown;
  projectId?: unknown;
  projectName?: unknown;
}

/**
 * The share request a message carries, when it comes from the Workflow iframe itself: that
 * iframe's window on Langflow's origin. Any other sender — another frame, a page that opened
 * this one, a browser extension — and any malformed body are ignored.
 */
export function readWorkflowShareRequest(
  event: Pick<MessageEvent, 'data' | 'origin' | 'source'>,
  origin: string,
  frame: Window | null | undefined,
): WorkflowShareRequest | null {
  if (!frame || event.source !== frame || event.origin !== origin) {
    return null;
  }
  const data = (event.data ?? {}) as WorkflowMessage;
  if (data.source !== WORKFLOW_MESSAGE_SOURCE || data.type !== 'share-project') {
    return null;
  }
  if (typeof data.projectId !== 'string' || !PROJECT_ID.test(data.projectId)) {
    return null;
  }
  return {
    projectId: data.projectId.toLowerCase(),
    projectName:
      typeof data.projectName === 'string' ? data.projectName.trim().slice(0, NAME_LIMIT) : '',
  };
}

/** Hands each share request of the iframe in `frameRef` to `onRequest`. */
export function useWorkflowShareRequests(
  frameRef: RefObject<HTMLIFrameElement | null>,
  origin: string,
  onRequest: (request: WorkflowShareRequest) => void,
): void {
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const request = readWorkflowShareRequest(event, origin, frameRef.current?.contentWindow);
      if (request) {
        onRequest(request);
      }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [frameRef, origin, onRequest]);
}
