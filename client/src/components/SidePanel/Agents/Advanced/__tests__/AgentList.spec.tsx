import { renderHook } from '@testing-library/react';
import type { Agent, TAgentsMap } from 'librechat-data-provider';
import { useSelectableAgents } from '../AgentList';

const agent = (id: string, name: string) => ({ id, name }) as Agent;

const mockAgentsMap: TAgentsMap = {
  agent_self: agent('agent_self', 'Self'),
  agent_hr: agent('agent_hr', 'HR'),
  agent_ftp: agent('agent_ftp', 'FTP'),
  agent_langflow_flow1: agent('agent_langflow_flow1', 'Workflow · Starter Project'),
};

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
jest.mock('~/Providers', () => ({ useAgentsMapContext: () => mockAgentsMap }));
jest.mock('~/components/Share/MessageIcon', () => ({
  __esModule: true,
  default: () => null,
}));

describe('useSelectableAgents', () => {
  it('offers Agent Builder agents only, leaving out itself, excluded ids and Workflow agents', () => {
    const { result } = renderHook(() =>
      useSelectableAgents({ currentAgentId: 'agent_self', exclude: ['agent_ftp'] }),
    );

    expect(result.current.options.map((option) => option.value)).toEqual(['agent_hr']);
  });

  it('still resolves a Workflow agent picked before, so its row keeps its name', () => {
    const { result } = renderHook(() => useSelectableAgents({ currentAgentId: 'agent_self' }));

    expect(result.current.getAgent('agent_langflow_flow1')?.name).toBe(
      'Workflow · Starter Project',
    );
  });
});
