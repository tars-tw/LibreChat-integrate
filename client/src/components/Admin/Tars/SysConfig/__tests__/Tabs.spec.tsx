import React from 'react';
import userEvent from '@testing-library/user-event';
import { dataService } from 'librechat-data-provider';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SysConfigTabs from '../Tabs';

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getTarsSysConfigs: jest.fn(),
      getTarsFileExtensions: jest.fn(),
      getTarsToolMemorySettings: jest.fn(),
    },
  };
});

const getParameters = jest.mocked(dataService.getTarsSysConfigs);
const getFormats = jest.mocked(dataService.getTarsFileExtensions);
const getToolMemory = jest.mocked(dataService.getTarsToolMemorySettings);

const Address = () => <output data-testid="address">{useLocation().search}</output>;

function renderTabs(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <SysConfigTabs />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const parametersTab = () =>
  screen.getByRole('tab', { name: 'com_ui_tars_sys_config_tab_parameters' });
const formatsTab = () => screen.getByRole('tab', { name: 'com_ui_tars_sys_config_tab_formats' });
const toolMemoryTab = () =>
  screen.getByRole('tab', { name: 'com_ui_tars_sys_config_tab_tool_memory' });

beforeEach(() => {
  jest.clearAllMocks();
  getParameters.mockResolvedValue({ sysConfigs: [] });
  getFormats.mockResolvedValue({
    extensions: [{ extension: 's2p', parse: true, description: '', source: 'admin' }],
    previewTokens: 2000,
  });
  getToolMemory.mockResolvedValue({
    settings: {
      enabled: false,
      shadow_mode: false,
      tool_count_threshold: 20,
      max_initial_tools: 12,
      max_initial_schema_tokens: 4500,
      recommend_timeout_ms: 1200,
      load_all_after_searches: 2,
      embedding_model_profile_id: 'embedding-0001',
      router_model_name: '',
      distiller_model_name: '',
    },
    defaults: {
      enabled: false,
      shadow_mode: false,
      tool_count_threshold: 20,
      max_initial_tools: 12,
      max_initial_schema_tokens: 4500,
      recommend_timeout_ms: 1200,
      load_all_after_searches: 2,
      embedding_model_profile_id: 'embedding-0001',
      router_model_name: '',
      distiller_model_name: '',
    },
    available_embedding_models: [
      {
        id: 'embedding-0001',
        name: 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2',
        display_name: 'MiniLM-L12-v2',
        embedding_dims: 384,
        source: 'local',
        provider: 'local',
        api_key_configured: true,
        description: '',
      },
    ],
    available_chat_models: [],
    embedding_warmup: { profile_id: 'embedding-0001', status: 'ready' },
    updated_by: null,
    updated_name: null,
    updated_at: null,
  });
});

describe('SysConfigTabs', () => {
  it.each(['/system-config', '/system-config?tab=unknown'])(
    'opens the parameters for %s and leaves the formats unread',
    async (path) => {
      renderTabs(path);

      expect(parametersTab()).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByText('com_ui_tars_sys_config_empty')).toBeInTheDocument();
      expect(getFormats).not.toHaveBeenCalled();
    },
  );

  it('opens the file formats from the address, without reading the parameters', async () => {
    renderTabs('/system-config?tab=file-formats');

    expect(formatsTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('.s2p')).toBeInTheDocument();
    expect(getParameters).not.toHaveBeenCalled();
  });

  it('keeps the open tab in the address', async () => {
    renderTabs('/system-config');

    await userEvent.click(formatsTab());
    expect(await screen.findByText('.s2p')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('?tab=file-formats');

    await userEvent.click(parametersTab());
    expect(await screen.findByText('com_ui_tars_sys_config_empty')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();
  });

  it('opens the tool memory settings tab from the address without reading parameters', async () => {
    renderTabs('/system-config?tab=tool-memory');

    expect(toolMemoryTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('com_ui_tars_tool_memory_section_mode')).toBeInTheDocument();
    expect(getParameters).not.toHaveBeenCalled();
  });
});
