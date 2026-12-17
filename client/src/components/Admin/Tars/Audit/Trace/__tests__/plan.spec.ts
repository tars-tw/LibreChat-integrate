import { Constants } from 'librechat-data-provider';
import type { TTarsJsonField, TTarsMessageTrace } from 'librechat-data-provider';
import { summarizeTrace } from '../summary';
import { replayPlanOf } from '../plan';

type Fields = { [key: string]: TTarsJsonField };

const row = (event_type: string, payload: Fields, seq: number) => ({
  id: `${event_type}-${seq}`,
  seq,
  event_type,
  payload,
  turn_index: null,
  tool_call_id: null,
  status: null,
  title: null,
  duration_ms: null,
  created_at: null,
});

const trace = ({
  request = {},
  body = {},
  provenance = {},
  ...rest
}: Partial<TTarsMessageTrace> & {
  request?: Fields;
  body?: Fields | null;
  provenance?: Fields;
} = {}): TTarsMessageTrace =>
  ({
    message: {
      id: 'm-1',
      conversation_id: 'c-1',
      model_name: 'qwen',
      query: 'What is 1 + 1?',
      response: '2',
      status: 1,
    },
    user: null,
    trace: [
      row('request', { source: 'librechat', endpoint: 'vLLM', ...request }, 0),
      row('request_raw', body ? { payload: body } : { payload: null, payload_truncated: true }, 1),
      row('provenance', { model_name: 'qwen', ...provenance }, 2),
    ],
    conversation_history: [],
    regenerate_not_applied_count: 0,
    ...rest,
  }) as unknown as TTarsMessageTrace;

const plan = (input?: Parameters<typeof trace>[0]) => replayPlanOf(summarizeTrace(trace(input)));
const switches = { execute_code: true, mcp: ['tars_weather'], mcp_tools: { tars_weather: ['a'] } };
const saved = { endpoint: 'agents', agent_id: 'agent_1' };

describe('replayPlanOf', () => {
  it('carries the question, model and switches of a turn with no saved agent', () => {
    expect(plan({ body: { ephemeral_agent: switches } })).toMatchObject({
      messageId: 'm-1',
      settings: { endpoint: 'vLLM', model: 'qwen' },
      prompt: 'What is 1 + 1?',
      switches,
      servers: [{ id: 'tars_weather' }],
      agentDrift: null,
      leftOut: [],
      hasFiles: false,
    });
  });

  it('carries the skills the user picked, not those applied to every turn', () => {
    const applied_skills = [
      { name: 'summarize', trigger: 'manual' },
      { name: 'house-style', trigger: 'always_apply' },
    ];
    expect(plan({ body: { ephemeral_agent: {} }, provenance: { applied_skills } })?.picks).toEqual({
      quotes: [],
      manualSkills: ['summarize'],
      reasoning: null,
    });
  });

  it('spells out that no MCP server was on', () => {
    expect(plan({ body: { ephemeral_agent: { web_search: true } } })?.switches).toEqual({
      web_search: true,
      mcp: [],
    });
  });

  it.each([
    ['vLLM', 'high', { reasoning_effort: 'high' }],
    ['google', 'high', { thinkingLevel: 'high' }],
    ['anthropic', 'max', { effort: 'max' }],
    ['vLLM', 'default', {}],
  ])('sets the reasoning level of %s at %s', (endpoint, effort, expected) => {
    const settings = plan({
      request: { endpoint },
      body: { ephemeral_agent: {}, reasoning_effort: effort },
    })?.settings;
    expect(settings).toEqual({ endpoint, model: 'qwen', ...expected });
  });

  it('opens a saved agent by id, with the knowledge bases to check and how it has drifted', () => {
    const request = { ...saved, knowledge_base_ids: ['kb1'], knowledge_base_names: ['HR'] };
    expect(plan({ request, body: {} })).toMatchObject({
      settings: saved,
      switches: null,
      knowledgeBases: [{ id: 'kb1', name: 'HR' }],
      agentDrift: 'unknown',
    });
    const agent = (changed_since: boolean) =>
      ({ at_run: true, changed_since, tools: [] }) as unknown as TTarsMessageTrace['agent'];
    expect(plan({ request, body: {}, agent: agent(true) })?.agentDrift).toBe('changed');
    expect(plan({ request, body: {}, agent: agent(false) })?.agentDrift).toBeNull();
  });

  it('keeps the earlier messages, and names what cannot come along', () => {
    const result = plan({
      body: { ephemeral_agent: {} },
      provenance: { data_files: ['a.csv'], temperature: 0.2 },
      conversation_history: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
        { role: 'assistant', content: '' },
      ],
    });
    expect(result?.leftOut).toEqual(['parameters']);
    expect(result?.hasFiles).toBe(true);
    expect(result?.history).toEqual([
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: 'Hello' },
    ]);
  });

  it.each([
    ['a sampling setting', 'openAI', { topP: 0.5 }, ['parameters']],
    ['an output limit', 'vLLM', { max_tokens: 100 }, ['parameters']],
    ['the output limit LibreChat fills in', 'google', { maxOutputTokens: 8192 }, []],
    ['a sampling setting beside it', 'anthropic', { maxTokens: 8192, topK: 5 }, ['parameters']],
    ['only transport settings', 'openAI', { model: 'm', streaming: true }, []],
  ])('looks past temperature for %s', (_, endpoint, model_kwargs, leftOut) => {
    const input = {
      request: { endpoint },
      body: { ephemeral_agent: {} },
      provenance: { model_kwargs },
    };
    expect(plan(input as Parameters<typeof trace>[0])?.leftOut).toEqual(leftOut);
  });

  it('strips the mcp_clear sentinel from both servers and switches.mcp', () => {
    const result = plan({
      body: { ephemeral_agent: { mcp: [Constants.mcp_clear] } },
    });
    expect(result?.servers).toEqual([]);
    expect(result?.switches?.mcp).toEqual([]);
  });

  it('reads a web result whose sources are not a list', () => {
    const input = trace();
    input.trace.push({
      ...row('tool_result', { sources: 'https://a.test' }, 3),
      tool_name: 'web_search',
    } as unknown as TTarsMessageTrace['trace'][number]);
    expect(() => summarizeTrace(input)).not.toThrow();
  });

  it.each([
    ["pwc_tars's own chat", { request: { source: null }, body: { ephemeral_agent: {} } }],
    ['a turn whose switches were not kept', { body: null }],
    ['a deleted agent', { request: saved, body: {}, names: { agent: null } }],
    ['a turn with no endpoint', { request: { endpoint: null }, body: { ephemeral_agent: {} } }],
  ])('offers nothing for %s', (_, input) => {
    expect(plan(input as Parameters<typeof trace>[0])).toBeNull();
  });
});
