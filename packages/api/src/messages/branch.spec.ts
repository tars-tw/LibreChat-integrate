import { EModelEndpoint, encodeEphemeralAgentId } from 'librechat-data-provider';
import type { BranchAuthor } from './branch';
import { resolveBranchAuthor } from './branch';

const reply: BranchAuthor = {
  model: 'gpt-6-luna',
  endpoint: EModelEndpoint.openAI,
  sender: 'GPT-6',
  iconURL: 'https://example.test/spec.png',
};

describe('resolveBranchAuthor', () => {
  it('writes a column of another model as that model, with the label its own reply stores', () => {
    const agentId = encodeEphemeralAgentId({
      endpoint: 'vLLM',
      model: 'Qwen3.6-35B-A3B',
      sender: 'vLLM',
      index: 1,
    });

    expect(resolveBranchAuthor(reply, agentId)).toEqual({
      model: 'Qwen3.6-35B-A3B',
      endpoint: 'vLLM',
      sender: 'vLLM',
      iconURL: undefined,
    });
  });

  it('restores a colon in the model and the sender', () => {
    const agentId = encodeEphemeralAgentId({
      endpoint: EModelEndpoint.anthropic,
      model: 'claude-3:opus',
      sender: 'Team: Claude',
      index: 1,
    });

    expect(resolveBranchAuthor(reply, agentId)).toMatchObject({
      model: 'claude-3:opus',
      endpoint: EModelEndpoint.anthropic,
      sender: 'Team: Claude',
    });
  });

  it('names a column whose id carries no sender the way a reply of that model is named', () => {
    const agentId = encodeEphemeralAgentId({
      endpoint: EModelEndpoint.google,
      model: 'gemini-3.5-flash',
      index: 1,
    });

    expect(resolveBranchAuthor(reply, agentId).sender).toBe('Gemini');
  });

  it("keeps the reply's author for a column of the reply's own model", () => {
    const agentId = encodeEphemeralAgentId({
      endpoint: EModelEndpoint.openAI,
      model: 'gpt-6-luna',
      sender: 'GPT-6',
    });

    expect(resolveBranchAuthor(reply, agentId)).toEqual(reply);
  });

  it("keeps the reply's author for a saved agent's column", () => {
    expect(resolveBranchAuthor(reply, 'agent_abc123____1')).toEqual(reply);
  });

  it("keeps the reply's author when the column id cannot be read", () => {
    expect(resolveBranchAuthor(reply, 'not-an-agent-id')).toEqual(reply);
  });
});
