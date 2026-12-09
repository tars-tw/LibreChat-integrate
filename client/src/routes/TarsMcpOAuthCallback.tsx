import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Spinner } from '@librechat/client';
import { buildLoginRedirectUrl } from 'librechat-data-provider';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { TarsMcpOAuthNotice } from '~/components/McpSettings/oauthLink';
import {
  announceTarsMcpOAuth,
  TARS_MCP_OAUTH_RETURN_KEY,
} from '~/components/McpSettings/oauthLink';
import { useCompleteTarsMcpUserOAuthMutation } from '~/data-provider';
import { AuthContextProvider } from '~/hooks/AuthContext';
import { useAuthContext, useLocalize } from '~/hooks';

/** What the provider sent back, read once before the address is cleaned. */
interface ProviderReturn {
  code: string | null;
  state: string | null;
  error: string | null;
}

function readReturn(search: string): ProviderReturn {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  return {
    code: params.get('code'),
    state: params.get('state'),
    error: error != null ? params.get('error_description') || error : null,
  };
}

/**
 * Reports the outcome to the window that started the link, then closes this one when it is the
 * popup. A full-page sign-in left a return address behind instead, and stays to offer the way back.
 */
function notifyOpener(notice: TarsMcpOAuthNotice): void {
  announceTarsMcpOAuth(notice);
  if (sessionStorage.getItem(TARS_MCP_OAUTH_RETURN_KEY) == null) {
    window.close();
  }
}

function Finish({ result }: { result: ProviderReturn }) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { isAuthenticated, isAuthReady } = useAuthContext();
  const [outcome, setOutcome] = useState<{ ok: boolean; message?: string } | null>(null);
  // The code is single-use; never post it twice
  const sent = useRef(false);
  const complete = useCompleteTarsMcpUserOAuthMutation();

  useEffect(() => {
    if (!isAuthReady || !isAuthenticated || sent.current) {
      return;
    }
    sent.current = true;
    if (result.error != null) {
      setOutcome({ ok: false, message: result.error });
      notifyOpener({ ok: false, message: result.error });
      return;
    }
    if (!result.code || !result.state) {
      const message = localize('com_ui_tars_mcp_oauth_missing_params');
      setOutcome({ ok: false, message });
      notifyOpener({ ok: false, message });
      return;
    }
    complete.mutate(
      { code: result.code, state: result.state },
      {
        onSuccess: (data) => {
          const account = data.result?.account ?? undefined;
          setOutcome({ ok: true, message: account });
          notifyOpener({ ok: true, account });
        },
        onError: (error) => {
          const message = (error as Error)?.message || localize('com_ui_tars_mcp_oauth_failed');
          setOutcome({ ok: false, message });
          notifyOpener({ ok: false, message });
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthReady, isAuthenticated]);

  if (!isAuthReady) {
    return <Spinner className="size-5" />;
  }
  if (!isAuthenticated) {
    return <Navigate to={buildLoginRedirectUrl('/c/new', '', '')} replace />;
  }
  const goBack = () => {
    const target = sessionStorage.getItem(TARS_MCP_OAUTH_RETURN_KEY) || '/c/new';
    sessionStorage.removeItem(TARS_MCP_OAUTH_RETURN_KEY);
    navigate(target, { replace: true });
  };
  if (outcome == null) {
    return (
      <p role="status" className="text-text-secondary flex items-center gap-2 text-sm">
        <Spinner className="size-4" />
        <span>{localize('com_ui_tars_mcp_oauth_linking')}</span>
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant={outcome.ok ? 'success' : 'error'}>
        {outcome.ok
          ? localize('com_ui_tars_mcp_oauth_linked')
          : localize('com_ui_tars_mcp_oauth_failed')}
        {outcome.message ? `：${outcome.message}` : ''}
      </Alert>
      <Button type="button" variant="outline" onClick={goBack}>
        {localize('com_ui_tars_mcp_oauth_back')}
      </Button>
    </div>
  );
}

/**
 * The page the provider returns to after a user links an account for a server pwc_tars runs on the
 * user's own sign-in. It hands the code to pwc_tars as the signed-in user, then reports back to the
 * window that opened the sign-in.
 */
export default function TarsMcpOAuthCallback() {
  const localize = useLocalize();
  const location = useLocation();
  const navigate = useNavigate();
  const [result] = useState(() => readReturn(location.search));

  useEffect(() => {
    if (location.search) {
      // Keep the code out of the history and any sign-in redirect
      navigate({ pathname: location.pathname, search: '' }, { replace: true });
    }
  }, [location.search, location.pathname, navigate]);

  return (
    <main className="bg-surface-primary text-text-primary min-h-screen">
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-6">
        <h1 className="text-xl font-semibold">{localize('com_ui_tars_mcp_oauth_title')}</h1>
        {location.search ? (
          <Spinner className="size-5" />
        ) : (
          <AuthContextProvider>
            <Finish result={result} />
          </AuthContextProvider>
        )}
      </div>
    </main>
  );
}
