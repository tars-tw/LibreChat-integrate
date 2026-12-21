import { Constants, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { MentionOption } from '~/common';
import { savedAgentOf, keepsSavedAgent, mentionAgentId } from './switching';

/** A custom endpoint, named in librechat.yaml rather than in `EModelEndpoint`. */
const vLLM = 'vLLM' as EModelEndpoint;
const general = {
  endpoint: vLLM,
  agent_id: Constants.EPHEMERAL_AGENT_ID,
} as Pick<TConversation, 'endpoint' | 'agent_id'>;
const onAgent = (agent_id: string) =>
  ({ endpoint: EModelEndpoint.agents, agent_id }) as Pick<TConversation, 'endpoint' | 'agent_id'>;

describe('savedAgentOf', () => {
  it('names a saved agent on the agents endpoint', () => {
    expect(savedAgentOf(EModelEndpoint.agents, 'agent_a')).toBe('agent_a');
  });

  it('names none for a model chat, an ephemeral agent or a missing id', () => {
    expect(savedAgentOf('vLLM', 'agent_a')).toBeNull();
    expect(savedAgentOf(EModelEndpoint.agents, Constants.EPHEMERAL_AGENT_ID)).toBeNull();
    expect(savedAgentOf(EModelEndpoint.agents, '')).toBeNull();
    expect(savedAgentOf(EModelEndpoint.agents, undefined)).toBeNull();
    expect(savedAgentOf(undefined, 'agent_a')).toBeNull();
  });
});

describe('keepsSavedAgent', () => {
  it('keeps the conversation while 通用腦 changes model or endpoint', () => {
    expect(keepsSavedAgent(general, 'vLLM')).toBe(true);
    expect(keepsSavedAgent(general, EModelEndpoint.openAI)).toBe(true);
  });

  it('keeps it when the same agent is picked again', () => {
    expect(keepsSavedAgent(onAgent('agent_a'), EModelEndpoint.agents, 'agent_a')).toBe(true);
  });

  it('leaves it for an agent picked on 通用腦', () => {
    expect(keepsSavedAgent(general, EModelEndpoint.agents, 'agent_a')).toBe(false);
  });

  it('leaves it for a model picked on an agent', () => {
    expect(keepsSavedAgent(onAgent('agent_a'), 'vLLM')).toBe(false);
  });

  it('leaves it for another agent', () => {
    expect(keepsSavedAgent(onAgent('agent_a'), EModelEndpoint.agents, 'agent_b')).toBe(false);
  });

  it("reads the conversation's own agent when the agents endpoint is picked without one", () => {
    expect(keepsSavedAgent(onAgent('agent_a'), EModelEndpoint.agents)).toBe(true);
    expect(keepsSavedAgent(general, EModelEndpoint.agents)).toBe(true);
  });

  it('treats a new chat with nothing picked as a model chat', () => {
    expect(keepsSavedAgent(null, 'vLLM')).toBe(true);
    expect(keepsSavedAgent(null, EModelEndpoint.agents, 'agent_a')).toBe(false);
  });
});

describe('mentionAgentId', () => {
  const option = (type: string, value: string) => ({ type, value, label: value }) as MentionOption;

  it('reads the agent of an agent mention only', () => {
    expect(mentionAgentId(option(EModelEndpoint.agents, 'agent_a'))).toBe('agent_a');
    expect(mentionAgentId(option('model', 'gpt-5.4-mini'))).toBeUndefined();
    expect(mentionAgentId(option('endpoint', EModelEndpoint.agents))).toBeUndefined();
  });
});
