import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Spinner } from '@librechat/client';
import { SystemRoles } from 'librechat-data-provider';
import type { Workspace } from './WorkspaceSwitcher';
import type { WorkflowShareRequest } from './Share';
import WorkspaceSwitcher, { OWN_WORKSPACE, actAsOf } from './WorkspaceSwitcher';
import { useWorkflowAppearance, useWorkflowAppearanceSync } from './appearance';
import { WorkflowShareDialog, useWorkflowShareRequests } from './Share';
import { langflowOrigin, langflowSignInUrl } from '~/utils/langflow';
import { useTarsWorkflowTicketMutation } from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';
import { workflowSignInFailure } from './failure';
import { readReauth } from './reauth';

/**
 * Embeds Langflow signed in as the current user's own account. Every visit asks LibreChat for
 * a fresh one-time ticket and loads Langflow through its sign-in address, which trades the
 * ticket for a Langflow session and continues into the app — no second login. An admin can
 * switch the iframe into the system account or another user's workspace. A project's 分享 in
 * the iframe opens the Workflow share dialog here, where pwc_tars's users and groups are. The
 * iframe shows this page's theme and language, and follows them when they change. When
 * Langflow's session ends inside the iframe, the sign-in page it lands on asks this page to sign
 * it in again, into the workspace chosen here.
 */
export default function LangflowView() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const [workspace, setWorkspace] = useState<Workspace>(OWN_WORKSPACE);
  const [src, setSrc] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const nextRef = useRef<string | undefined>(undefined);
  const [shareRequest, setShareRequest] = useState<WorkflowShareRequest | null>(null);
  useWorkflowShareRequests(frameRef, langflowOrigin(), setShareRequest);
  const appearance = useWorkflowAppearance();
  const postAppearance = useWorkflowAppearanceSync(frameRef, langflowOrigin(), appearance);
  const { mutate, isError, error } = useTarsWorkflowTicketMutation({
    onSuccess: ({ ticket }) =>
      setSrc(langflowSignInUrl(ticket, { appearance, next: nextRef.current })),
  });

  const signIn = useCallback(
    (target: Workspace, next?: string) => {
      nextRef.current = next;
      setSrc(null);
      mutate(actAsOf(target));
    },
    [mutate],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const reauth = readReauth(event, frameRef.current?.contentWindow);
      if (reauth) {
        signIn(workspace, reauth.next);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [signIn, workspace]);

  useEffect(() => {
    signIn(OWN_WORKSPACE);
  }, [signIn]);

  const switchWorkspace = (target: Workspace) => {
    setWorkspace(target);
    signIn(target);
  };

  const renderContent = () => {
    if (isError) {
      const { message, canRetry } = workflowSignInFailure(error);
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
          <p role="alert" className="text-text-secondary text-sm">
            {localize(message)}
          </p>
          {canRetry && (
            <Button variant="outline" onClick={() => signIn(workspace)}>
              {localize('com_ui_retry')}
            </Button>
          )}
        </div>
      );
    }
    if (!src) {
      return (
        <div
          className="flex h-full w-full items-center justify-center"
          aria-busy="true"
          aria-label={localize('com_ui_loading')}
        >
          <Spinner className="text-text-secondary" />
        </div>
      );
    }
    return (
      <iframe
        ref={frameRef}
        src={src}
        onLoad={postAppearance}
        title={localize('com_ui_langflow')}
        className="h-full w-full border-0"
        allow="clipboard-read; clipboard-write"
      />
    );
  };

  return (
    <div className="bg-surface-primary flex h-full w-full flex-col overflow-hidden">
      {isAdmin && <WorkspaceSwitcher value={workspace} onChange={switchWorkspace} />}
      <div className="min-h-0 flex-1">{renderContent()}</div>
      <WorkflowShareDialog request={shareRequest} onClose={() => setShareRequest(null)} />
    </div>
  );
}
