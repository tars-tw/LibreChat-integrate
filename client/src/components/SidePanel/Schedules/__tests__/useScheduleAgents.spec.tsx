import { Provider } from 'jotai';
import { renderHook } from '@testing-library/react';
import { LocalStorageKeys } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { TAgentOwnershipFilter } from '~/store/ownership';
import useScheduleAgents from '../useScheduleAgents';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

const AGENTS = [
  { id: 'agent_langflow_flow', name: 'Workflow · Starter Project', tars_ownership: 'other' },
  { id: 'agent-shared', name: 'Shared', tars_ownership: 'shared', tars_author_name: 'Aaron' },
  { id: 'agent-mine', name: 'Mine', tars_ownership: 'mine' },
  { id: 'agent-other', name: 'Other', tars_ownership: 'other', tars_author_name: 'Gigi' },
  { id: 'agent_langflow_mine', name: 'Workflow · GP-SA09', tars_ownership: 'mine' },
] as const;

const wrapper = ({ children }: { children: ReactNode }) => <Provider>{children}</Provider>;

const renderAgents = (
  filter: TAgentOwnershipFilter,
  ids: { selectedId: string; savedId?: string } = { selectedId: '' },
) => {
  localStorage.setItem(
    `${LocalStorageKeys.TARS_AGENT_OWNERSHIP_FILTER_}user-1`,
    JSON.stringify(filter),
  );
  return renderHook(() => useScheduleAgents([...AGENTS], ids), { wrapper }).result.current;
};

const valuesOf = (items: { value?: string | number | null }[]) => items.map((item) => item.value);

describe('useScheduleAgents', () => {
  afterEach(() => localStorage.clear());

  it('lists Agent Builder agents only, mine then shared then others', () => {
    const { items, listProps } = renderAgents('all');

    expect(valuesOf(items)).toEqual(['agent-mine', 'agent-shared', 'agent-other']);
    expect(items.map((item) => listProps.sectionOf(item))).toEqual(['mine', 'shared', 'other']);
  });

  it('applies the remembered ownership filter', () => {
    expect(valuesOf(renderAgents('mine').items)).toEqual(['agent-mine']);
    expect(valuesOf(renderAgents('shared').items)).toEqual(['agent-shared']);
  });

  it('gives agents of other people the taller owner-line row', () => {
    const { items, listProps } = renderAgents('all');

    expect(items.map((item) => listProps.optionHeightOf(item))).toEqual([40, 52, 52]);
  });

  it('keeps the Workflow agent a schedule already runs, and only that one', () => {
    const { items } = renderAgents('mine', {
      selectedId: 'agent_langflow_flow',
      savedId: 'agent_langflow_flow',
    });

    expect(valuesOf(items)).toEqual(['agent-mine', 'agent_langflow_flow']);
  });

  it('keeps the saved agent listed after another one is picked', () => {
    const { items } = renderAgents('mine', {
      selectedId: 'agent-shared',
      savedId: 'agent_langflow_flow',
    });

    expect(valuesOf(items)).toEqual(['agent-mine', 'agent-shared', 'agent_langflow_flow']);
  });
});
