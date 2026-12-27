import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Spinner } from '@librechat/client';
import { langflowSignInUrl, openLangflow } from '~/utils/langflow';
import { useTarsWorkflowTicketMutation } from '~/data-provider';
import { framingPage, requestReauth } from './reauth';
import { workflowSignInFailure } from './failure';
import { useLocalize } from '~/hooks';

const SYSTEM_FOR_ADMIN = { type: 'system-for-admin' } as const;
/** How long a framing page has to take the sign-in over before this page signs in itself. */
const REAUTH_WAIT_MS = 2000;

/**
 * Where Langflow opened at its own address sends the browser to sign in: the person signed in
 * here (LibreChat's own login first, through the route guard, when nobody is) gets a fresh
 * one-time Workflow ticket and goes back to Langflow with it, landing on the page Langflow was
 * first asked for (`next`). The same sign-in the Workflow page's iframe uses, in a whole page.
 * A pwc_tars admin lands in the system account, where the shared flows are (the server checks
 * the role with pwc_tars and audits it, as for a switch on the Workflow page); anyone else in
 * their own workspace. Inside the Workflow page's iframe (Langflow's session ran out there) it
 * leaves the sign-in to that page, which keeps the workspace chosen in its switcher.
 */
export default function WorkflowSignIn() {
  const localize = useLocalize();
  const [params] = useSearchParams();
  const next = params.get('next') ?? undefined;
  const { mutate, isError, error } = useTarsWorkflowTicketMutation({
    onSuccess: ({ ticket }) => openLangflow(langflowSignInUrl(ticket, { next })),
  });

  const signIn = useCallback(() => mutate(SYSTEM_FOR_ADMIN), [mutate]);

  useEffect(() => {
    const host = framingPage();
    if (!host) {
      signIn();
      return;
    }
    const fallback = window.setTimeout(signIn, REAUTH_WAIT_MS);
    const stop = requestReauth(host, next, () => window.clearTimeout(fallback));
    return () => {
      stop();
      window.clearTimeout(fallback);
    };
  }, [signIn, next]);

  if (isError) {
    const { message, canRetry } = workflowSignInFailure(error);
    return (
      <div className="bg-surface-primary flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert" className="text-text-secondary text-sm">
          {localize(message)}
        </p>
        {canRetry && (
          <Button variant="outline" onClick={signIn}>
            {localize('com_ui_retry')}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div
      className="bg-surface-primary flex h-full w-full flex-col items-center justify-center gap-3"
      aria-busy="true"
    >
      <Spinner tone="secondary" />
      <p role="status" className="text-text-secondary text-sm">
        {localize('com_ui_langflow_signing_in')}
      </p>
    </div>
  );
}
