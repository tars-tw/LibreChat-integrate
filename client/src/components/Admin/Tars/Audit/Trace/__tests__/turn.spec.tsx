import userEvent from '@testing-library/user-event';
import { SkillsScope } from 'librechat-data-provider';
import { render, screen, within, fireEvent } from '@testing-library/react';
import type {
  TTarsTraceRow,
  TTarsTraceAgent,
  TEphemeralAgent,
  TTarsTracePayload,
  TTarsMessageTrace,
} from 'librechat-data-provider';
import { buildTraceDownloadText } from '../report';
import { resolveTarsSwitches } from '../switches';
import { buildDetailExportJson } from '../json';
import { breakdownShares } from '../breakdown';
import { groupAvailableTools } from '../turn';
import { summarizeTrace } from '../summary';
import { modelSettings } from '../settings';
import TraceView from '../View';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: {} }),
}));

const t = (key: string) => key;
const P = 'com_ui_tars_audit_trace_';

const row = (
  event_type: string,
  payload: TTarsTracePayload = {},
  fields: Partial<TTarsTraceRow> = {},
): TTarsTraceRow => ({
  id: `${event_type}-${fields.tool_use_id ?? ''}-${payload.source ?? ''}`,
  seq: 0,
  message_id: 'm-1',
  event_type,
  turn: 1,
  tool_name: null,
  tool_use_id: null,
  parent_id: null,
  attempt: 1,
  retry_of: null,
  started_at: '2026-12-15T08:08:41.000Z',
  ended_at: null,
  duration_ms: null,
  ok: null,
  payload,
  ...fields,
});

const call = (tool_name: string) =>
  row(
    'tool_result',
    { output: 'done' },
    { tool_name, tool_use_id: tool_name, ok: true, ended_at: '2026-12-15T08:08:42.000Z' },
  );

type Turn = {
  source?: string;
  agentId?: string;
  switches?: TEphemeralAgent;
  effort?: string | null;
  provenance?: TTarsTracePayload;
  request?: TTarsTracePayload;
  truncated?: boolean;
  rows?: TTarsTraceRow[];
  message?: Partial<TTarsMessageTrace['message']>;
  names?: TTarsMessageTrace['names'];
};

const turn = ({
  source = 'librechat',
  agentId,
  switches,
  effort = null,
  provenance = {},
  request = {},
  truncated = false,
  rows = [],
  message = {},
  names,
}: Turn = {}): TTarsMessageTrace => ({
  names,
  message: {
    id: 'm-1',
    conversation_id: 'c-1',
    model_name: 'Qwen3.6-35B-A3B',
    created_at: null,
    ip_addr: null,
    query: 'Summarize',
    response: 'Done.',
    status: 1,
    error_message: null,
    response_latency: 2,
    ...message,
  },
  user: null,
  trace: [
    row('request', { source, agent_id: agentId ?? null, ...request }),
    row(
      'request_raw',
      truncated
        ? { payload: null, payload_truncated: true }
        : { payload: { reasoning_effort: effort, ephemeral_agent: switches } },
    ),
    row('provenance', provenance),
    ...rows,
  ],
  unapplied_regenerate_count: 0,
  conversation_history: [],
});

const toolsOf = (data: TTarsMessageTrace) => summarizeTrace(data).turnTools;
const report = (data: TTarsMessageTrace) => buildTraceDownloadText(t, summarizeTrace(data));

describe('resolveTurnTools', () => {
  it('lists only what a chat had on, told apart by whether the model used it', () => {
    const { tools, recorded } = toolsOf(
      turn({
        switches: { web_search: true, rag_agent: true, chart_agent: true, sql_agent: false },
        request: { knowledge_base_names: ['HR', 'Finance'] },
        rows: [call('tars_knowledge_search')],
      }),
    );
    expect(recorded).toBe(true);
    expect(tools).toEqual([
      { kind: 'rag_agent', use: 'used', names: ['HR', 'Finance'] },
      { kind: 'web_search', use: 'unused', names: [] },
      { kind: 'chart_agent', use: 'unused', names: [] },
    ]);
  });

  it('separates Workflow projects from MCP servers, and used servers from unused ones', () => {
    const { tools } = toolsOf(
      turn({
        switches: { mcp: ['tars_crm', 'tars_hr', 'workflow_0a1b2c3d', 'sys__clear__sys'] },
        provenance: {
          mcp_servers: [
            { name: 'tars_crm' },
            { name: 'tars_hr' },
            { name: 'workflow_0a1b2c3d' },
            { name: 'sys__clear__sys' },
          ],
        },
        rows: [call('find_customer_mcp_tars_crm')],
      }),
    );
    expect(tools).toEqual([
      { kind: 'mcp', use: 'used', names: ['tars_crm'] },
      { kind: 'workflow', use: 'unused', names: ['workflow_0a1b2c3d'] },
      { kind: 'mcp', use: 'unused', names: ['tars_hr'] },
    ]);
  });

  /** A saved agent runs its own tools; the composer's leftover switches never reach it. */
  it('reads a saved agent by its tools, not the chat switches', () => {
    const { tools, recorded } = toolsOf(
      turn({
        agentId: 'agent_abc',
        switches: { web_search: true, mcp: ['tars_stale'] },
        provenance: {
          mcp_servers: [{ name: 'tars_stale' }],
          available_tools: ['tars_sql_schema', 'tars_sql_query', 'tars_plugin_summarize'],
        },
      }),
    );
    expect(recorded).toBe(true);
    expect(tools).toEqual([
      { kind: 'sql_agent', use: 'unused', names: [] },
      { kind: 'plugin', use: 'unused', names: ['summarize'] },
    ]);
  });

  it.each([
    ['an older trace of a saved agent', { agentId: 'agent_abc' }],
    ['a truncated request', { truncated: true }],
  ])('does not call the tools off for %s', (_name, input) => {
    expect(toolsOf(turn(input))).toEqual({ tools: [], recorded: false });
  });

  it('tells an agent that has no tools from a list that was never recorded', () => {
    const agent = { at_run: true, tools: [] as string[] } as TTarsTraceAgent;
    const data = turn({ agentId: 'agent_abc' });
    expect(toolsOf({ ...data, agent }).recorded).toBe(true);
    expect(toolsOf({ ...data, agent: { ...agent, at_run: false } }).recorded).toBe(false);
    expect(toolsOf({ ...data, agent: { ...agent, tools: ['web_search'] } }).recorded).toBe(false);
  });

  it('counts every tool the code environment mounts as code execution', () => {
    const { tools } = toolsOf(
      turn({
        switches: { execute_code: true },
        provenance: { available_tools: ['bash_tool', 'run_tools_with_bash', 'search_workspace'] },
        rows: [call('run_tools_with_bash')],
      }),
    );
    expect(tools).toEqual([{ kind: 'execute_code', use: 'used', names: [] }]);
  });

  it('files spreadsheet, artifact and unknown tools under their own names', () => {
    const { tools } = toolsOf(
      turn({
        switches: { artifacts: 'default' },
        provenance: { available_tools: ['tars_data_query', 'read_file', 'custom_tool'] },
        message: { response: ':::artifact{title="x"}' },
      }),
    );
    expect(tools).toEqual([
      { kind: 'artifacts', use: 'used', names: [] },
      { kind: 'spreadsheet', use: 'unused', names: [] },
      { kind: 'other', use: 'unused', names: ['custom_tool'] },
    ]);
  });
});

it('groups the offered tools by server', () => {
  expect(groupAvailableTools(['web_search', 'a_mcp_tars_crm', 'b_mcp_tars_crm'])).toEqual([
    { server: null, names: ['web_search'] },
    { server: 'tars_crm', names: ['a_mcp_tars_crm', 'b_mcp_tars_crm'] },
  ]);
});

describe('a LibreChat turn in the panel', () => {
  it('shows a turn stopped before any output without a speed or switches it lacks', () => {
    const data = turn({
      message: { response: '', status: 3, response_latency: 1453.77 },
      rows: [row('usage', { input_tokens: 121185, output_tokens: 4, estimated: true })],
    });
    render(<TraceView data={data} />);
    expect(screen.getByText(`${P}tools_none`)).toBeInTheDocument();
    /** Said once: neither a count of 0 nor an empty track repeats it. */
    expect(screen.queryByText(`${P}tool_calls`)).toBeNull();
    expect(screen.queryByText(`${P}tool_label`)).toBeNull();
    expect(screen.getByText('com_ui_tars_audit_no_agent')).toBeInTheDocument();
    expect(screen.getByText('com_ui_auto')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${P}estimated`))).toBeInTheDocument();
    expect(screen.queryByText(`${P}tps`)).toBeNull();
    for (const key of ['suggested_question', 'file_generate', 'file_generate_settings']) {
      expect(screen.queryByText(`${P}${key}`)).toBeNull();
    }
  });

  it.each([
    [null, 'com_ui_auto'],
    ['default', 'com_ui_auto'],
    ['none', 'com_ui_none'],
    ['high', 'com_ui_high'],
  ])('names the %s effort as the composer does', (effort, label) => {
    render(<TraceView data={turn({ effort })} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('keeps the report in step with the panel', () => {
    const text = report(
      turn({
        agentId: 'agent_abc',
        provenance: { available_tools: ['tars_knowledge_search', 'a_mcp_tars_crm'] },
        rows: [
          row('usage', { input_tokens: 10, output_tokens: 2 }),
          row('usage', { source: 'subagent', input_tokens: 30, output_tokens: 4 }),
        ],
      }),
    );
    expect(text).toContain(`com_ui_tars_audit_col_agent${P}colonagent_abc`);
    expect(text).toContain(`com_ui_tars_rag_agent${P}colon${P}tool_unused`);
    expect(text).toContain(`${P}kb_not_searched`);
    expect(text).toContain(`com_ui_agent_subagents${P}colon${P}input 30  ${P}output 4`);
    for (const key of ['suggested_question', 'file_generate_settings', 'prior_tool_context']) {
      expect(text).not.toContain(`${P}${key}`);
    }
  });
});

describe('the names of agents and servers', () => {
  const named = (names: TTarsMessageTrace['names'], agentId = 'agent_abc') =>
    turn({
      agentId,
      names,
      provenance: {
        available_tools: ['a_mcp_tars_crm', 'b_mcp_workflow_0a1b2c3d', 'c_mcp_tars_hr'],
      },
    });

  it('shows the agent, MCP server and Workflow project by name, in the panel and the report', () => {
    const data = named({
      agent: 'Sales helper',
      servers: { tars_crm: 'Customer records', workflow_0a1b2c3d: 'Weekly reports' },
    });
    const { container } = render(<TraceView data={data} />);
    expect(screen.getByText('Sales helper')).toBeInTheDocument();
    expect(screen.getByText('Weekly reports')).toBeInTheDocument();
    /** One server without a title keeps its code rather than vanishing. */
    expect(container).toHaveTextContent(/Customer records.*tars_hr/);
    const text = report(data);
    expect(text).toContain(`com_ui_tars_audit_col_agent${P}colonSales helper`);
    expect(text).toContain('Customer records');
    expect(text).toContain('com_ui_langflow Weekly reports');
    expect(text).not.toContain('tars_crm');
  });

  it('marks a deleted agent, and keeps the id when its name could not be read', () => {
    const { rerender } = render(<TraceView data={named({ agent: null, servers: {} })} />);
    expect(screen.getByText('agent_abc')).toHaveClass('font-mono');
    expect(screen.getByText(/com_ui_tars_audit_agent_deleted/)).not.toHaveClass('font-mono');
    rerender(<TraceView data={named({ servers: {} })} />);
    expect(screen.getByText('agent_abc')).toHaveClass('font-mono');
  });
});

it('says how much of the output was thinking, only when a provider reported it', () => {
  const usage = (fields: TTarsTracePayload) =>
    turn({ rows: [row('usage', { input_tokens: 10, output_tokens: 50, ...fields })] });
  const key = `${P}output_thinking`;
  const { container, rerender } = render(<TraceView data={usage({ reasoning_tokens: 30 })} />);
  expect(container).toHaveTextContent(`${key}:30`);
  expect(report(usage({ reasoning_tokens: 30 }))).toContain(key);
  rerender(<TraceView data={usage({})} />);
  expect(container).not.toHaveTextContent(key);
  expect(report(usage({}))).not.toContain(key);
});

it('names the skills a turn carried and how each got in', () => {
  const data = turn({
    provenance: {
      available_tools: ['skill'],
      applied_skills: [
        { name: 'brand-guide', trigger: 'manual' },
        { name: 'tone', trigger: 'always_apply' },
      ],
    },
    rows: [row('tool_call', { input: { skillName: 'quote' } }, { tool_name: 'skill' })],
  });
  const { tools } = summarizeTrace(data).turnTools;
  expect(tools.filter(({ kind }) => kind === 'skills')).toEqual([
    expect.objectContaining({ use: 'used', names: ['quote', 'brand-guide', 'tone'] }),
  ]);
  const text = report(data);
  expect(text).toContain(`quote${P}list_separatorbrand-guide${P}skill_manual`);
  expect(text).toContain(`tone${P}skill_always`);
});

describe('the settings the model was called with', () => {
  const settingsOf = (payload: TTarsTracePayload) =>
    modelSettings(t, { model_name: 'gpt-4o', ...payload });

  it('names them as the chat does and leaves only the rest as raw parameters', () => {
    const { rows, rest } = settingsOf({
      temperature: 0,
      model_kwargs: {
        model: 'gpt-4o',
        temperature: 0,
        top_p: 0.8,
        maxTokens: 500,
        streaming: true,
      },
    });
    expect(rows.map(({ label, value }) => [label, value])).toEqual([
      ['com_endpoint_temperature', '0'],
      ['com_endpoint_max_output_tokens', '500'],
    ]);
    expect(rest).toEqual({ top_p: 0.8, streaming: true });
  });

  it('says when the temperature was not sent, in the panel and the report', () => {
    const { rows } = settingsOf({ temperature: null, model_kwargs: {} });
    expect(rows.map(({ value, sent }) => [value, sent])).toEqual([[`${P}not_sent`, false]]);
    const base = turn();
    const data = {
      ...base,
      trace: [
        ...base.trace.filter(({ event_type }) => event_type !== 'provenance'),
        row('provenance', { model_name: 'gpt-4o', temperature: null }),
      ],
    };
    render(<TraceView data={data} />);
    fireEvent.click(screen.getByText(`${P}model_params`));
    expect(screen.getByText(`${P}not_sent`)).toBeInTheDocument();
    const text = buildTraceDownloadText(t, summarizeTrace(data));
    expect(text).toContain(`com_endpoint_temperature${P}colon${P}not_sent`);
  });
});

describe('the provider that served the model', () => {
  const MODEL = 'Qwen3.6-35B-A3B';
  const agent = (fields: Partial<TTarsTraceAgent>) =>
    ({
      at_run: true,
      provider: 'openAI',
      model: MODEL,
      tools: [],
      knowledge_bases: [],
      ...fields,
    }) as TTarsTraceAgent;
  const withProvider = (
    endpoint: string,
    provider?: string,
    saved?: TTarsTraceAgent,
  ): TTarsMessageTrace => {
    const data = turn({ agentId: saved && 'agent_abc' });
    return {
      ...data,
      agent: saved,
      trace: [
        ...data.trace
          .filter(({ event_type }) => event_type !== 'provenance')
          .map((item) =>
            item.event_type === 'request'
              ? { ...item, payload: { ...item.payload, endpoint } }
              : item,
          ),
        row('provenance', { model_name: MODEL, ...(provider && { provider }) }),
      ],
    };
  };

  it.each([
    [
      'the recorded one, over the agent',
      withProvider('agents', 'azureOpenAI', agent({})),
      'azureOpenAI',
    ],
    ['the endpoint of an older chat', withProvider('azureOpenAI'), 'azureOpenAI'],
    ['the agent whose settings ran', withProvider('agents', undefined, agent({})), 'openAI'],
    [
      'none from settings that may not have run',
      withProvider('agents', undefined, agent({ at_run: false })),
      null,
    ],
    [
      'none from an agent on another model',
      withProvider('agents', undefined, agent({ model: 'x' })),
      null,
    ],
    ['none when nothing says', withProvider('agents'), null],
  ])('is %s', (_case, data, expected) => {
    expect(summarizeTrace(data).provider).toBe(expected);
  });

  it('follows the model, in the panel and in the report', () => {
    const data = withProvider('azureOpenAI');
    render(<TraceView data={data} />);
    const model = screen.getAllByText(MODEL)[0];
    expect(model.parentElement).toHaveTextContent(`${MODEL}Azure OpenAI`);
    const field = model.closest('dd')?.previousElementSibling;
    expect(field?.querySelector('[role="img"]')).not.toBeNull();
    expect(field?.querySelector('svg.lucide-box')).toBeNull();
    expect(buildTraceDownloadText(t, summarizeTrace(data))).toContain(`${MODEL} (Azure OpenAI)`);
  });
});

describe('the settings of the saved agent', () => {
  const withAgent = (fields: Partial<TTarsTraceAgent> = {}): TTarsMessageTrace => ({
    ...turn({ agentId: 'agent_abc' }),
    agent: {
      at_run: true,
      changed_since: true,
      version: 3,
      updated_at: '2026-12-01T00:00:00.000Z',
      description: 'Answers sales questions',
      provider: 'vLLM',
      model: 'Qwen3.6',
      recursion_limit: null,
      skills_scope: SkillsScope.selected,
      skills: ['brand-guide'],
      tools: [
        'tars_sql_schema',
        'tars_sql_query',
        'find_mcp_tars_crm',
        'sys__all__sys_mcp_tars_hr',
      ],
      knowledge_bases: [{ switch: 'rag_agent', names: ['Price list'] }],
      handoffs: ['Closer'],
      subagents: [],
      ...fields,
    },
  });

  it('shows them in the panel and the report, leaving out what was never set', () => {
    const data = withAgent();
    render(<TraceView data={data} />);
    fireEvent.click(screen.getByText(`${P}agent_settings`));
    expect(screen.getByText('Answers sales questions')).toBeInTheDocument();
    expect(screen.getByText('Qwen3.6')).toHaveClass('font-mono');
    expect(screen.getByText('Qwen3.6').parentElement).toHaveTextContent('Qwen3.6vLLM');
    /** The summary strip keeps its own font; the sections set model names in monospace. */
    expect(screen.getAllByText('Qwen3.6-35B-A3B')[0]).not.toHaveClass('font-mono');
    expect(screen.getByText(`${P}agent_changed`)).toBeInTheDocument();
    expect(screen.getByText('Price list')).toBeInTheDocument();
    expect(screen.getByText('brand-guide')).toBeInTheDocument();
    expect(screen.getByText('find')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_mcp_all_tools')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_agent_subagents')).toBeNull();
    const text = report(data);
    expect(text).toContain(`com_ui_agent_handoffs${P}colonCloser`);
    /** One switch mounts both SQL tools, so it is named once. */
    expect(text).toContain(`${P}tools_builtin${P}coloncom_ui_tars_sql_agent\n`);
    expect(text).toContain(`com_ui_tars_rag_agent${P}colonPrice list`);
  });

  it('names the provider as the builder does, and leaves the instructions out', () => {
    const text = report(withAgent({ provider: 'openAI', model: 'gpt-5.4-mini' }));
    expect(text).toContain('gpt-5.4-mini (OpenAI)');
    expect(text).toContain(`com_ui_description${P}colonAnswers sales questions`);
    expect(text).not.toContain('com_ui_instructions');
  });

  it('sets in monospace only the ids of what could not be named', () => {
    render(<TraceView data={withAgent({ handoffs: ['Closer'], subagents: ['agent_gone-1'] })} />);
    fireEvent.click(screen.getByText(`${P}agent_settings`));
    expect(screen.getByText('agent_gone-1')).toHaveClass('font-mono');
    expect(screen.getByText('Closer')).not.toHaveClass('font-mono');
  });

  it('says when no version reaches back to the turn', () => {
    const text = report(withAgent({ at_run: false, changed_since: false, version: null }));
    expect(text).not.toContain('com_ui_agent_version');
    expect(text).toContain(`${P}agent_current`);
    expect(text).not.toContain(`${P}agent_changed`);
  });

  it('numbers the version beside the agent, in its settings and in the report', () => {
    const data = withAgent();
    render(<TraceView data={data} />);
    fireEvent.click(screen.getByText(`${P}agent_settings`));
    expect(screen.getAllByText(/com_ui_agent_version_title:3/)).toHaveLength(2);
    expect(report(data)).toContain(`com_ui_agent_version_title ${P}agent_changed`);
    /** Settings no version holds still stand, only without a number. */
    expect(report(withAgent({ version: null }))).toContain(`${P}agent_changed`);
    expect(report(withAgent({ version: null }))).not.toContain('com_ui_agent_version');
  });

  it('has no section without a saved agent', () => {
    render(<TraceView data={turn()} />);
    expect(screen.queryByText(`${P}agent_settings`)).toBeNull();
  });
});

it('leaves pwc_tars’s own chat as it was', () => {
  const data = turn({ source: undefined, request: { source: undefined } });
  render(<TraceView data={data} />);
  expect(screen.getByText(`${P}suggested_question`)).toBeInTheDocument();
  expect(screen.getByText(`${P}file_generate_settings`)).toBeInTheDocument();
  expect(screen.getByText(`${P}off`)).toBeInTheDocument();
  expect(screen.queryByText('com_ui_tars_audit_col_agent')).toBeNull();
  expect(report(data)).toContain(`${P}prior_tool_context`);
});

describe('green only for what the run used', () => {
  /** pwc_tars's own turn with every switch on. */
  const native = (rows: TTarsTraceRow[] = [], truncated = false): TTarsMessageTrace => {
    const data = turn({
      truncated,
      request: { source: undefined, knowledge_base_names: ['Handbook'], database_names: ['sales'] },
      provenance: { mcp_servers: [{ name: 'CRM' }] },
      rows,
    });
    const raw = data.trace.find(({ event_type }) => event_type === 'request_raw');
    if (raw && !truncated) {
      raw.payload = {
        payload: {
          is_database_bound: true,
          is_enable_web_search: true,
          is_file_generate_active: true,
          is_mcp_enabled: true,
          is_enable_langflow: true,
        },
      };
    }
    return data;
  };
  const switchesOf = (data: TTarsMessageTrace) =>
    Object.fromEntries(
      resolveTarsSwitches(summarizeTrace(data)).map(({ kind, on, use }) => [kind, [on, use]]),
    );

  it('marks a pwc_tars switch that was on and never used as unused', () => {
    const data = native();
    expect(Object.values(switchesOf(data))).toEqual(Array(7).fill([true, 'unused']));
    const { container } = render(<TraceView data={data} />);
    expect(screen.getAllByText(`${P}tool_unused`)).toHaveLength(7);
    expect(screen.queryByText(`${P}tool_used`)).toBeNull();
    expect(container.querySelector('.border-status-success-border svg.lucide-globe')).toBeNull();
    expect(report(data)).toContain(`${P}on${P}inline_separator${P}tool_unused`);
  });

  it.each([
    ['database', call('sql_query')],
    ['webSearch', call('web_fetch')],
    ['knowledge', call('knowledge_search')],
    ['knowledge', row('rag_retrieval', { query: 'x' })],
    ['fileGenerate', call('generate_file')],
    ['suggested', row('suggested_questions', { count: 3 })],
    ['mcp', row('tool_call', { title: 'CRM: web_search' }, { tool_name: 'web_search' })],
    ['langflow', call('langflow_run')],
    ['langflow', row('langflow_route')],
  ])('marks only %s as used by its own activity', (kind, used) => {
    const found = Object.entries(switchesOf(native([used]))).filter(
      ([, state]) => state[1] !== 'unused',
    );
    expect(found.map(([name]) => name)).toEqual([kind]);
  });

  it('takes no suggestion, an unknown tool or another title as use', () => {
    const rows = [
      row('suggested_questions', { count: 0 }),
      row('tool_call', { title: 'CRMX: find' }, { tool_name: 'find' }),
      call('my_plugin'),
    ];
    expect(Object.values(switchesOf(native(rows))).every(([, use]) => use === 'unused')).toBe(true);
  });

  it('keeps an unknown switch unknown, unless the run shows it was used', () => {
    const switches = switchesOf(native([call('sql_query')], true));
    expect(switches.webSearch).toEqual([null, 'unused']);
    expect(switches.database).toEqual([true, 'used']);
  });

  it.each<[string, string | null, TTarsTraceRow[], boolean]>([
    ['a level the model did not act on', 'high', [], false],
    ['thinking in the trace', 'high', [row('thinking', { text: 'hm' })], true],
    ['thinking nobody asked for', null, [row('thinking', { text: 'hm' })], true],
    ['hidden thinking the provider counted', 'high', [row('usage', { reasoning_tokens: 9 })], true],
    [
      'a side call that thought',
      'high',
      [row('usage', { source: 'subagent', reasoning_tokens: 9 })],
      false,
    ],
    ['a delegate that thought', 'high', [row('thinking', {}, { parent_id: 'c1' })], false],
  ])('lights the effort for %s: %#', (_name, effort, rows, lit) => {
    render(<TraceView data={turn({ effort, rows })} />);
    const value = screen.getByText(effort === 'high' ? 'com_ui_high' : 'com_ui_auto');
    expect(value.classList.contains('text-status-success')).toBe(lit);
  });
});

describe('a run measured from real Qwen turns', () => {
  const at = (ms: number) => new Date(Date.parse('2026-12-15T08:08:41.000Z') + ms).toISOString();
  const span = (type: string, from: number, to: number, turnNo = 1) =>
    row(type, { text: 'x' }, { started_at: at(from), ended_at: at(to), turn: turnNo });
  const toolResult = (id: string, payload: TTarsTracePayload, ok: boolean) =>
    row('tool_result', payload, {
      ok,
      tool_use_id: id,
      tool_name: 'tars_knowledge_search',
      started_at: at(2000),
      ended_at: at(9000),
    });

  it('counts the thinking time its output tokens include', () => {
    const summary = summarizeTrace(
      turn({
        rows: [
          span('thinking', 1000, 10_000),
          span('text', 10_000, 11_000),
          row('usage', { input_tokens: 500, output_tokens: 900 }),
        ],
      }),
    );
    expect(summary.tps).toBe(90);
  });

  it('leaves hidden thinking out of the generation speed, since no time covers it', () => {
    const usage = row('usage', { input_tokens: 500, output_tokens: 900, reasoning_tokens: 800 });
    const speed = (rows: TTarsTraceRow[]) => summarizeTrace(turn({ rows: [...rows, usage] })).tps;
    expect(speed([span('text', 10_000, 11_000)])).toBe(100);
    expect(speed([span('thinking', 2000, 10_000), span('text', 10_000, 11_000)])).toBe(100);
    expect(speed([span('thinking', 10_000, 10_500), span('text', 10_500, 11_000)])).toBe(900);
  });

  describe('prompt speed', () => {
    const speed = (usage: TTarsTracePayload, rows: TTarsTraceRow[] = [span('text', 5000, 6000)]) =>
      summarizeTrace(
        turn({
          rows: [
            row('turn', {}, { started_at: at(4000) }),
            ...rows,
            row('usage', { input_tokens: 500, output_tokens: 20, ...usage }),
          ],
        }),
      ).promptTps;

    it('counts from when the call was sent to its first token', () => {
      expect(speed({ requested_at: at(4000) })).toBe(500);
    });

    it('is left out of an older first turn, whose wait includes the setup', () => {
      expect(speed({})).toBeNull();
    });

    it('is left out when hidden thinking came before the first token seen', () => {
      const usage = { requested_at: at(4000), reasoning_tokens: 9 };
      expect(speed(usage)).toBeNull();
      expect(speed(usage, [span('thinking', 5000, 6000), span('text', 6000, 7000)])).toBe(500);
    });

    it('reads the final call by its time when calls in a row share a turn', () => {
      const summary = summarizeTrace(
        turn({
          rows: [
            row('turn', {}, { started_at: at(0) }),
            row('turn', {}, { started_at: at(8000), turn: 2 }),
            span('text', 9000, 10_000, 2),
            row('usage', { input_tokens: 1, output_tokens: 1, requested_at: at(0) }),
            row(
              'usage',
              { input_tokens: 2, output_tokens: 2, requested_at: at(3000) },
              { turn: 2 },
            ),
            row(
              'usage',
              { input_tokens: 700, output_tokens: 30, requested_at: at(8000) },
              { turn: 3 },
            ),
          ],
        }),
      );
      expect([summary.promptTps, summary.tps]).toEqual([700, 30]);
    });
  });

  describe('tools line', () => {
    const offered = (names: string[]) => turn({ provenance: { available_tools: names } });
    const unused = ['web_search', 'tars_sql_query', 'tars_create_chart', 'tars_generate_file'];

    it('folds more than three unused tools behind their count', async () => {
      render(<TraceView data={offered(unused)} />);
      const toggle = screen.getByRole('button', { name: new RegExp(`${P}tools_unused_count`) });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText(`${P}tool_unused`)).not.toBeInTheDocument();
      await userEvent.click(toggle);
      expect(screen.getAllByText(`${P}tool_unused`)).toHaveLength(4);
    });

    it('shows three or fewer as they are', () => {
      render(<TraceView data={offered(unused.slice(1))} />);
      expect(screen.getAllByText(`${P}tool_unused`)).toHaveLength(3);
    });

    it('names the offered tools as the tools menu does', () => {
      const text = report(
        offered([
          'tars_sql_schema',
          'tars_sql_query',
          'read_file',
          'bash_tool',
          'create_file',
          'x_tool',
        ]),
      );
      expect(text).toContain(
        ['com_ui_tars_sql_agent', 'com_ui_run_code', 'x_tool'].join(`${P}list_separator`),
      );
      expect(text).not.toContain('read_file');
      expect(text).not.toContain('create_file');
    });
  });

  it('names a recalled memory as the memory panel does', () => {
    const records = [
      { memory_type: 'PROFILE', score: 0.08583, content: 'a' },
      { memory_type: 'cross_semantic', score: 0.1, content: 'b' },
    ];
    const text = report(turn({ rows: [row('memory_context', { records })] }));
    expect(text).toMatch(/com_ui_tars_memory_section_profile.* 0\.09/);
    expect(text).toContain('com_ui_tars_memory_section_semantic');
  });

  it('gives no speed for a stopped call that reported no tokens', () => {
    const summary = summarizeTrace(
      turn({
        message: { status: 3, response: '' },
        rows: [
          span('thinking', 0, 1000),
          span('thinking', 5000, 100_000, 2),
          row('usage', { input_tokens: 2000, output_tokens: 174 }),
        ],
      }),
    );
    expect(summary.tps).toBeNull();
    expect(summary.promptTps).toBeNull();
  });

  it('shows when the question was sent, not when the mirror stored the reply', () => {
    const sent = (source: string) =>
      summarizeTrace(turn({ source, message: { created_at: '2026-12-15T16:09:00' } })).sentAt;
    expect(sent('librechat')).toBe('2026-12-15T08:08:41.000Z');
    expect(sent('native')).toBe('2026-12-15T16:09:00');
  });

  it('tells calls the user stopped from failed ones and folds a long list', () => {
    const data = turn({
      message: { status: 3, response: '' },
      rows: [
        toolResult('done', { output: 'ok' }, true),
        toolResult('broken', { output: 'error' }, false),
        ...Array.from({ length: 20 }, (_, i) =>
          toolResult(`stopped-${i}`, { output: null }, false),
        ),
      ],
    });
    expect(summarizeTrace(data)).toMatchObject({
      toolSuccessCount: 1,
      toolFailDisplayCount: 1,
      toolCancelledCount: 20,
    });
    expect(summarizeTrace({ ...data, message: { ...data.message, status: 1 } })).toMatchObject({
      toolFailDisplayCount: 21,
      toolCancelledCount: 0,
    });
    expect(report(data)).toContain(`${P}tool_call_breakdown_cancelled`);

    const summary = summarizeTrace(data);
    const [, , stopped] = summary.topToolRows;
    expect(buildDetailExportJson(stopped, undefined, stopped).status).toBe('cancelled');
    /** Time spent on stopped calls is not credited to calls that worked. */
    const waited = { ...summary, toolSuccessPercent: 20, toolFailPercent: 10, modelPercent: 70 };
    expect(breakdownShares(waited)[1].labelKey).toBe(`${P}tools_misc`);

    render(<TraceView data={data} />);
    const bars = () => screen.getAllByRole('button', { name: /knowledge/i }).length;
    const folded = bars();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_show_all_count:22' }));
    expect(bars() - folded).toBe(12);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_show_less' }));
    expect(bars()).toBe(folded);
  });

  it('counts the file tools under the switch that mounted them, once used', () => {
    const tools = (used: boolean) =>
      summarizeTrace(
        turn({
          switches: { execute_code: true } as TEphemeralAgent,
          provenance: { available_tools: ['bash_tool', 'create_file', 'edit_file'] },
          rows: used ? [call('create_file')] : [],
        }),
      ).turnTools.tools;
    expect(tools(false)).toEqual([{ kind: 'execute_code', use: 'unused', names: [] }]);
    expect(tools(true)).toEqual([{ kind: 'execute_code', use: 'used', names: [] }]);
  });

  describe('tells how the calls of each tool went', () => {
    const settled = (tool_name: string, ok: boolean, output: string | null, id = tool_name) => [
      row('tool_call', { input: {} }, { tool_name, tool_use_id: id }),
      row('tool_result', { output }, { tool_name, tool_use_id: id, ok }),
    ];
    const rows = [
      ...settled('lucky_mcp_tars_lucky', false, 'refused', 'l-1'),
      ...settled('lucky_mcp_tars_lucky', false, 'refused', 'l-2'),
      ...settled('find_mcp_tars_crm', false, 'timeout', 'c-1'),
      ...settled('find_mcp_tars_crm', true, 'ok', 'c-2'),
      ...settled('tars_knowledge_search', false, null),
    ];
    const provenance = { available_tools: ['list_mcp_tars_hr'] };

    it('is failed when no call worked, and cancelled only in a stopped turn', () => {
      const uses = (status: number) =>
        toolsOf(turn({ rows, provenance, message: { status } })).tools.map(
          ({ kind, use, names }) => [kind, use, names.join()],
        );
      const failed = ['mcp', 'failed', 'tars_lucky'];
      const rest = [
        ['mcp', 'used', 'tars_crm'],
        ['mcp', 'unused', 'tars_hr'],
      ];
      expect(uses(3)).toEqual([failed, ['rag_agent', 'cancelled', ''], ...rest]);
      expect(uses(1)).toEqual([['rag_agent', 'failed', ''], failed, ...rest]);
    });

    it('says so in the panel and the report', () => {
      const data = turn({ rows, provenance, message: { status: 3 } });
      render(<TraceView data={data} />);
      expect(screen.getAllByText(`${P}status_failed`).length).toBeGreaterThan(0);
      expect(screen.getAllByText('com_ui_cancelled').length).toBeGreaterThan(0);
      expect(report(data)).toContain(`com_ui_mcp_servers`);
      expect(report(data)).toContain(`${P}status_failed`);
    });

    it("marks pwc_tars's own switch as failed too", () => {
      const failed = turn({ source: 'native', rows: settled('web_search', false, 'timeout') });
      const webSearch = resolveTarsSwitches(summarizeTrace(failed)).find(
        ({ kind }) => kind === 'webSearch',
      );
      expect(webSearch).toMatchObject({ on: true, use: 'failed' });
    });
  });

  it.each([
    [1, `${P}no_response`],
    [3, `${P}aborted_no_response`],
  ])('explains an empty reply by how the turn ended (status %i)', (status, text) => {
    const data = turn({ message: { status, response: '' } });
    render(<TraceView data={data} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(report(data)).toContain(text);
  });

  it('leaves the citation anchors of the chat out of the reply', () => {
    const response = 'Rain today \\ue202turn0search0. \ue203Bring one\ue204 \ue202turn0search1';
    const data = turn({ message: { response } });
    render(<TraceView data={data} />);
    expect(screen.getByText('Rain today. Bring one')).toBeInTheDocument();
    expect(report(data)).toContain('Rain today. Bring one');
  });

  it('works out no speed from an estimated count', () => {
    const speed = (estimated: boolean) => {
      const { tps, promptTps } = summarizeTrace(
        turn({
          rows: [
            row('turn', {}, { started_at: '2026-12-15T08:08:41.000Z' }),
            row(
              'text',
              { text: 'Hi' },
              { started_at: '2026-12-15T08:08:42.000Z', ended_at: '2026-12-15T08:08:52.000Z' },
            ),
            row('usage', {
              input_tokens: 500,
              output_tokens: 20,
              estimated,
              requested_at: '2026-12-15T08:08:41.000Z',
            }),
          ],
        }),
      );
      return [tps, promptTps];
    };
    expect(speed(false)).toEqual([2, 500]);
    expect(speed(true)).toEqual([null, null]);
  });

  it('puts what went wrong first and what was never used last', () => {
    const data = turn({
      switches: { web_search: true, execute_code: true } as TEphemeralAgent,
      rows: [
        call('bash_tool'),
        row(
          'tool_result',
          { output: 'no' },
          { tool_name: 'x_mcp_tars_a', tool_use_id: 'a', ok: false },
        ),
      ],
    });
    expect(toolsOf(data).tools.map(({ use }) => use)).toEqual(['failed', 'used', 'unused']);
  });

  it.each([
    [3, '.bg-status-warning-subtle', '.bg-alert-error-fill'],
    [2, '.bg-alert-error-fill', '.bg-status-warning-subtle'],
  ])('colors the reason by how the turn ended (status %i)', (status, shown, hidden) => {
    render(<TraceView data={turn({ message: { status, error_message: 'why' } })} />);
    const alert = screen.getByText('why').closest('[role="alert"]');
    expect(alert).toBeInTheDocument();
    expect(alert?.matches(shown)).toBe(true);
    expect(alert?.matches(hidden)).toBe(false);
  });

  it('breaks the tool calls down only when there were any', () => {
    expect(report(turn())).not.toContain(`${P}tool_call_breakdown`);
    expect(report(turn({ rows: [call('web_search')] }))).toContain(`${P}tool_call_breakdown`);
  });

  it.each([
    ['a failed recall', null, 'memory_not_available', 'memory_none'],
    ['a recall with no match', 12, 'memory_none', 'memory_not_available'],
  ])('says once why %s lists no memory', (_, retrieval_ms, shown, hidden) => {
    const text = report(
      turn({
        rows: [row('memory_context', { context_available: false, retrieval_ms, records: [] })],
      }),
    );
    expect(text).toContain(`${P}${shown}`);
    expect(text).not.toContain(`${P}${hidden}`);
  });

  it('sets what is checked character by character in monospace, and translated names not', () => {
    const data = turn({
      rows: [call('tars_knowledge_search'), call('random_number_mcp_tars_lucky')],
      message: { ip_addr: '10.0.0.12' },
    });
    render(<TraceView data={data} />);
    fireEvent.click(screen.getByRole('button', { name: /more_user_info/ }));
    expect(screen.getByText('10.0.0.12')).toHaveClass('font-mono');
    const barLabel = (name: RegExp) => within(screen.getByRole('button', { name })).getByText(name);
    expect(barLabel(/^random_number/)).toHaveClass('font-mono');
    expect(barLabel(/knowledge/i)).not.toHaveClass('font-mono');
  });

  it('formats missing memory scores as a dash and tolerates malformed options or tool outputs', () => {
    const data = turn({
      rows: [
        row('memory_context', {
          context_available: true,
          retrieval_ms: 8,
          records: [
            { memory_type: 'fact', score: null, content: 'prefers tea', created_at: '2026-01-01' },
          ],
        }),
        row('clarification', {
          question: 'Which?',
          options: [null as unknown as { label?: string }, { label: 'A' }],
        }),
        row(
          'tool_result',
          { output: { err: 1 } as unknown as string },
          { tool_name: 'search', tool_use_id: 'c1', ok: false },
        ),
        row(
          'tool_call',
          {},
          { tool_name: 'search', tool_use_id: 'c2', retry_of: 'c1', attempt: 2 },
        ),
      ],
    });
    const text = report(data);
    expect(text).not.toContain('null');
    expect(text).not.toContain('undefined');
    expect(text).toContain(`${P}similarity —`);
    expect(() => render(<TraceView data={data} />)).not.toThrow();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
  });
});

describe('a regenerated reply', () => {
  const regenerated = (rows: TTarsTraceRow[] = [], source = 'librechat') => {
    const data = turn({ rows, source });
    return {
      ...data,
      trace: data.trace.map((entry) =>
        entry.event_type === 'request_raw'
          ? { ...entry, payload: { payload: { is_regenerate: true } } }
          : entry,
      ),
    };
  };
  const LABEL = 'com_ui_tars_audit_trace_regenerate';
  const ANSWER = 'com_ui_tars_audit_trace_system_response';

  it.each(['librechat', 'tars'])('is marked on the answer, not among the tools (%s)', (source) => {
    const data = regenerated([], source);
    render(<TraceView data={data} />);
    expect(screen.getAllByText(LABEL)).toHaveLength(1);
    expect(screen.getByText(ANSWER).parentElement).toHaveTextContent(LABEL);
    const text = report(data);
    expect(text.split(LABEL)).toHaveLength(2);
    expect(text.indexOf(LABEL)).toBeGreaterThan(text.indexOf(ANSWER));
  });

  it('is not marked when the earlier reply is the one shown', () => {
    const data = regenerated([row('regenerate_not_applied', { status: 2 })]);
    render(<TraceView data={data} />);
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_regenerate_not_applied_banner'),
    ).toBeInTheDocument();
    expect(report(data)).not.toMatch(/trace_regenerate(?!_)/);
  });

  it('is not marked on an ordinary reply', () => {
    render(<TraceView data={turn()} />);
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
  });
});
