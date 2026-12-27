/**
 * @jest-environment jsdom
 */
import React from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { EModelEndpoint } from 'librechat-data-provider';
import { fireEvent, render } from '@testing-library/react';
import type {
  TStartupConfig,
  TEndpointsConfig,
  DynamicSettingProps,
} from 'librechat-data-provider';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import ModelPanel from './ModelPanel';

const mockWebSearchAllowed = jest.fn(() => true);

const mockEndpoints = jest.fn<Partial<TEndpointsConfig>, []>(() => ({}));

const mockStartupConfig = jest.fn<Partial<TStartupConfig>, []>(() => ({}));

let mockDefaultModel: string | undefined;

jest.mock('@librechat/client', () => ({
  DialogLayer: ({ children }: { children: React.ReactNode }) => children,
  Alert: ({ children, role = 'alert' }: React.HTMLAttributes<HTMLDivElement>) => (
    <div role={role}>{children}</div>
  ),
  Button: ({
    children,
    onClick,
    type,
    disabled,
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type={type} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  ControlCombobox: ({
    ariaLabel,
    disabled,
    items,
    selectedValue,
    selectPlaceholder,
    setValue,
  }: {
    ariaLabel: string;
    disabled?: boolean;
    items: Array<{ label: string; value: string }>;
    selectedValue: string;
    selectPlaceholder?: string;
    setValue: (value: string) => void;
  }) => (
    <div>
      <button type="button" disabled={disabled} aria-label={ariaLabel}>
        {selectedValue || selectPlaceholder}
      </button>
      <span data-testid={`${ariaLabel}-selected`}>{selectedValue}</span>
      <span data-testid={`${ariaLabel}-placeholder`}>{selectPlaceholder}</span>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          disabled={disabled}
          data-testid={`${ariaLabel}-${item.value}`}
          onClick={() => setValue(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  ),
}));

jest.mock('./Advanced/ui', () => ({
  ToggleSetting: ({
    id,
    label,
    checked,
    onCheckedChange,
    info,
  }: {
    id: string;
    label: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    info?: React.ReactNode;
  }) => (
    <div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onCheckedChange(!checked)}
      />
      {info}
    </div>
  ),
}));

jest.mock('~/components/SidePanel/Parameters/components', () => ({
  componentMapping: {
    switch: ({ settingKey, label, conversation, setOption }: DynamicSettingProps) => {
      const checked = conversation?.[settingKey] === true;
      return (
        <button
          type="button"
          role="switch"
          aria-label={label}
          aria-checked={checked}
          onClick={() => setOption(settingKey)(!checked)}
        />
      );
    },
  },
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: mockEndpoints() }),
  useGetStartupConfig: () => ({ data: mockStartupConfig() }),
  useReasoningCapabilitiesQuery: () => ({ data: undefined }),
  useTarsModelsQuery: () => ({ data: { models: null, defaultModel: mockDefaultModel } }),
  useTokenConfigQuery: () => ({ data: undefined }),
}));

jest.mock('~/Providers', () => ({
  useLiveAnnouncer: () => ({ announcePolite: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => mockWebSearchAllowed(),
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' '),
  getModelLabel: jest.requireActual('~/utils/endpoints').getModelLabel,
}));

let capturedFormMethods: UseFormReturn<AgentForm> | null = null;

const openAIProviders = [{ label: 'OpenAI', value: EModelEndpoint.openAI }];

function TestForm({
  open = true,
  onClose = jest.fn(),
  defaultModel = '',
  defaultProvider = '',
  defaultModelParameters = {},
  modelsByProvider,
  providers = [{ label: 'Custom', value: 'custom' }],
}: {
  open?: boolean;
  onClose?: () => void;
  defaultModel?: string;
  defaultProvider?: string;
  defaultModelParameters?: Partial<AgentForm['model_parameters']>;
  modelsByProvider: Record<string, string[]>;
  providers?: Array<{ label: string; value: string }>;
}) {
  const methods = useForm<AgentForm>({
    defaultValues: {
      provider: defaultProvider,
      model: defaultModel,
      model_parameters: defaultModelParameters,
    },
  });

  capturedFormMethods = methods;

  return (
    <FormProvider {...methods}>
      <ModelPanel
        open={open}
        onClose={onClose}
        providers={providers}
        modelsByProvider={modelsByProvider}
      />
    </FormProvider>
  );
}

describe('ModelPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    capturedFormMethods = null;
    mockDefaultModel = undefined;
    mockEndpoints.mockReturnValue({});
    mockStartupConfig.mockReturnValue({});
    mockWebSearchAllowed.mockReturnValue(true);
  });

  it('explains a denied native search control without changing saved model parameters', () => {
    mockWebSearchAllowed.mockReturnValue(false);
    const parameters = { web_search: true, useResponsesApi: true };
    const props = {
      defaultProvider: EModelEndpoint.openAI,
      defaultModel: 'gpt-4o',
      defaultModelParameters: parameters,
      modelsByProvider: { [EModelEndpoint.openAI]: ['gpt-4o'] },
      providers: openAIProviders,
    };
    const { getByRole, queryByRole, rerender } = render(<TestForm {...props} />);

    expect(getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');
    expect(capturedFormMethods?.getValues('model_parameters')).toEqual(parameters);

    mockWebSearchAllowed.mockReturnValue(true);
    rerender(<TestForm {...props} />);
    expect(queryByRole('status')).toBeNull();
    expect(capturedFormMethods?.getValues('model_parameters')).toEqual(parameters);
  });

  it.each([
    ['unset', {}],
    ['explicitly false', { web_search: false }],
  ])('does not show a search warning when web search is %s on the agent', (_label, params) => {
    mockWebSearchAllowed.mockReturnValue(false);
    const { queryByRole } = render(
      <TestForm
        defaultProvider={EModelEndpoint.openAI}
        defaultModel="gpt-4o"
        defaultModelParameters={params}
        modelsByProvider={{ [EModelEndpoint.openAI]: ['gpt-4o'] }}
        providers={openAIProviders}
      />,
    );
    expect(queryByRole('status')).toBeNull();
  });

  it('explains a denied search when endpoint addParams enable native search despite saved false', () => {
    mockWebSearchAllowed.mockReturnValue(false);
    mockEndpoints.mockReturnValue({
      [EModelEndpoint.azureOpenAI]: {
        order: 0,
        nativeWebSearch: { 'gpt-4o': true, 'gpt-4o-mini': false },
      },
    });
    const { getByRole, queryByRole, rerender } = render(
      <TestForm
        key="azure-on"
        defaultProvider={EModelEndpoint.azureOpenAI}
        defaultModel="gpt-4o"
        defaultModelParameters={{ web_search: false }}
        modelsByProvider={{ [EModelEndpoint.azureOpenAI]: ['gpt-4o', 'gpt-4o-mini'] }}
        providers={[{ label: 'Azure OpenAI', value: EModelEndpoint.azureOpenAI }]}
      />,
    );
    expect(getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');
    expect(capturedFormMethods?.getValues('model_parameters')).toEqual({ web_search: false });

    rerender(
      <TestForm
        key="azure-off"
        defaultProvider={EModelEndpoint.azureOpenAI}
        defaultModel="gpt-4o-mini"
        defaultModelParameters={{ web_search: true }}
        modelsByProvider={{ [EModelEndpoint.azureOpenAI]: ['gpt-4o', 'gpt-4o-mini'] }}
        providers={[{ label: 'Azure OpenAI', value: EModelEndpoint.azureOpenAI }]}
      />,
    );
    expect(queryByRole('status')).toBeNull();
  });

  it('explains a denied search when customParams default enables web_search unless explicitly false or dropped', () => {
    mockWebSearchAllowed.mockReturnValue(false);
    mockEndpoints.mockReturnValue({
      custom: {
        order: 0,
        type: EModelEndpoint.custom,
        customParams: {
          defaultParamsEndpoint: EModelEndpoint.openAI,
          paramDefinitions: [{ key: 'web_search', default: true }],
        },
      },
    });

    const { getByRole, queryByRole, rerender } = render(
      <TestForm
        key="default-on"
        defaultProvider="custom"
        defaultModel="custom-model"
        modelsByProvider={{ custom: ['custom-model'] }}
        providers={[{ label: 'custom', value: 'custom' }]}
      />,
    );
    expect(getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');

    rerender(
      <TestForm
        key="explicit-false"
        defaultProvider="custom"
        defaultModel="custom-model"
        defaultModelParameters={{ web_search: false }}
        modelsByProvider={{ custom: ['custom-model'] }}
        providers={[{ label: 'custom', value: 'custom' }]}
      />,
    );
    expect(queryByRole('status')).toBeNull();

    mockStartupConfig.mockReturnValue({
      endpointsDropParamsMap: { custom: ['web_search'] },
    });
    rerender(
      <TestForm
        key="dropped"
        defaultProvider="custom"
        defaultModel="custom-model"
        modelsByProvider={{ custom: ['custom-model'] }}
        providers={[{ label: 'custom', value: 'custom' }]}
      />,
    );
    expect(queryByRole('status')).toBeNull();
  });

  it('does not show a search warning for a provider without native search', () => {
    mockWebSearchAllowed.mockReturnValue(false);
    const { queryByRole } = render(
      <TestForm defaultProvider="removed-provider" modelsByProvider={{}} />,
    );
    expect(queryByRole('status')).toBeNull();
  });

  it('lists a configured model label while keeping the model id', () => {
    mockEndpoints.mockReturnValue({
      custom: { order: 0, modelLabels: { 'custom-model': ' Custom Model ' } },
    });
    const { getByTestId, getByText } = render(
      <TestForm
        defaultProvider="custom"
        defaultModel="custom-model"
        modelsByProvider={{ custom: ['custom-model'] }}
      />,
    );

    expect(getByTestId('com_ui_model-custom-model')).toHaveTextContent('Custom Model');
    fireEvent.click(getByText('com_ui_confirm'));
    expect(capturedFormMethods?.getValues('model')).toBe('custom-model');
  });

  it('renders nothing while closed', () => {
    const { queryByRole } = render(
      <TestForm open={false} modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens outside the sidebar, which clips whatever is drawn inside it', () => {
    const { container, getByRole } = render(
      <TestForm defaultProvider="custom" modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(container).not.toContainElement(getByRole('dialog'));
  });

  it('initializes the dialog from the current form selection', () => {
    const { getByTestId } = render(
      <TestForm
        defaultProvider="custom"
        defaultModel="second-model"
        modelsByProvider={{ custom: ['first-model', 'second-model'] }}
      />,
    );

    expect(getByTestId('com_ui_provider-selected')).toHaveTextContent('custom');
    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('second-model');
  });

  it('selects the first model of a newly chosen provider without touching the form', () => {
    const providers = [
      { label: 'Original', value: 'original' },
      { label: 'Alternate', value: 'alternate' },
    ];
    const { getByTestId } = render(
      <TestForm
        defaultProvider="original"
        defaultModel="original-model"
        modelsByProvider={{ original: ['original-model'], alternate: ['alternate-model'] }}
        providers={providers}
      />,
    );

    fireEvent.click(getByTestId('com_ui_provider-alternate'));

    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('alternate-model');
    expect(capturedFormMethods?.getValues('provider')).toBe('original');
    expect(capturedFormMethods?.getValues('model')).toBe('original-model');
    expect(localStorage.getItem('lastAgentProvider')).toBeNull();
    expect(localStorage.getItem('lastAgentModel')).toBeNull();
  });

  it('selects the default model of a newly chosen provider that serves it', () => {
    mockDefaultModel = 'House-Model';
    const { getByTestId } = render(
      <TestForm
        defaultProvider="original"
        defaultModel="original-model"
        modelsByProvider={{
          original: ['original-model'],
          alternate: ['first-model', 'house-model'],
          other: ['other-model'],
        }}
        providers={['original', 'alternate', 'other'].map((value) => ({ label: value, value }))}
      />,
    );

    fireEvent.click(getByTestId('com_ui_provider-alternate'));
    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('house-model');

    fireEvent.click(getByTestId('com_ui_provider-other'));
    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('other-model');
  });

  it('replaces a retired model with the first one, not with the default', () => {
    mockDefaultModel = 'house-model';
    const { getByTestId } = render(
      <TestForm
        defaultProvider="custom"
        defaultModel="retired-model"
        modelsByProvider={{ custom: ['first-model', 'house-model'] }}
      />,
    );
    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('first-model');
  });

  it('commits the selection to the form and storage on confirm', () => {
    const onClose = jest.fn();
    const { getByTestId, getByText } = render(
      <TestForm
        onClose={onClose}
        defaultProvider="custom"
        defaultModel="first-model"
        modelsByProvider={{ custom: ['first-model', 'second-model'] }}
      />,
    );

    fireEvent.click(getByTestId('com_ui_model-second-model'));
    fireEvent.click(getByText('com_ui_confirm'));

    expect(capturedFormMethods?.getValues('provider')).toBe('custom');
    expect(capturedFormMethods?.getValues('model')).toBe('second-model');
    expect(localStorage.getItem('lastAgentProvider')).toBe('custom');
    expect(localStorage.getItem('lastAgentModel')).toBe('second-model');
    expect(onClose).toHaveBeenCalled();
  });

  it('discards the pending selection on cancel', () => {
    const onClose = jest.fn();
    const { getByTestId, getByText } = render(
      <TestForm
        onClose={onClose}
        defaultProvider="custom"
        defaultModel="first-model"
        modelsByProvider={{ custom: ['first-model', 'second-model'] }}
      />,
    );

    fireEvent.click(getByTestId('com_ui_model-second-model'));
    fireEvent.click(getByText('com_ui_close'));

    expect(capturedFormMethods?.getValues('model')).toBe('first-model');
    expect(localStorage.getItem('lastAgentModel')).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  it('shows only the provider and model for the vLLM provider', () => {
    mockWebSearchAllowed.mockReturnValue(false);
    const parameters = { temperature: 0.3, web_search: true };
    const vllmProps = {
      defaultProvider: 'vLLM',
      defaultModel: 'local-model',
      defaultModelParameters: parameters,
      modelsByProvider: { vLLM: ['local-model'] },
      providers: [{ label: 'vLLM', value: 'vLLM' }],
    };
    const { getByTestId, getByText, queryByRole, queryByText } = render(
      <TestForm {...vllmProps} />,
    );

    expect(getByTestId('com_ui_provider-selected')).toHaveTextContent('vLLM');
    expect(getByTestId('com_ui_model-selected')).toHaveTextContent('local-model');
    expect(queryByText('com_ui_reset_var')).toBeNull();
    expect(queryByRole('status')).toBeNull();

    fireEvent.click(getByText('com_ui_confirm'));

    expect(capturedFormMethods?.getValues('model_parameters')).toEqual(parameters);
  });

  it('keeps the parameter fields for other providers', () => {
    const { getByText } = render(
      <TestForm defaultProvider="custom" modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(getByText('com_ui_reset_var')).toBeInTheDocument();
  });

  it('declares the agent text-only from the switch, applied on confirm', () => {
    const { getByRole, getByText } = render(
      <TestForm
        defaultProvider="custom"
        defaultModel="custom-model"
        modelsByProvider={{ custom: ['custom-model'] }}
      />,
    );

    const toggle = getByRole('switch', { name: 'com_ui_agent_text_only' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(getByText('com_ui_agent_text_only_info')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(capturedFormMethods?.getValues('text_only')).toBeUndefined();

    fireEvent.click(getByText('com_ui_confirm'));
    expect(capturedFormMethods?.getValues('text_only')).toBe(true);
  });

  it('labels the provider and model controls', () => {
    const { getByRole } = render(
      <TestForm defaultProvider="custom" modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(getByRole('dialog').querySelector('label[for="provider"]')).not.toBeNull();
    expect(getByRole('dialog').querySelector('label[for="model"]')).not.toBeNull();
  });

  it('shows the Responses API note when web search switches an OpenAI-compatible custom endpoint', () => {
    mockEndpoints.mockReturnValue({
      OVHcloud: { order: 0, type: EModelEndpoint.custom },
    });

    const { getByRole, queryByRole } = render(
      <TestForm
        defaultProvider="OVHcloud"
        defaultModel="qwen3.5-397b"
        modelsByProvider={{ OVHcloud: ['qwen3.5-397b'] }}
        providers={[{ label: 'OVHcloud', value: 'OVHcloud' }]}
      />,
    );

    expect(queryByRole('status')).toBeNull();
    fireEvent.click(getByRole('switch', { name: 'com_ui_web_search' }));
    expect(getByRole('status')).toHaveTextContent('com_ui_web_search_uses_responses_api');

    fireEvent.click(getByRole('switch', { name: 'com_endpoint_use_responses_api' }));
    expect(queryByRole('status')).toBeNull();
  });

  it('hides the custom Responses API note when useResponsesApi is dropped or web search is role-denied', () => {
    mockEndpoints.mockReturnValue({
      OVHcloud: { order: 0, type: EModelEndpoint.custom },
    });
    mockStartupConfig.mockReturnValue({
      endpointsDropParamsMap: { OVHcloud: ['useResponsesApi'] },
    });

    const { queryByRole, unmount } = render(
      <TestForm
        defaultProvider="OVHcloud"
        defaultModel="qwen3.5-397b"
        defaultModelParameters={{ web_search: true }}
        modelsByProvider={{ OVHcloud: ['qwen3.5-397b'] }}
        providers={[{ label: 'OVHcloud', value: 'OVHcloud' }]}
      />,
    );

    expect(queryByRole('status')).toBeNull();
    unmount();

    mockStartupConfig.mockReturnValue({});
    mockWebSearchAllowed.mockReturnValue(false);
    const denied = render(
      <TestForm
        defaultProvider="OVHcloud"
        defaultModel="qwen3.5-397b"
        defaultModelParameters={{ web_search: true }}
        modelsByProvider={{ OVHcloud: ['qwen3.5-397b'] }}
        providers={[{ label: 'OVHcloud', value: 'OVHcloud' }]}
      />,
    );

    expect(denied.getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');
    expect(denied.queryByText('com_ui_web_search_uses_responses_api')).toBeNull();
  });
});
