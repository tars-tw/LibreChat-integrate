import { renderHook } from '@testing-library/react';
import type { Agent } from 'librechat-data-provider';
import { useSelectableAgents } from '../AgentList';

const agent = (id: string, runtime?: Agent['runtime'], name = id) => ({ id, name, runtime });
const mockAgents = {
  self: agent('self'),
  local: agent('local'),
  other_local: agent('other_local'),
  module: agent('module', 'other'),
  remote: agent('remote', 'a2a'),
  agent_langflow_flow1: agent('agent_langflow_flow1', undefined, 'Workflow · Starter Project'),
};

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
jest.mock('~/Providers', () => ({ useAgentsMapContext: () => mockAgents }));
jest.mock('~/components/Share/MessageIcon', () => ({
  __esModule: true,
  default: () => null,
}));

const select = (options: { a2a?: boolean; exclude?: string[] } = {}) =>
  renderHook(() => useSelectableAgents({ currentAgentId: 'self', ...options })).result.current;

const idsOf = (selection: ReturnType<typeof select>) => selection.options.map(({ value }) => value);

describe('useSelectableAgents', () => {
  it('offers a remote A2A agent only where it can take part, and no other runtime', () => {
    expect(idsOf(select())).toEqual(['local', 'other_local']);
    expect(idsOf(select({ a2a: true }))).toEqual(['local', 'other_local', 'remote']);
    expect(select().getAgent('module')).toBe(mockAgents.module);
  });

  it('leaves out itself, excluded ids and Workflow agents', () => {
    expect(idsOf(select({ exclude: ['other_local'] }))).toEqual(['local']);
  });

  it('still resolves a Workflow agent picked before, so its row keeps its name', () => {
    expect(select().getAgent('agent_langflow_flow1')?.name).toBe('Workflow · Starter Project');
  });
});
