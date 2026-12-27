import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Spinner } from '@librechat/client';
import type { TTarsLiteLLMAuthorizeRequest } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useTarsLiteLLMAuthorizeMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { leaveFor } from './leave';

const FORWARDED = [
  'client_id',
  'redirect_uri',
  'response_type',
  'state',
  'code_challenge',
  'code_challenge_method',
] as const;

/** The authorization request as LiteLLM's redirect carried it; null when it names no client or callback. */
export function readAuthorizeRequest(params: URLSearchParams): TTarsLiteLLMAuthorizeRequest | null {
  const entries = FORWARDED.flatMap((name) => {
    const value = params.get(name);
    return value ? [[name, value] as const] : [];
  });
  const request = Object.fromEntries(entries) as Partial<TTarsLiteLLMAuthorizeRequest>;
  if (!request.client_id || !request.redirect_uri) {
    return null;
  }
  return { ...request, client_id: request.client_id, redirect_uri: request.redirect_uri };
}

const statusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

/** What to tell the user when no code could be had; only a transient failure offers a retry. */
export function gatewaySignInFailure(error: unknown): {
  message: TranslationKeys;
  canRetry: boolean;
} {
  const status = statusOf(error);
  if (status === 400) {
    return { message: 'com_ui_tars_llm_signin_bad_request', canRetry: false };
  }
  if (status === 403) {
    return { message: 'com_ui_tars_llm_signin_no_account', canRetry: false };
  }
  if (status === 503) {
    return { message: 'com_ui_tars_llm_signin_not_configured', canRetry: false };
  }
  return { message: 'com_ui_tars_llm_signin_failed', canRetry: true };
}

/**
 * The authorization page of TARS-LLM's sign-in: LiteLLM's Admin UI sends the browser here, the
 * person signed in to LibreChat (its own login first, through the route guard, when nobody is)
 * gets a one-time code, and the browser goes back to LiteLLM's callback with it. The server
 * decides where a code may go, so the address is followed as returned.
 */
export default function GatewaySignIn() {
  const localize = useLocalize();
  const [params] = useSearchParams();
  const request = readAuthorizeRequest(params);
  const { mutate, isError, error } = useTarsLiteLLMAuthorizeMutation({
    onSuccess: ({ redirect }) => leaveFor(redirect),
  });
  const query = params.toString();

  const signIn = useCallback(() => {
    const body = readAuthorizeRequest(new URLSearchParams(query));
    if (body) {
      mutate(body);
    }
  }, [mutate, query]);

  useEffect(signIn, [signIn]);

  if (!request || isError) {
    const { message, canRetry } = request
      ? gatewaySignInFailure(error)
      : { message: 'com_ui_tars_llm_signin_bad_request' as const, canRetry: false };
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
        {localize('com_ui_tars_llm_signing_in')}
      </p>
    </div>
  );
}
