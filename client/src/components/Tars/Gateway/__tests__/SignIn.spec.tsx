import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import GatewaySignIn, { readAuthorizeRequest } from '../SignIn';

let mockOutcomes: Array<{ redirect: string } | { status: number } | 'pending'> = [];
const mockMutate = jest.fn();
const mockLeaveFor = jest.fn();

/** Mirrors react-query's mutation: a stable `mutate` that clears the last error, then settles. */
jest.mock('~/data-provider', () => ({
  useTarsLiteLLMAuthorizeMutation: (options: {
    onSuccess?: (data: { redirect: string }) => void;
  }) => {
    const { useCallback, useRef, useState } = jest.requireActual<typeof import('react')>('react');
    const [error, setError] = useState<unknown>(undefined);
    const optionsRef = useRef(options);
    optionsRef.current = options;
    const mutate = useCallback((body: unknown) => {
      mockMutate(body);
      setError(undefined);
      const outcome = mockOutcomes.shift();
      if (outcome === 'pending') {
        return;
      }
      if (outcome && 'redirect' in outcome) {
        optionsRef.current.onSuccess?.(outcome);
        return;
      }
      setError({ response: { status: outcome?.status ?? 500 } });
    }, []);
    return { isError: error !== undefined, error, mutate };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('../leave', () => ({
  leaveFor: (url: string) => mockLeaveFor(url),
}));

const QUERY =
  'client_id=tars-llm&redirect_uri=http%3A%2F%2Fllm.test%2Fsso%2Fcallback&response_type=code&state=s-1&scope=openid';
const CALLBACK = 'http://llm.test/sso/callback?code=c-1&state=s-1';

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <GatewaySignIn />
    </MemoryRouter>,
  );

describe('GatewaySignIn', () => {
  beforeEach(() => {
    mockOutcomes = [];
    mockMutate.mockClear();
    mockLeaveFor.mockClear();
  });

  it('passes the authorization request on and goes to the address the server answers', () => {
    mockOutcomes = [{ redirect: CALLBACK }];
    renderAt(`/litellm/sign-in?${QUERY}`);

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith({
      client_id: 'tars-llm',
      redirect_uri: 'http://llm.test/sso/callback',
      response_type: 'code',
      state: 's-1',
    });
    expect(mockLeaveFor).toHaveBeenCalledWith(CALLBACK);
  });

  it('shows progress while the code is on its way', () => {
    mockOutcomes = ['pending'];
    renderAt(`/litellm/sign-in?${QUERY}`);

    expect(screen.getByRole('status')).toHaveTextContent('com_ui_tars_llm_signing_in');
    expect(mockLeaveFor).not.toHaveBeenCalled();
  });

  it('asks nothing of the server for a link that names no client or callback', () => {
    renderAt('/litellm/sign-in?state=s-1');

    expect(mockMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_llm_signin_bad_request');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    [400, 'com_ui_tars_llm_signin_bad_request'],
    [403, 'com_ui_tars_llm_signin_no_account'],
    [503, 'com_ui_tars_llm_signin_not_configured'],
  ])('explains a %s without offering a retry', (status, message) => {
    mockOutcomes = [{ status }];
    renderAt(`/litellm/sign-in?${QUERY}`);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('retries a transient failure', async () => {
    mockOutcomes = [{ status: 502 }, { redirect: CALLBACK }];
    renderAt(`/litellm/sign-in?${QUERY}`);

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_llm_signin_failed');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));

    expect(mockMutate).toHaveBeenCalledTimes(2);
    expect(mockLeaveFor).toHaveBeenCalledWith(CALLBACK);
  });
});

describe('readAuthorizeRequest', () => {
  it('keeps the PKCE challenge and drops what the server does not take', () => {
    const params = new URLSearchParams(
      `${QUERY}&code_challenge=abc&code_challenge_method=S256&nonce=n`,
    );
    expect(readAuthorizeRequest(params)).toEqual({
      client_id: 'tars-llm',
      redirect_uri: 'http://llm.test/sso/callback',
      response_type: 'code',
      state: 's-1',
      code_challenge: 'abc',
      code_challenge_method: 'S256',
    });
  });
});
