import React from 'react';
import userEvent from '@testing-library/user-event';
import { dataService } from 'librechat-data-provider';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TTarsToolMemorySettingsPayload } from 'librechat-data-provider';
import ToolMemorySettings from '../ToolMemory';

const mockShowToast = jest.fn();

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
jest.mock('~/hooks/Tars/useTarsDropdownSearch', () => () => ({}));

jest.mock('@librechat/client', () => {
  const actual = jest.requireActual('@librechat/client');
  return {
    ...actual,
    useToastContext: () => ({ showToast: mockShowToast }),
    Dropdown: ({
      value,
      onChange,
      options,
      renderValue,
      'aria-labelledby': ariaLabelledBy,
    }: {
      value: string;
      onChange: (next: string) => void;
      options: Array<{ value: string; label: string; icon?: React.ReactNode }>;
      renderValue?: (option: { value: string; label: string }) => React.ReactNode;
      'aria-labelledby'?: string;
    }) => {
      const selected = options.find((opt) => opt.value === value);
      return (
        <div>
          {selected != null && renderValue != null && (
            <div data-testid={`${ariaLabelledBy ?? 'dropdown'}-selected`}>
              {renderValue(selected)}
            </div>
          )}
          <select
            aria-labelledby={ariaLabelledBy}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          >
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    },
  };
});

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getTarsToolMemorySettings: jest.fn(),
      updateTarsToolMemorySettings: jest.fn(),
    },
  };
});

const getSettings = jest.mocked(dataService.getTarsToolMemorySettings);
const updateSettings = jest.mocked(dataService.updateTarsToolMemorySettings);

const SAMPLE_PAYLOAD: TTarsToolMemorySettingsPayload = {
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
    {
      id: 'embedding-0002',
      name: 'text-embedding-3-small',
      display_name: 'text-embedding-3-small',
      embedding_dims: 1536,
      source: 'cloud',
      provider: 'openai',
      api_key_configured: false,
      description: '',
    },
  ],
  available_chat_models: [
    { id: 'm1', name: 'gpt-4o-mini', display_name: 'GPT-4o Mini', type: 'CLOUD' },
    { id: 'm2', name: 'gpt-4o-azure', display_name: 'GPT-4o (Azure)', type: 'AZURE_OPENAI' },
    { id: 'm3', name: 'gemini-2.5-flash', display_name: 'Gemini 2.5 Flash', type: 'GOOGLE_VERTEX' },
    { id: 'm4', name: 'gemma-4-31b', display_name: 'Gemma 4 31B', type: 'VLLM-GEMMA' },
    { id: 'm5', name: 'custom-cloud-llm', display_name: 'Custom Cloud', type: 'CLOUD' },
  ],
  embedding_warmup: { profile_id: 'embedding-0001', status: 'ready' },
  updated_by: '1',
  updated_name: 'Admin',
  updated_at: '2026-12-29T06:00:00Z',
};

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToolMemorySettings />
    </QueryClientProvider>,
  );
}

describe('ToolMemorySettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getSettings.mockResolvedValue(SAMPLE_PAYLOAD);
    updateSettings.mockResolvedValue({
      ...SAMPLE_PAYLOAD,
      settings: { ...SAMPLE_PAYLOAD.settings, enabled: true },
    });
  });

  it('renders current settings, blocks invalid threshold combos, and saves valid updates', async () => {
    renderPanel();

    const saveBtn = await screen.findByRole('button', { name: 'com_ui_save' });
    expect(saveBtn).toBeDisabled();

    // Advanced budgets section is collapsed by default; expand it before editing numeric bounds.
    const expandBtn = screen.getByRole('button', {
      name: 'com_ui_tars_tool_memory_advanced_expand',
    });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('com_ui_tars_tool_memory_max_tools')).not.toBeInTheDocument();
    await userEvent.click(expandBtn);
    expect(
      screen.getByRole('button', { name: 'com_ui_tars_tool_memory_advanced_collapse' }),
    ).toHaveAttribute('aria-expanded', 'true');

    // Invalid: max_initial_tools >= tool_count_threshold blocks save and shows alert.
    const maxToolsInput = screen.getByLabelText('com_ui_tars_tool_memory_max_tools');
    await userEvent.clear(maxToolsInput);
    await userEvent.type(maxToolsInput, '20');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'com_ui_tars_tool_memory_err_max_lt_threshold',
    );
    expect(saveBtn).toBeDisabled();

    // Fix value back to 10 and enable toggle -> save succeeds.
    await userEvent.clear(maxToolsInput);
    await userEvent.type(maxToolsInput, '10');
    await userEvent.click(screen.getByLabelText('com_ui_tars_tool_memory_enabled'));
    expect(saveBtn).toBeEnabled();

    await userEvent.click(saveBtn);
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1));
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, max_initial_tools: 10 }),
    );
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_tool_memory_saved',
      status: 'success',
    });
  });

  it('shows notice and blocks saving when selecting a cloud embedding model without API key', async () => {
    renderPanel();

    const embeddingSelect = await screen.findByLabelText('com_ui_tars_tool_memory_embedding_model');
    await userEvent.selectOptions(embeddingSelect, 'embedding-0002');

    expect(screen.getByText('com_ui_tars_tool_memory_embedding_switch_notice')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'com_ui_tars_tool_memory_err_missing_api_key',
    );
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('shows semantic tag badges without middle dots and exposes help tooltips for all sections and fields', async () => {
    renderPanel();

    await screen.findByText('com_ui_tars_tool_memory_section_mode');

    // No middle-dot separators in rendered option labels or status badges.
    expect(document.body.textContent).not.toContain('·');

    // Only high-signal chips: warm-up status, advanced badge, and vector dimensions (no redundant switch/mode text or local/cloud text chips).
    expect(screen.getByText('com_ui_tars_tool_memory_warmup_ready')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_tool_memory_advanced_badge')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_tool_memory_dims_badge')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_tool_memory_source_local')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_tool_memory_source_cloud')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_tool_memory_missing_api_key')).not.toBeInTheDocument();

    // Structured last-updated metadata strip in the footer.
    expect(screen.getByText('com_ui_tars_tool_memory_last_updated_label')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_tool_memory_updated_by_label')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();

    // Local models render Server icon; cloud models render their native provider mark (distinguishing OpenAI vs. Azure).
    const embeddingSelected = screen.getByTestId('tool-memory-embedding-label-selected');
    expect(embeddingSelected.querySelector('[data-source="local"]')).toHaveAttribute(
      'aria-label',
      'com_ui_tars_tool_memory_source_local',
    );
    await userEvent.selectOptions(
      screen.getByLabelText('com_ui_tars_tool_memory_embedding_model'),
      'embedding-0002',
    );
    expect(embeddingSelected.querySelector('[data-provider="openai"]')).toHaveAttribute(
      'title',
      'OpenAI',
    );
    expect(embeddingSelected.querySelector('[role="img"]')).toHaveAttribute('aria-label', 'OpenAI');

    const routerSelect = screen.getByLabelText('com_ui_tars_tool_memory_router_model');
    const routerSelected = screen.getByTestId('tool-memory-router-label-selected');

    await userEvent.selectOptions(routerSelect, 'gpt-4o-mini');
    expect(routerSelected.querySelector('[data-provider="openai"]')).toHaveAttribute(
      'title',
      'OpenAI',
    );
    expect(routerSelected.querySelector('[role="img"]')).toHaveAttribute('aria-label', 'OpenAI');

    // Azure OpenAI keeps the Azure mark even when the deployment name starts with `gpt-`.
    await userEvent.selectOptions(routerSelect, 'gpt-4o-azure');
    expect(routerSelected.querySelector('[data-provider="azure"]')).toHaveAttribute(
      'title',
      'Azure OpenAI',
    );
    expect(routerSelected.querySelector('[role="img"]')).toHaveAttribute(
      'aria-label',
      'Azure OpenAI',
    );

    await userEvent.selectOptions(routerSelect, 'gemini-2.5-flash');
    expect(routerSelected.querySelector('[data-provider="google"]')).toHaveAttribute(
      'title',
      'Gemini',
    );

    // Local vLLM models (including `VLLM-*` prefixes and open-weights Gemma) stay on the local Server icon.
    await userEvent.selectOptions(routerSelect, 'gemma-4-31b');
    expect(routerSelected.querySelector('[data-source="local"]')).toHaveAttribute(
      'aria-label',
      'com_ui_tars_tool_memory_source_local',
    );

    // Unrecognized cloud model names fall back cleanly to the native Cloud icon.
    await userEvent.selectOptions(routerSelect, 'custom-cloud-llm');
    expect(routerSelected.querySelector('[data-source="cloud"]')).toHaveAttribute(
      'aria-label',
      'com_ui_tars_tool_memory_source_cloud',
    );
    expect(screen.queryByText('com_ui_tars_tool_memory_source_cloud')).not.toBeInTheDocument();

    // Architecture flow panel reflects live enabled / observation mode state and toggles cleanly on narrow screens.
    const flowToggle = screen.getByRole('button', { name: 'com_ui_tars_tool_memory_flow_expand' });
    expect(flowToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('com_ui_tars_tool_memory_flow_disabled_note')).toBeInTheDocument();
    await userEvent.click(flowToggle);
    expect(
      screen.getByRole('button', { name: 'com_ui_tars_tool_memory_flow_collapse' }),
    ).toHaveAttribute('aria-expanded', 'true');

    // Shadow mode switch is disabled while master toggle is off, and unlocks once turned on.
    const shadowSwitch = screen.getByLabelText('com_ui_tars_tool_memory_shadow_mode');
    expect(shadowSwitch).toBeDisabled();
    await userEvent.click(screen.getByLabelText('com_ui_tars_tool_memory_enabled'));
    expect(shadowSwitch).toBeEnabled();
    expect(
      screen.queryByText('com_ui_tars_tool_memory_flow_disabled_note'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_tool_memory_flow_shadow_note')).not.toBeInTheDocument();
    await userEvent.click(shadowSwitch);
    expect(screen.getByText('com_ui_tars_tool_memory_flow_shadow_note')).toBeInTheDocument();

    // Expand advanced budgets section to verify all 12+ help tooltips are accessible.
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_tars_tool_memory_advanced_expand' }),
    );
    const helpButtons = screen.getAllByRole('button', { name: 'com_ui_tars_field_help' });
    expect(helpButtons.length).toBeGreaterThanOrEqual(12);
  });

  it('renders error fallback with retry button when loading fails', async () => {
    getSettings.mockRejectedValueOnce(new Error('network error'));
    renderPanel();

    expect(await screen.findByText('com_ui_tars_tool_memory_load_error')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(await screen.findByText('com_ui_tars_tool_memory_section_mode')).toBeInTheDocument();
  });

  it('handles save errors, model dropdown selection, and reset to defaults', async () => {
    updateSettings.mockRejectedValueOnce(new Error('save failed'));
    renderPanel();

    const routerSelect = await screen.findByLabelText('com_ui_tars_tool_memory_router_model');
    await userEvent.selectOptions(routerSelect, 'gpt-4o-mini');
    const saveBtn = screen.getByRole('button', { name: 'com_ui_save' });
    expect(saveBtn).toBeEnabled();

    await userEvent.click(saveBtn);
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_tool_memory_save_error',
        status: 'error',
      }),
    );

    // Reset to defaults restores router_model_name back to system default sentinel.
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_tars_tool_memory_reset_defaults' }),
    );
    expect(routerSelect).toHaveValue('__system_default__');
    expect(saveBtn).toBeDisabled();
  });

  it('preserves unsaved dirty form edits when the settings query refetches in the background', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ToolMemorySettings />
      </QueryClientProvider>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'com_ui_tars_tool_memory_advanced_expand' }),
    );
    const thresholdInput = screen.getByLabelText('com_ui_tars_tool_memory_threshold');
    await userEvent.clear(thresholdInput);
    await userEvent.type(thresholdInput, '35');
    expect(thresholdInput).toHaveValue(35);

    // Background refetch returns a fresh payload object; dirty form value must stay 35.
    getSettings.mockResolvedValueOnce({
      ...SAMPLE_PAYLOAD,
      settings: { ...SAMPLE_PAYLOAD.settings, tool_count_threshold: 20 },
      embedding_warmup: { profile_id: 'embedding-0001', status: 'ready' },
    });
    await queryClient.refetchQueries();

    expect(thresholdInput).toHaveValue(35);
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeEnabled();
  });

  it('applies remote settings updates on a clean form under React.StrictMode', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <React.StrictMode>
        <QueryClientProvider client={queryClient}>
          <ToolMemorySettings />
        </QueryClientProvider>
      </React.StrictMode>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'com_ui_tars_tool_memory_advanced_expand' }),
    );
    const thresholdInput = screen.getByLabelText('com_ui_tars_tool_memory_threshold');
    expect(thresholdInput).toHaveValue(20);

    getSettings.mockResolvedValueOnce({
      ...SAMPLE_PAYLOAD,
      settings: { ...SAMPLE_PAYLOAD.settings, tool_count_threshold: 40 },
    });
    await queryClient.refetchQueries();

    await waitFor(() => expect(thresholdInput).toHaveValue(40));
  });

  it('falls back to model name when display_name is empty and guards missing settings in save reply', async () => {
    getSettings.mockResolvedValueOnce({
      ...SAMPLE_PAYLOAD,
      updated_by: null,
      updated_name: null,
      updated_at: null,
      available_chat_models: [
        { id: 'm1', name: 'gpt-4o-mini', display_name: 'GPT-4o Mini', type: 'CLOUD' },
        { id: 'm2', name: 'raw-model-id', display_name: '', type: 'LOCAL' },
      ],
    });
    updateSettings.mockResolvedValueOnce({} as TTarsToolMemorySettingsPayload);

    renderPanel();

    const routerSelect = await screen.findByLabelText('com_ui_tars_tool_memory_router_model');
    expect(screen.getByText('com_ui_tars_tool_memory_never_updated')).toBeInTheDocument();
    const optionTexts = Array.from(routerSelect.querySelectorAll('option')).map(
      (opt) => opt.textContent,
    );
    expect(optionTexts).toContain('GPT-4o Mini (gpt-4o-mini)');
    expect(optionTexts).toContain('raw-model-id');
    expect(optionTexts).not.toContain(' (raw-model-id)');

    await userEvent.click(screen.getByLabelText('com_ui_tars_tool_memory_enabled'));
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_tool_memory_saved',
        status: 'success',
      }),
    );
  });

  it('allows disabling Tool Memory when the unchanged cloud embedding model has no API key', async () => {
    const keylessEnabledPayload: TTarsToolMemorySettingsPayload = {
      ...SAMPLE_PAYLOAD,
      settings: {
        ...SAMPLE_PAYLOAD.settings,
        enabled: true,
        embedding_model_profile_id: 'embedding-0002',
      },
    };
    getSettings.mockResolvedValueOnce(keylessEnabledPayload);
    updateSettings.mockResolvedValueOnce({
      ...keylessEnabledPayload,
      settings: { ...keylessEnabledPayload.settings, enabled: false },
    });

    renderPanel();

    const saveBtn = await screen.findByRole('button', { name: 'com_ui_save' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'com_ui_tars_tool_memory_err_missing_api_key',
    );
    expect(saveBtn).toBeDisabled();

    // Toggling Tool Memory off without changing the embedding profile clears the blocker and saves.
    await userEvent.click(screen.getByLabelText('com_ui_tars_tool_memory_enabled'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();

    await userEvent.click(saveBtn);
    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: false,
          embedding_model_profile_id: 'embedding-0002',
        }),
      ),
    );
  });

  it('shows error fallback instead of spinning forever when settings payload is missing', async () => {
    getSettings.mockResolvedValueOnce({} as TTarsToolMemorySettingsPayload);
    renderPanel();
    expect(await screen.findByText('com_ui_tars_tool_memory_load_error')).toBeInTheDocument();
  });
});
