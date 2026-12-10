import userEvent from '@testing-library/user-event';
import type { TStartupConfig } from 'librechat-data-provider';
import * as endpointQueries from '~/data-provider/Endpoints/queries';
import * as miscDataProvider from '~/data-provider/Misc/queries';
import * as authMutations from '~/data-provider/Auth/mutations';
import { render, getByTestId } from 'test/layout-test-utils';
import * as authQueries from '~/data-provider/Auth/queries';
import Login from '../LoginForm';

jest.mock('librechat-data-provider/react-query');

const mockLogin = jest.fn();

const mockStartupConfig: TStartupConfig = {
  socialLogins: ['google', 'facebook', 'openid', 'github', 'discord', 'saml'],
  discordLoginEnabled: true,
  facebookLoginEnabled: true,
  githubLoginEnabled: true,
  googleLoginEnabled: true,
  openidLoginEnabled: true,
  passkeyLoginEnabled: false,
  appleLoginEnabled: false,
  openidLabel: 'Test OpenID',
  openidImageUrl: 'http://test-server.com',
  openidAutoRedirect: false,
  samlLoginEnabled: true,
  samlLabel: 'Test SAML',
  samlImageUrl: 'http://test-server.com',
  registrationEnabled: true,
  emailLoginEnabled: true,
  socialLoginEnabled: true,
  passwordResetEnabled: true,
  serverDomain: 'mock-server',
  appTitle: '',
  ldap: {
    enabled: false,
  },
  emailEnabled: false,
  showBirthdayIcon: false,
  helpAndFaqURL: '',
  sharedLinksEnabled: true,
  publicSharedLinksEnabled: true,
  allowAccountDeletion: true,
  allowEmailChange: true,
};

const setup = ({
  useGetUserQueryReturnValue = {
    isLoading: false,
    isError: false,
    data: {},
  },
  useLoginUserReturnValue = {
    isLoading: false,
    isError: false,
    mutate: jest.fn(),
    data: {},
    isSuccess: false,
  },
  useRefreshTokenMutationReturnValue = {
    isLoading: false,
    isError: false,
    mutate: jest.fn(),
    data: {
      token: 'mock-token',
      user: {},
    },
  },
  useGetStartupConfigReturnValue = {
    isLoading: false,
    isError: false,
    data: mockStartupConfig,
  },
  useGetBannerQueryReturnValue = {
    isLoading: false,
    isError: false,
    data: {},
  },
} = {}) => {
  const mockUseLoginUser = jest
    .spyOn(authMutations, 'useLoginUserMutation')
    //@ts-ignore - we don't need all parameters of the QueryObserverSuccessResult
    .mockReturnValue(useLoginUserReturnValue);
  const mockUseGetUserQuery = jest
    .spyOn(authQueries, 'useGetUserQuery')
    //@ts-ignore - we don't need all parameters of the QueryObserverSuccessResult
    .mockReturnValue(useGetUserQueryReturnValue);
  const mockUseGetStartupConfig = jest
    .spyOn(endpointQueries, 'useGetStartupConfig')
    //@ts-ignore - we don't need all parameters of the QueryObserverSuccessResult
    .mockReturnValue(useGetStartupConfigReturnValue);
  const mockUseRefreshTokenMutation = jest
    .spyOn(authMutations, 'useRefreshTokenMutation')
    //@ts-ignore - we don't need all parameters of the QueryObserverSuccessResult
    .mockReturnValue(useRefreshTokenMutationReturnValue);
  const mockUseGetBannerQuery = jest
    .spyOn(miscDataProvider, 'useGetBannerQuery')
    //@ts-ignore - we don't need all parameters of the QueryObserverSuccessResult
    .mockReturnValue(useGetBannerQueryReturnValue);
  return {
    mockUseLoginUser,
    mockUseGetUserQuery,
    mockUseGetStartupConfig,
    mockUseRefreshTokenMutation,
    mockUseGetBannerQuery,
  };
};

beforeEach(() => {
  setup();
});

test('renders login form', () => {
  const { getByLabelText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={mockStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  expect(getByLabelText(/email/i)).toHaveClass('h-theme-auth-field');
  expect(getByLabelText(/password/i)).toBeInTheDocument();
});

test('submits login form', async () => {
  const { getByLabelText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={mockStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  const emailInput = getByLabelText(/email/i);
  const passwordInput = getByLabelText(/password/i);
  const submitButton = getByTestId(document.body, 'login-button');

  await userEvent.type(emailInput, 'test@example.com');
  await userEvent.type(passwordInput, 'password');
  await userEvent.click(submitButton);

  expect(mockLogin).toHaveBeenCalledWith({ email: 'test@example.com', password: 'password' });
});

test('displays validation error messages', async () => {
  const { getByLabelText, getByText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={mockStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  const emailInput = getByLabelText(/email/i);
  const passwordInput = getByLabelText(/password/i);
  const submitButton = getByTestId(document.body, 'login-button');

  await userEvent.type(emailInput, 'test');
  await userEvent.type(passwordInput, 'pass');
  await userEvent.click(submitButton);

  expect(getByText(/You must enter a valid email address/i)).toBeInTheDocument();
  expect(getByText(/Password must be at least 8 characters/i)).toBeInTheDocument();
});

const ldapStartupConfig: TStartupConfig = {
  ...mockStartupConfig,
  tarsAuth: true,
  tarsSso: { enabled: true, type: 'ldap' },
};

const fillAndSubmit = async (getByLabelText: (text: RegExp) => HTMLElement) => {
  await userEvent.type(getByLabelText(/email/i), 'ad.user');
  await userEvent.type(getByLabelText(/^password$/i), 'password');
  await userEvent.click(getByTestId(document.body, 'login-button'));
};

test('checks the SSO option by default when pwc_tars has an LDAP SSO config', async () => {
  const { getByLabelText, getByRole } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={ldapStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  expect(getByRole('checkbox', { name: /sso/i })).toBeChecked();

  await fillAndSubmit(getByLabelText);

  expect(mockLogin).toHaveBeenLastCalledWith({
    email: 'ad.user',
    password: 'password',
    use_sso: true,
  });
});

test('signs in with local credentials once the SSO option is unchecked', async () => {
  const { getByLabelText, getByRole } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={ldapStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  await userEvent.click(getByRole('checkbox', { name: /sso/i }));

  await fillAndSubmit(getByLabelText);

  expect(mockLogin).toHaveBeenLastCalledWith({
    email: 'ad.user',
    password: 'password',
    use_sso: false,
  });
});

test('accepts an AD password shorter than 8 characters with the SSO option checked', async () => {
  const { getByLabelText, queryByText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={ldapStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  await userEvent.type(getByLabelText(/email/i), 'ad.user');
  await userEvent.type(getByLabelText(/^password$/i), 'short1');
  await userEvent.click(getByTestId(document.body, 'login-button'));

  expect(queryByText(/Password must be at least 8 characters/i)).not.toBeInTheDocument();
  expect(mockLogin).toHaveBeenLastCalledWith({
    email: 'ad.user',
    password: 'short1',
    use_sso: true,
  });
});

test('still requires 8 characters for a local sign-in with the SSO option unchecked', async () => {
  const { getByLabelText, getByRole, getByText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={ldapStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  await userEvent.click(getByRole('checkbox', { name: /sso/i }));
  await userEvent.type(getByLabelText(/email/i), 'local.user');
  await userEvent.type(getByLabelText(/^password$/i), 'short1');
  await userEvent.click(getByTestId(document.body, 'login-button'));

  expect(getByText(/Password must be at least 8 characters/i)).toBeInTheDocument();
  expect(mockLogin).not.toHaveBeenCalled();
});

test('shows no SSO option without an LDAP SSO config', () => {
  const { queryByRole } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={{ ...mockStartupConfig, tarsAuth: true }}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  expect(queryByRole('checkbox', { name: /sso/i })).not.toBeInTheDocument();
});

test('asks for the username, not an email, when TARS signs in by username', async () => {
  const { getByText, queryByText } = render(
    <Login
      onSubmit={mockLogin}
      startupConfig={ldapStartupConfig}
      error={undefined}
      setError={jest.fn()}
    />,
  );
  await userEvent.click(getByTestId(document.body, 'login-button'));

  expect(getByText(/Username is required/i)).toBeInTheDocument();
  expect(queryByText(/Email is required/i)).not.toBeInTheDocument();
});
