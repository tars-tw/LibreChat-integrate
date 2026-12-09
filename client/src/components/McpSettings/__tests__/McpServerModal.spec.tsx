import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import type { TTarsMcpServer } from 'librechat-data-provider';
import McpServerModal from '../McpServerModal';

const mockUpdate = jest.fn();
const mockCreate = jest.fn();
const mockSync = jest.fn();
const mockShowToast = jest.fn();
let mockStartupConfig: { serverDomain: string } | undefined;
let pointerX = 0;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { field?: string }) =>
    values?.field ? `${key}:${values.field}` : key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/data-provider', () => {
  const idle = { mutateAsync: jest.fn(), isLoading: false };
  return {
    useGetStartupConfig: () => ({ data: mockStartupConfig }),
    useSyncTarsMcpServerMutation: () => ({ mutateAsync: mockSync, isLoading: false }),
    useUpdateTarsMcpServerMutation: () => ({ mutateAsync: mockUpdate, isLoading: false }),
    useCreateTarsMcpServerMutation: () => ({ mutateAsync: mockCreate, isLoading: false }),
    useParseTarsMcpOpenapiMutation: () => idle,
    useTarsMcpSystemVariablesQuery: () => ({ data: [] }),
  };
});

const server = (auth: Record<string, unknown> = {}): TTarsMcpServer =>
  ({
    id: 's1',
    name: 'Issues',
    code: 'issues',
    type: 'external',
    is_enabled: true,
    connection_config: {
      transport: 'streamable_http',
      url: 'https://mcp.example.com/mcp',
      auth: {
        type: 'oidc',
        issuer: 'https://idp.example.com',
        client_id: 'librechat',
        scope: 'openid offline_access',
        has_client_secret: true,
        ...auth,
      },
    },
  }) as unknown as TTarsMcpServer;

const renderModal = (target = server()) => {
  render(<McpServerModal server={target} open onOpenChange={jest.fn()} />);
  const tab = screen
    .getAllByRole('tab')
    .find((item) => item.getAttribute('id')?.endsWith('connection'));
  fireEvent.mouseDown(tab as HTMLElement);
};

const tabNamed = (suffix: string) =>
  screen
    .getAllByRole('tab')
    .find((item) => item.getAttribute('id')?.endsWith(suffix)) as HTMLElement;

const openTab = (suffix: string) => fireEvent.mouseDown(tabNamed(suffix));

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });

const save = () => fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

const pick = async (dropdown: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: dropdown }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

describe('McpServerModal OIDC', () => {
  beforeEach(() => {
    mockUpdate.mockReset().mockResolvedValue({ server: { id: 's1' } });
    mockSync.mockReset();
    mockShowToast.mockReset();
    mockStartupConfig = { serverDomain: 'https://chat.example.com/' };
  });

  it('shows the redirect URI the backend will send, built from the server domain', () => {
    renderModal();
    expect(
      screen.getByText('https://chat.example.com/api/mcp/tars_issues/oauth/callback'),
    ).toBeInTheDocument();
  });

  it('shows no redirect URI until the server domain is known', () => {
    mockStartupConfig = undefined;
    renderModal();
    expect(screen.queryByText(/oauth\/callback/)).not.toBeInTheDocument();
  });

  it('never fills in the stored secret, and saves a blank one to keep it', async () => {
    renderModal();
    const secret = screen.getByLabelText('com_ui_tars_mcp_oidc_client_secret');
    expect(secret).toHaveValue('');
    expect(secret).toHaveAttribute('placeholder', 'com_ui_tars_mcp_oidc_secret_kept');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate.mock.calls[0][0].data.connection_config.auth).toEqual({
      type: 'oidc',
      issuer: 'https://idp.example.com',
      client_id: 'librechat',
      client_secret: '',
      scope: 'openid offline_access',
      audience: '',
      redirect_uris: [],
    });
  });

  it('skips the tool sync, which pwc_tars cannot do for an OIDC server', async () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_mcp_oidc_saved',
        status: 'success',
      }),
    );
    expect(mockSync).not.toHaveBeenCalled();
  });

  it.each([
    ['com_ui_tars_mcp_oidc_issuer', 'com_ui_tars_mcp_oidc_issuer_help'],
    ['com_ui_tars_mcp_oidc_client_secret', 'com_ui_tars_mcp_oidc_client_secret_help'],
    ['com_ui_tars_mcp_oidc_scope', 'com_ui_tars_mcp_oidc_scope_help'],
    ['com_ui_tars_mcp_oidc_audience', 'com_ui_tars_mcp_oidc_audience_help'],
  ])('explains %s from a focusable help button without losing its label', async (label, help) => {
    renderModal();

    expect(screen.getByLabelText(label, { exact: false, selector: 'input' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: `com_ui_tars_field_help:${label}` });
    expect(button).toHaveAttribute('type', 'button');
    /** Ariakit ignores a move without a position change unless NODE_ENV is `test`; CI runs `development`. */
    pointerX += 1;
    fireEvent.mouseEnter(button);
    fireEvent.mouseMove(button, { screenX: pointerX });

    expect(await screen.findByText(help)).toBeInTheDocument();
  });

  it('adds no help button to the client ID', () => {
    renderModal();

    expect(
      screen.queryByRole('button', {
        name: 'com_ui_tars_field_help:com_ui_tars_mcp_oidc_client_id',
      }),
    ).not.toBeInTheDocument();
  });

  it('refuses to save without an issuer or client ID', () => {
    renderModal(server({ issuer: '' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_oidc_required',
      status: 'error',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('clears the OIDC choice when the transport leaves streamable_http, so the save syncs', async () => {
    mockSync.mockResolvedValue({ result: {} });
    renderModal();
    await pick('com_ui_tars_mcp_transport', 'com_ui_tars_mcp_transport_stdio');
    fireEvent.change(screen.getByLabelText('com_ui_tars_mcp_command', { exact: false }), {
      target: { value: 'npx' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() => expect(mockSync).toHaveBeenCalledWith('s1'));
    expect(mockUpdate.mock.calls[0][0].data.connection_config).not.toHaveProperty('auth');
    expect(mockShowToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_tars_mcp_oidc_saved' }),
    );
  });

  it('ignores the hidden headers field when OIDC is selected', async () => {
    renderModal(server({ type: 'bearer' }));
    fireEvent.change(screen.getByLabelText('com_ui_tars_mcp_headers_json'), {
      target: { value: '{not json' },
    });
    await pick('com_ui_tars_mcp_auth', 'com_ui_tars_mcp_auth_oidc');
    expect(screen.queryByLabelText('com_ui_tars_mcp_headers_json')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate.mock.calls[0][0].data.connection_config).not.toHaveProperty('headers');
  });

  it('still refuses invalid headers JSON on a server without OIDC', () => {
    renderModal(server({ type: 'bearer' }));
    fireEvent.change(screen.getByLabelText('com_ui_tars_mcp_headers_json'), {
      target: { value: '{not json' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_headers_invalid',
      status: 'error',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  describe('on an OpenAPI server', () => {
    const openapiServer = (auth: Record<string, unknown> = {}): TTarsMcpServer =>
      ({
        id: 's2',
        name: 'Orders',
        code: 'orders',
        type: 'openapi',
        is_enabled: true,
        connection_config: {
          openapi_url: 'https://orders.example.com/openapi.json',
          base_url: 'https://orders.example.com',
          auth: {
            type: 'oidc',
            issuer: 'https://idp.example.com',
            client_id: 'librechat',
            has_client_secret: false,
            ...auth,
          },
        },
      }) as unknown as TTarsMcpServer;

    it("explains that TARS runs the tools on each user's token", () => {
      renderModal(openapiServer());
      expect(screen.getByText('com_ui_tars_mcp_oidc_api_hint')).toBeInTheDocument();
      expect(screen.queryByText('com_ui_tars_mcp_oidc_hint')).not.toBeInTheDocument();
    });

    it('saves the spec with the OIDC block and syncs its tools from it', async () => {
      mockSync.mockResolvedValue({ result: {} });
      renderModal(openapiServer());
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

      await waitFor(() => expect(mockSync).toHaveBeenCalledWith('s1'));
      expect(mockUpdate.mock.calls[0][0].data.connection_config).toMatchObject({
        openapi_url: 'https://orders.example.com/openapi.json',
        base_url: 'https://orders.example.com',
        auth: { type: 'oidc', issuer: 'https://idp.example.com', client_id: 'librechat' },
      });
      expect(mockShowToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'com_ui_tars_mcp_oidc_saved' }),
      );
    });

    it('refuses to save without an issuer', () => {
      renderModal(openapiServer({ issuer: '' }));
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_mcp_oidc_required',
        status: 'error',
      });
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('refuses to save without the API URL the token is sent to', () => {
      const server = openapiServer();
      renderModal({
        ...server,
        connection_config: { ...server.connection_config, base_url: '' },
      } as TTarsMcpServer);
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_mcp_base_url_required',
        status: 'error',
      });
      expect(mockUpdate).not.toHaveBeenCalled();
    });
  });
});

describe('McpServerModal fields', () => {
  beforeEach(() => {
    mockCreate.mockReset().mockResolvedValue({ server: { id: 'new' } });
    mockUpdate.mockReset().mockResolvedValue({ server: { id: 's1' } });
    mockSync.mockReset().mockResolvedValue({ result: {} });
    mockShowToast.mockReset();
    mockStartupConfig = undefined;
  });

  const renderNew = () => render(<McpServerModal open onOpenChange={jest.fn()} />);

  it('keeps the name and the OpenAPI URL in their own fields', async () => {
    renderNew();
    type('com_ui_name', 'Orders');
    type('com_ui_tars_mcp_code', 'orders');
    openTab('connection');
    expect(screen.getByLabelText('com_ui_tars_mcp_openapi_url', { exact: false })).toHaveValue('');
    type('com_ui_tars_mcp_openapi_url', 'https://orders.example.com/openapi.json');
    save();

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      name: 'Orders',
      code: 'orders',
      connection_config: { openapi_url: 'https://orders.example.com/openapi.json', timeout: 30 },
    });
  });

  it('requires a code before it asks TARS, which refuses a server without one', () => {
    renderNew();
    type('com_ui_name', 'Orders');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_code_required',
      status: 'error',
    });
    expect(screen.getByLabelText('com_ui_tars_mcp_code', { exact: false })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('sends a cleared description, tag list and priority, so the stored ones go', async () => {
    render(
      <McpServerModal
        open
        onOpenChange={jest.fn()}
        server={
          {
            id: 's1',
            name: 'Issues',
            code: 'issues',
            description: 'Issue tracker',
            tags: ['ops'],
            priority: 5,
            type: 'external',
            is_enabled: true,
            connection_config: { transport: 'stdio', command: 'uvx' },
          } as unknown as TTarsMcpServer
        }
      />,
    );
    type('com_ui_description', '');
    type('com_ui_tars_mcp_tags', '');
    type('com_ui_tars_mcp_priority', '');
    save();

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate.mock.calls[0][0].data).toMatchObject({
      description: '',
      tags: [],
      priority: 0,
    });
  });

  it('opens the environment tab when its JSON is refused', () => {
    render(
      <McpServerModal
        open
        onOpenChange={jest.fn()}
        server={
          {
            id: 's1',
            name: 'Fetch',
            code: 'fetch',
            type: 'external',
            is_enabled: true,
            connection_config: { transport: 'stdio', command: 'uvx' },
          } as unknown as TTarsMcpServer
        }
      />,
    );
    openTab('env');
    type('com_ui_tars_mcp_env_vars_json', '["not", "an object"]');
    openTab('basic');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_env_vars_invalid',
      status: 'error',
    });
    expect(tabNamed('env')).toHaveAttribute('aria-selected', 'true');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('drops an auth choice the new server type does not offer instead of failing on it', async () => {
    renderNew();
    type('com_ui_name', 'Fetch');
    type('com_ui_tars_mcp_code', 'fetch');
    openTab('connection');
    await pick('com_ui_tars_mcp_auth', 'com_ui_tars_mcp_auth_login');
    fireEvent.change(screen.getByLabelText('com_ui_tars_mcp_auth_credentials'), {
      target: { value: '{broken' },
    });
    openTab('basic');
    await pick('com_ui_tars_mcp_type', 'com_ui_tars_mcp_type_external');
    openTab('connection');
    type('com_ui_tars_mcp_command', 'uvx');
    save();

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0].connection_config).not.toHaveProperty('auth');
  });

  const externalServer = (config: Record<string, unknown>): TTarsMcpServer =>
    ({
      id: 's1',
      name: 'Fetch',
      code: 'fetch',
      type: 'external',
      is_enabled: true,
      connection_config: config,
    }) as unknown as TTarsMcpServer;

  it.each([
    ['a number', '{"PORT": 8080}'],
    ['a nested object', '{"OPTS": {"debug": true}}'],
  ])('refuses an environment variable whose value is %s', (_label, json) => {
    render(
      <McpServerModal
        open
        onOpenChange={jest.fn()}
        server={externalServer({ transport: 'stdio', command: 'uvx' })}
      />,
    );
    openTab('env');
    type('com_ui_tars_mcp_env_vars_json', json);
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_env_vars_invalid',
      status: 'error',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('refuses a header value that is not a string', () => {
    render(
      <McpServerModal
        open
        onOpenChange={jest.fn()}
        server={externalServer({ transport: 'streamable_http', url: 'https://mcp.example.com' })}
      />,
    );
    openTab('connection');
    type('com_ui_tars_mcp_headers_json', '{"X-Retries": 3}');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_headers_invalid',
      status: 'error',
    });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('refuses a static header row with a value but no name instead of dropping it', () => {
    renderNew();
    type('com_ui_name', 'Orders');
    type('com_ui_tars_mcp_code', 'orders');
    openTab('connection');
    type('com_ui_tars_mcp_openapi_url', 'https://orders.example.com/openapi.json');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_mcp_static_header_add' }));
    type('com_ui_tars_mcp_header_value', '{{TARS_CURRENT_USER_EMAIL}}');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_header_name_required',
      status: 'error',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('sends an API key in the header once the server becomes external', async () => {
    renderNew();
    type('com_ui_name', 'Search');
    type('com_ui_tars_mcp_code', 'search');
    openTab('connection');
    await pick('com_ui_tars_mcp_auth', 'com_ui_tars_mcp_auth_api_key');
    await pick('com_ui_tars_mcp_auth_location', 'com_ui_tars_mcp_auth_in_query');
    openTab('basic');
    await pick('com_ui_tars_mcp_type', 'com_ui_tars_mcp_type_external');
    openTab('connection');
    await pick('com_ui_tars_mcp_transport', 'com_ui_tars_mcp_transport_http');
    type('com_ui_tars_mcp_url', 'https://mcp.example.com/mcp');
    save();

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0].connection_config.auth).toMatchObject({
      type: 'api_key',
      in: 'header',
    });
  });

  it.each(['1.5', '1.0', '1e3'])('refuses priority %s, which is not a typed integer', (value) => {
    renderNew();
    type('com_ui_name', 'Orders');
    type('com_ui_tars_mcp_code', 'orders');
    type('com_ui_tars_mcp_priority', value);
    openTab('connection');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_priority_invalid',
      status: 'error',
    });
    expect(tabNamed('basic')).toHaveAttribute('aria-selected', 'true');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuses a timeout that is not a positive number rather than replacing it', () => {
    renderNew();
    type('com_ui_name', 'Orders');
    type('com_ui_tars_mcp_code', 'orders');
    openTab('connection');
    type('com_ui_tars_mcp_openapi_url', 'https://orders.example.com/openapi.json');
    type('com_ui_tars_mcp_timeout', 'abc');
    save();

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_timeout_invalid',
      status: 'error',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
