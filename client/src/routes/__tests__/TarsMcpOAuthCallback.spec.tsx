import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TarsMcpOAuthCallback from '../TarsMcpOAuthCallback';

const mockComplete = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ isAuthenticated: true, isAuthReady: true }),
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContextProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('~/data-provider', () => ({
  useCompleteTarsMcpUserOAuthMutation: () => ({
    mutate: (
      input: { code: string; state: string },
      options: { onSuccess: (data: { result: { account: string } }) => void },
    ) => {
      mockComplete(input);
      options.onSuccess({ result: { account: 'alice@contoso.com' } });
    },
  }),
}));

const RETURN_KEY = 'tars_mcp_oauth_return';

const renderCallback = () =>
  render(
    <MemoryRouter initialEntries={['/tars/mcp/oauth/callback?code=c1&state=s1']}>
      <Routes>
        <Route path="/tars/mcp/oauth/callback" element={<TarsMcpOAuthCallback />} />
      </Routes>
    </MemoryRouter>,
  );

describe('TarsMcpOAuthCallback', () => {
  let close: jest.SpyInstance;
  let announced: string[];

  beforeEach(() => {
    mockComplete.mockClear();
    sessionStorage.clear();
    close = jest.spyOn(window, 'close').mockImplementation(() => undefined);
    announced = [];
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (key === 'tars-mcp-oauth') {
        announced.push(value);
      }
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('links the account, announces it and closes the popup', async () => {
    renderCallback();

    await waitFor(() => expect(mockComplete).toHaveBeenCalledWith({ code: 'c1', state: 's1' }));
    expect(JSON.parse(announced[0])).toMatchObject({ ok: true, account: 'alice@contoso.com' });
    expect(close).toHaveBeenCalled();
  });

  it('stays open with a way back after a full-page sign-in', async () => {
    jest
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation((key) => (key === RETURN_KEY ? '/c/new' : null));
    renderCallback();

    await waitFor(() => expect(mockComplete).toHaveBeenCalled());
    expect(announced).toHaveLength(1);
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'com_ui_tars_mcp_oauth_back' })).toBeInTheDocument();
  });
});
