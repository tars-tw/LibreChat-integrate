import React from 'react';
import { useForm, FormProvider } from 'react-hook-form';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { UseMutationResult, QueryObserverResult } from '@tanstack/react-query';
import type { Agent, AgentCreateParams } from 'librechat-data-provider';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import AgentSelect from '../AgentSelect';

type ListedAgent = Partial<Agent> & { id: string; name: string };

const mockListAgents = jest.fn<{ data: ListedAgent[] }, unknown[]>(() => ({
  data: [],
}));

jest.mock('~/data-provider', () => ({
  useListAgentsQuery: (...args: unknown[]) => mockListAgents(...args),
  useGetStartupConfig: () => ({ data: undefined }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values?.[0] ? `${key}:${values[0]}` : key,
  useAgentDefaultPermissionLevel: () => 1,
  useAuthContext: () => ({ user: { id: 'user_me' } }),
}));

type MockOption = { label: string; value: string };

jest.mock('@librechat/client', () => ({
  ControlCombobox: ({
    listHeader,
    items,
    sectionOf,
    renderOption,
  }: {
    listHeader?: React.ReactNode;
    items: MockOption[];
    sectionOf?: (item: MockOption) => string | undefined;
    renderOption?: (item: MockOption) => React.ReactNode;
  }) => (
    <div data-testid="agent-select-combobox">
      {listHeader}
      {items.map((item) => (
        <div key={item.value} data-testid="agent-option" data-section={sectionOf?.(item)}>
          {renderOption ? renderOption(item) : item.label}
        </div>
      ))}
    </div>
  ),
  Radio: ({
    options,
    value,
    onChange,
  }: {
    options: MockOption[];
    value: string;
    onChange: (value: string) => void;
  }) => (
    <div role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
}));

/**
 * Renders `AgentSelect` with an already-successful `agentQuery`, which drives its
 * `resetAgentForm` load effect the same way selecting an agent (or a background
 * refetch) does. `resetAgentForm` is a closure, not exported, so this is the
 * narrowest seam that observes its instructions-source/instructions-prompt mapping.
 */
function Harness({
  agent,
  onMethods,
  instructionsPromptReady,
  defaultValues,
  selectedAgentId = null,
}: {
  selectedAgentId?: string | null;
  agent: Agent;
  onMethods: (methods: UseFormReturn<AgentForm>) => void;
  instructionsPromptReady?: boolean;
  defaultValues?: Partial<AgentForm>;
}) {
  const methods = useForm<AgentForm>({ defaultValues });
  onMethods(methods);

  return (
    <FormProvider {...methods}>
      <AgentSelect
        agentQuery={{ data: agent, isSuccess: true } as unknown as QueryObserverResult<Agent>}
        /** Form-reset tests leave this null to avoid scheduling selection from an empty list. */
        selectedAgentId={selectedAgentId}
        setCurrentAgentId={jest.fn()}
        createMutation={
          { reset: jest.fn() } as unknown as UseMutationResult<Agent, Error, AgentCreateParams>
        }
        defaultStatefulCodeEnvironment="user"
        instructionsPromptReady={instructionsPromptReady}
      />
    </FormProvider>
  );
}

const createAgent = (overrides: Partial<Agent> = {}): Agent =>
  ({
    id: 'agent_1',
    name: 'Agent',
    provider: 'openai',
    model: 'gpt-4',
    ...overrides,
  }) as Agent;

describe('AgentSelect resetAgentForm', () => {
  it('maps a linked agent to Prompt mode with the link copied verbatim', async () => {
    const link = {
      source: 'native' as const,
      groupId: 'group_1',
      selection: { type: 'production' as const },
    };
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        agent={createAgent({ instructionsPrompt: link })}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('instructionsSource')).toBe('prompt'));
    expect(methods?.getValues('instructionsPrompt')).toEqual(link);
  });

  it('maps a restricted stub to Prompt mode with the stub preserved', async () => {
    const stub = { source: 'native' as const, restricted: true as const };
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        agent={createAgent({ instructionsPrompt: stub })}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('instructionsSource')).toBe('prompt'));
    expect(methods?.getValues('instructionsPrompt')).toEqual(stub);
  });

  it('maps an agent with no link to Inline mode with a null prompt', async () => {
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        agent={createAgent({ instructionsPrompt: null })}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('instructionsSource')).toBe('inline'));
    expect(methods?.getValues('instructionsPrompt')).toBeNull();
  });

  it('keeps the form instructions-source/prompt untouched when the data is the basic projection', async () => {
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        /** No `instructionsPrompt` key at all, as the basic agent projection sends it. */
        agent={createAgent()}
        instructionsPromptReady={false}
        defaultValues={{
          instructionsSource: 'prompt',
          instructionsPrompt: {
            source: 'native',
            groupId: 'group_1',
            selection: { type: 'production' },
          },
        }}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('name')).toBe('Agent'));
    expect(methods?.getValues('instructionsSource')).toBe('prompt');
    expect(methods?.getValues('instructionsPrompt')).toEqual({
      source: 'native',
      groupId: 'group_1',
      selection: { type: 'production' },
    });
  });

  it('loads the saved knowledge-base picks of each TARS tool', async () => {
    const picks = { rag_agent: ['kb-hr', 'kb-rules'], sql_agent: ['kb-erp'] };
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        agent={createAgent({ tars_knowledge_bases: picks })}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('tars_knowledge_bases')).toEqual(picks));
  });

  it('clears the picks of the previous agent when the loaded agent has none', async () => {
    let methods: UseFormReturn<AgentForm> | undefined;

    render(
      <Harness
        agent={createAgent({ tars_knowledge_bases: null })}
        defaultValues={{ tars_knowledge_bases: { rag_agent: ['kb-other'] } }}
        onMethods={(m) => (methods = m)}
      />,
    );

    await waitFor(() => expect(methods?.getValues('name')).toBe('Agent'));
    expect(methods?.getValues('tars_knowledge_bases')).toBeUndefined();
  });
});

describe('AgentSelect ownership filter', () => {
  const listed: ListedAgent[] = [
    { id: 'agent_other', name: 'Other agent', tars_ownership: 'other', tars_author_name: 'Wendy' },
    {
      id: 'agent_shared',
      name: 'Shared agent',
      tars_ownership: 'shared',
      tars_author_name: 'Chris',
    },
    { id: 'agent_mine', name: 'My agent', tars_ownership: 'mine' },
  ];
  const optionNames = () =>
    screen.getAllByTestId('agent-option').map((option) => option.textContent ?? '');
  const filterButton = (label: string) => screen.getByRole('button', { name: label });

  beforeEach(() => {
    localStorage.clear();
    mockListAgents.mockReturnValue({ data: listed });
  });

  afterEach(() => {
    mockListAgents.mockReturnValue({ data: [] });
  });

  it('lists only the caller’s own agents by default, from the unfiltered query', () => {
    render(<Harness agent={createAgent()} onMethods={() => undefined} />);

    expect(mockListAgents).toHaveBeenLastCalledWith({ requiredPermission: 1 }, expect.any(Object));
    expect(filterButton('com_ui_tars_agent_filter_mine')).toHaveAttribute('aria-pressed', 'true');
    expect(optionNames()).toEqual(['My agent']);
  });

  it('lists every kind under 全部, own first, naming the owners of the rest', () => {
    render(<Harness agent={createAgent()} onMethods={() => undefined} />);
    fireEvent.click(filterButton('com_ui_tars_agent_filter_all'));

    const options = screen.getAllByTestId('agent-option');
    expect(options.map((option) => option.getAttribute('data-section'))).toEqual([
      'mine',
      'shared',
      'other',
    ]);
    expect(optionNames()).toEqual([
      'My agent',
      'Shared agentcom_ui_tars_agent_shared_by:Chris',
      'Other agentcom_ui_tars_agent_created_by:Wendy',
    ]);
  });

  it('shows one kind per filter', () => {
    render(<Harness agent={createAgent()} onMethods={() => undefined} />);

    fireEvent.click(filterButton('com_ui_tars_agent_filter_shared'));
    expect(optionNames()).toEqual(['Shared agentcom_ui_tars_agent_shared_by:Chris']);

    fireEvent.click(filterButton('com_ui_tars_agent_filter_other'));
    expect(optionNames()).toEqual(['Other agentcom_ui_tars_agent_created_by:Wendy']);
  });

  it('remembers the choice for the signed-in account', () => {
    const { unmount } = render(<Harness agent={createAgent()} onMethods={() => undefined} />);
    fireEvent.click(filterButton('com_ui_tars_agent_filter_shared'));
    expect(JSON.parse(localStorage.getItem('TARS_AGENT_OWNERSHIP_FILTER_user_me') ?? '""')).toBe(
      'shared',
    );
    unmount();

    render(<Harness agent={createAgent()} onMethods={() => undefined} />);
    expect(filterButton('com_ui_tars_agent_filter_shared')).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers 其他人 only when the list holds others’ agents', () => {
    mockListAgents.mockReturnValue({ data: listed.filter((agent) => agent.id !== 'agent_other') });
    render(<Harness agent={createAgent()} onMethods={() => undefined} />);

    expect(screen.queryByRole('button', { name: 'com_ui_tars_agent_filter_other' })).toBeNull();
    expect(filterButton('com_ui_tars_agent_filter_shared')).toBeInTheDocument();
  });

  it('keeps the open agent listed when the filter leaves it out', () => {
    render(
      <Harness
        selectedAgentId="agent_shared"
        agent={createAgent({ id: 'agent_shared', name: 'Shared agent' })}
        onMethods={() => undefined}
      />,
    );

    expect(optionNames()).toEqual(['My agent', 'Shared agentcom_ui_tars_agent_shared_by:Chris']);
  });

  it('says so when a filter has no agents', () => {
    mockListAgents.mockReturnValue({ data: listed.filter((agent) => agent.id !== 'agent_mine') });
    render(<Harness agent={createAgent()} onMethods={() => undefined} />);

    expect(screen.queryAllByTestId('agent-option')).toHaveLength(0);
    expect(screen.getByText('com_ui_tars_agent_filter_empty')).toBeInTheDocument();
  });
});
