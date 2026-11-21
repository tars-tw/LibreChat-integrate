/**
 * @jest-environment jsdom
 */
import React from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { EModelEndpoint } from 'librechat-data-provider';
import { fireEvent, render } from '@testing-library/react';
import type { TStartupConfig } from 'librechat-data-provider';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { WorkspaceContext } from '~/components/Workspace/presentation';
import ModelPanel from './ModelPanel';

const mockWebSearchAllowed = jest.fn(() => true);

const mockEndpoints = jest.fn<TEndpointsConfig, []>(() => ({}));
const mockStartupConfig = jest.fn<Partial<TStartupConfig>, []>(() => ({}));

jest.mock('@librechat/client', () => ({
  Label: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  InfoHoverCard: ({ text, content }: { text?: string; content?: React.ReactNode }) => (
    <div>{content ?? text}</div>
  ),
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

jest.mock('~/components/SidePanel/Parameters/components', () => ({
  componentMapping: {},
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: mockEndpoints() }),
  useGetStartupConfig: () => ({ data: mockStartupConfig() }),
  useReasoningCapabilitiesQuery: () => ({ data: undefined }),
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({ preset: null }),
  useLiveAnnouncer: () => ({ announcePolite: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => mockWebSearchAllowed(),
  useParameterEffects: jest.requireActual('~/hooks/Conversations/useParameterEffects').default,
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
  setActivePanel = jest.fn(),
}: {
  open?: boolean;
  onClose?: () => void;
  defaultModel?: string;
  defaultProvider?: string;
  defaultModelParameters?: Partial<AgentForm['model_parameters']>;
  modelsByProvider: Record<string, string[]>;
  providers?: Array<{ label: string; value: string }>;
  setActivePanel?: jest.Mock;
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
    mockStartupConfig.mockReturnValue({});
    mockWebSearchAllowed.mockReturnValue(true);
  });

  it('updates Responses routing from the native web-search form field without rewriting it', () => {
    const endpoint = EModelEndpoint.openAI;
    const model = 'gpt-6-cyber';
    mockEndpoints.mockReturnValue({
      [endpoint]: {
        order: 0,
        responsesApiRouting: {
          [model]: {
            default: false,
            on: true,
            off: false,
            withWebSearch: { default: true, on: true, off: true },
          },
        },
      },
    });
    const formRef: React.MutableRefObject<UseFormReturn<AgentForm> | null> = { current: null };
    const { getByRole } = render(
      <TestForm
        defaultProvider={endpoint}
        defaultModel={model}
        defaultModelParameters={{ useResponsesApi: false }}
        formRef={formRef}
        models={{ [endpoint]: [model] }}
        modelsReady={true}
      />,
    );
    const responses = getByRole('switch', { name: 'com_endpoint_use_responses_api' });
    const search = getByRole('switch', { name: 'com_ui_web_search' });
    expect(responses).not.toBeChecked();
    expect(responses).toBeEnabled();
    fireEvent.click(search);
    expect(responses).toBeChecked();
    expect(responses).toBeDisabled();
    expect(formRef.current?.getValues('model_parameters')).toEqual({
      web_search: true,
      useResponsesApi: false,
    });
    fireEvent.click(search);
    expect(responses).not.toBeChecked();
    expect(responses).toBeEnabled();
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
    const formRef: React.MutableRefObject<UseFormReturn<AgentForm> | null> = { current: null };
    const { getByRole, queryByRole, rerender } = render(
      <TestForm
        key="azure-on"
        defaultProvider={EModelEndpoint.azureOpenAI}
        defaultModel="gpt-4o"
        defaultModelParameters={{ web_search: false }}
        formRef={formRef}
        models={{ [EModelEndpoint.azureOpenAI]: ['gpt-4o', 'gpt-4o-mini'] }}
        modelsReady={true}
      />,
    );
    expect(getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');
    expect(formRef.current?.getValues('model_parameters')).toEqual({ web_search: false });

    rerender(
      <TestForm
        key="azure-off"
        defaultProvider={EModelEndpoint.azureOpenAI}
        defaultModel="gpt-4o-mini"
        defaultModelParameters={{ web_search: true }}
        models={{ [EModelEndpoint.azureOpenAI]: ['gpt-4o', 'gpt-4o-mini'] }}
        modelsReady={true}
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
        models={{ custom: ['custom-model'] }}
        modelsReady={true}
      />,
    );
    expect(getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');

    rerender(
      <TestForm
        key="explicit-false"
        defaultProvider="custom"
        defaultModel="custom-model"
        defaultModelParameters={{ web_search: false }}
        models={{ custom: ['custom-model'] }}
        modelsReady={true}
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
        models={{ custom: ['custom-model'] }}
        modelsReady={true}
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

  it('renders nothing while closed', () => {
    const { container } = render(
      <TestForm open={false} modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(container.firstChild).toBeNull();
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

  it('labels the provider and model controls', () => {
    const { container } = render(
      <TestForm defaultProvider="custom" modelsByProvider={{ custom: ['custom-model'] }} />,
    );

    expect(container.querySelector('label[for="provider"]')).not.toBeNull();
    expect(container.querySelector('label[for="model"]')).not.toBeNull();
  });

  it('shows the Responses API note when web search switches an OpenAI-compatible custom endpoint', () => {
    mockEndpoints.mockReturnValue({
      OVHcloud: { order: 0, type: EModelEndpoint.custom },
    });

    const { getByRole, queryByRole } = render(
      <TestForm
        defaultProvider="OVHcloud"
        defaultModel="qwen3.5-397b"
        models={{ OVHcloud: ['qwen3.5-397b'] }}
        modelsReady={true}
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
        models={{ OVHcloud: ['qwen3.5-397b'] }}
        modelsReady={true}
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
        models={{ OVHcloud: ['qwen3.5-397b'] }}
        modelsReady={true}
      />,
    );

    expect(denied.getByRole('status')).toHaveTextContent('com_ui_native_web_search_denied');
    expect(denied.queryByText('com_ui_web_search_uses_responses_api')).toBeNull();
  });
});
