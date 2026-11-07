import '@testing-library/jest-dom/extend-expect';
import userEvent from '@testing-library/user-event';
import { useForm, FormProvider, useWatch } from 'react-hook-form';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryScope, ArtifactModes } from 'librechat-data-provider';
import type { TTarsDomain } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { AgentForm } from '~/common';
import { AgentPickerPortalContext } from '../../../Advanced/AgentList';
import BuiltinSection from '../sections/BuiltinSection';

let mockTarsDomains: Array<Pick<TTarsDomain, 'id' | 'name' | 'status'>> = [];

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, vars?: Record<string, string>) =>
    vars ? `${key}:${vars[0]}` : key,
  useAuthContext: () => ({ user: {} }),
  useGetAgentsConfig: () => ({
    agentsConfig: {
      capabilities: ['stateful_code_sessions', 'schedule', 'subscribe'],
      subscribe: { maxPerChat: 5, maxDays: 14, maxPerHour: 20 },
      schedule: { maxPerChat: 3, minIntervalMinutes: 60 },
      statefulCodeSessions: {
        environments: [{ id: 'byom', name: 'My machine', type: 'attached', default: true }],
      },
    },
  }),
  useAgentCapabilities: () => ({ backgroundToolsEnabled: false }),
}));
let mockWebSearchAuth: { authenticated: boolean; missingKeyProvider?: string } | undefined;

jest.mock('~/data-provider', () => ({
  useVerifyAgentToolAuth: () => ({ data: mockWebSearchAuth }),
  useCodeEnvironmentStatusQueries: () => [],
  useTarsDomainsQuery: () => ({ data: mockTarsDomains }),
}));
jest.mock('~/components/Secrets/Coding', () => ({
  __esModule: true,
  default: () => <div data-testid="coding-secrets" />,
}));
jest.mock('../../../Search/Action', () => ({ __esModule: true, default: () => <div /> }));
jest.mock('../../../FileContext', () => ({ __esModule: true, default: () => <div /> }));
jest.mock('../../../FileSearch', () => ({ __esModule: true, default: () => <div /> }));
jest.mock('../../../Code/Files', () => ({ __esModule: true, default: () => <div /> }));

function ScopeProbe() {
  const value = useWatch<AgentForm>({ name: 'memory_scope' });
  const access = useWatch<AgentForm>({ name: 'memory_access' });
  const tool = useWatch<AgentForm>({ name: 'memory' as never });
  const options = useWatch<AgentForm>({ name: 'tool_options' });
  return (
    <>
      <span data-testid="tool-options">{JSON.stringify(options)}</span>
      <span data-testid="scope">{String(value)}</span>
      <span data-testid="access">{`${String(tool)} ${String(access)}`}</span>
    </>
  );
}

function renderSection(
  builtinId: string,
  defaultValues: Partial<AgentForm> = {},
  portalElement: HTMLElement | null = null,
) {
  function Wrapper({ children }: { children: ReactNode }) {
    const methods = useForm<AgentForm>({ defaultValues: defaultValues as AgentForm });
    return (
      <AgentPickerPortalContext.Provider value={portalElement}>
        <FormProvider {...methods}>
          {children}
          <ScopeProbe />
        </FormProvider>
      </AgentPickerPortalContext.Provider>
    );
  }

  return render(
    <BuiltinSection
      builtinId={builtinId as never}
      agentId="a1"
      contextFiles={[]}
      knowledgeFiles={[]}
      codeFiles={[]}
      description="com_agents_memory_info"
    />,
    { wrapper: Wrapper },
  );
}

const sharedCard = () => screen.getByRole('radio', { name: 'com_agents_memory_scope_shared' });
const agentCard = () => screen.getByRole('radio', { name: 'com_agents_memory_scope_agent' });

describe('BuiltinSection memory scope', () => {
  test.each([
    ['update', { memory: true }],
    ['read', { memory_access: MemoryAccess.read }],
    ['never', { memory_access: MemoryAccess.none }],
    ['nothing', {}],
  ])('explains memories without a promise the choice may break (%s)', (_choice, fields) => {
    renderSection('memory', fields);
    expect(screen.getByText('com_agents_memory_access_info')).toBeInTheDocument();
    expect(screen.queryByText('com_agents_memory_info')).not.toBeInTheDocument();
  });

  test('offers shared and this-agent-only memory as two described choices', () => {
    renderSection('memory', { memory: true, memory_scope: MemoryScope.user });
    expect(
      screen.getByRole('radiogroup', { name: 'com_agents_memory_scope_title' }),
    ).toBeInTheDocument();
    expect(sharedCard()).toBeChecked();
    expect(agentCard()).not.toBeChecked();
    expect(agentCard()).toHaveAccessibleDescription('com_agents_memory_scope_info');
    expect(sharedCard()).toHaveAccessibleDescription('com_agents_memory_scope_shared_info');
  });

  test('defaults to shared memory when the agent has no saved scope', () => {
    renderSection('memory', { memory: true });
    expect(sharedCard()).toBeChecked();
  });

  test('shows this-agent-only for an agent already partitioned to its own memories', () => {
    renderSection('memory', { memory: true, memory_scope: MemoryScope.agent });
    expect(agentCard()).toBeChecked();
    expect(sharedCard()).not.toBeChecked();
  });

  test('choosing a card writes the scope back to the form in both directions', () => {
    renderSection('memory', { memory: true, memory_scope: MemoryScope.user });

    fireEvent.click(agentCard());
    expect(screen.getByTestId('scope')).toHaveTextContent(MemoryScope.agent);
    expect(agentCard()).toBeChecked();

    fireEvent.click(sharedCard());
    expect(screen.getByTestId('scope')).toHaveTextContent(MemoryScope.user);
    expect(sharedCard()).toBeChecked();
  });

  test('other builtins do not render the scope control', () => {
    renderSection('execute_code', { memory: true, memory_scope: MemoryScope.agent });
    expect(screen.queryByRole('radiogroup', { name: 'com_agents_memory_scope_title' })).toBeNull();
  });
});

describe('BuiltinSection memory use', () => {
  const card = (choice: string) =>
    screen.getByRole('radio', { name: `com_agents_memory_access_${choice}` });
  const place = () => screen.queryByRole('radiogroup', { name: 'com_agents_memory_scope_title' });

  test('says what holds until the owner chooses, and writes nothing by itself', () => {
    renderSection('memory', { memory: false });

    expect(screen.getByText('com_agents_memory_access_unset_info')).toBeInTheDocument();
    for (const choice of ['update', 'read', 'none']) {
      expect(card(choice)).not.toBeChecked();
    }
    expect(place()).toBeInTheDocument();
    expect(screen.getByTestId('access')).toHaveTextContent('false undefined');
  });

  test('writes the tool and the field for each choice', () => {
    renderSection('memory', { memory: false });

    fireEvent.click(card('update'));
    expect(card('update')).toBeChecked();
    expect(screen.queryByText('com_agents_memory_access_unset_info')).toBeNull();
    expect(screen.getByTestId('access')).toHaveTextContent('true read');

    fireEvent.click(card('read'));
    expect(card('read')).toBeChecked();
    expect(screen.getByTestId('access')).toHaveTextContent('false read');

    fireEvent.click(card('none'));
    expect(card('none')).toBeChecked();
    expect(screen.getByTestId('access')).toHaveTextContent('false none');
  });

  test('asks where memories are kept only while the agent uses them', () => {
    renderSection('memory', { memory: true, memory_access: MemoryAccess.none });
    expect(card('none')).toBeChecked();
    expect(place()).toBeNull();

    fireEvent.click(card('read'));
    expect(place()).toBeInTheDocument();
  });
});

describe('BuiltinSection Run Code settings', () => {
  test('exposes stateful code configuration with the Run Code tool', () => {
    renderSection('execute_code', {
      execute_code: true,
      stateful_code_sessions: true,
      stateful_code_environment: 'user',
    });

    expect(screen.getByRole('switch', { name: 'com_ui_stateful_sessions' })).toBeChecked();
    expect(screen.getByTestId('code-environment-id')).toBeInTheDocument();
    expect(screen.getByTestId('stateful-code-environment')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_agent_git_name')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_agent_git_email')).toBeInTheDocument();
  });
});

describe('BuiltinSection artifacts mode docs link', () => {
  const docsLink = () => screen.queryByRole('link', { name: 'com_ui_artifacts_mode_custom_docs' });

  test('links Custom mode to the custom instructions docs in a new tab', () => {
    renderSection('artifacts', { artifacts: ArtifactModes.CUSTOM });

    const link = docsLink();
    expect(link).toHaveAttribute(
      'href',
      'https://www.librechat.ai/docs/features/artifacts#custom-instructions',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('com_ui_learn_more');
    expect(screen.getByText(/com_ui_artifacts_mode_custom_info/)).toContainElement(link);
  });

  test.each([ArtifactModes.DEFAULT, ArtifactModes.SHADCNUI])(
    'shows no docs link for the %s mode',
    (mode) => {
      renderSection('artifacts', { artifacts: mode });
      expect(docsLink()).toBeNull();
    },
  );

  test('shows the link after switching to Custom', () => {
    renderSection('artifacts', { artifacts: ArtifactModes.DEFAULT });
    expect(docsLink()).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'com_ui_artifacts_mode_custom' }));
    expect(docsLink()).toBeInTheDocument();
  });
});

describe('BuiltinSection TARS brain binding', () => {
  const brainTrigger = () => screen.getByRole('combobox', { name: /com_agents_tars_domain/ });

  beforeEach(() => {
    mockTarsDomains = [
      { id: 100, name: '通用腦', status: true },
      { id: 154, name: '154文件檢索', status: false },
      { id: 200, name: '法規比對', status: true },
      { id: 201, name: '製程助手', status: true },
    ];
  });

  test('offers only enabled brains, without the general brain', async () => {
    const user = userEvent.setup();
    renderSection('rag_agent');

    await user.click(brainTrigger());

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'com_agents_tars_domain_follow_chat',
      '法規比對',
      '製程助手',
    ]);
  });

  test('keeps an agent already bound to the general brain, listed by name', async () => {
    const user = userEvent.setup();
    renderSection('rag_agent', { tars_domain_id: '100' });

    expect(brainTrigger()).toHaveTextContent('通用腦');
    await user.click(brainTrigger());
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  test('keeps a bound brain that was since disabled, marked as disabled', async () => {
    const user = userEvent.setup();
    renderSection('sql_agent', { tars_domain_id: '154' });

    expect(brainTrigger()).toHaveTextContent('com_agents_tars_domain_disabled:154文件檢索');
    await user.click(brainTrigger());
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  test('keeps a bound brain the editor cannot see, listed by id', () => {
    renderSection('rag_agent', { tars_domain_id: '999' });
    expect(brainTrigger()).toHaveTextContent('999');
  });

  test('opens the brain list inside the dialog so the modal scroll lock lets it scroll', async () => {
    const user = userEvent.setup();
    const dialog = document.createElement('div');
    document.body.appendChild(dialog);
    renderSection('rag_agent', {}, dialog);

    await user.click(brainTrigger());

    expect(dialog).toContainElement(screen.getByRole('option', { name: '法規比對' }));
    dialog.remove();
  });
});

describe('BuiltinSection web search', () => {
  afterEach(() => {
    mockWebSearchAuth = undefined;
  });

  test('names the missing admin-managed key instead of offering a key form', () => {
    mockWebSearchAuth = { authenticated: false, missingKeyProvider: 'Tavily' };
    renderSection('web_search');
    expect(screen.getByText(/com_ui_tools_missing_api_key/)).toHaveClass('text-status-error');
  });

  test('shows no notice once the key is set', () => {
    mockWebSearchAuth = { authenticated: true };
    renderSection('web_search');
    expect(screen.queryByText(/com_ui_tools_missing_api_key/)).not.toBeInTheDocument();
  });
});
