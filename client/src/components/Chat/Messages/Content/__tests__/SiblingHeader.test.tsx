import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import type { TEndpointsConfig } from 'librechat-data-provider';
import SiblingHeader from '../SiblingHeader';

const mockEndpointsQuery = jest.fn();
const mockColumnHeader = jest.fn();

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => mockEndpointsQuery(),
  useBranchMessageMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('@librechat/chat/components', () => ({
  ...jest.requireActual('@librechat/chat/components'),
  ColumnHeader: (props: { label?: { name: string; note?: string }; useBranch?: unknown }) => {
    mockColumnHeader(props);
    return null;
  },
}));

const endpointsConfig = {
  vLLM: { modelDisplayLabel: 'vLLM' },
  Ollama: { modelDisplayLabel: 'Local AI' },
} as unknown as TEndpointsConfig;

/** The label the host hands the chat package's header for a column. */
const labelOf = (agentId: string) => {
  mockColumnHeader.mockClear();
  const { unmount } = render(
    <SiblingHeader agentId={agentId} messageId="m1" isSubmitting={false} />,
  );
  unmount();
  return mockColumnHeader.mock.calls[0][0].label;
};

describe('SiblingHeader', () => {
  beforeEach(() => {
    mockEndpointsQuery.mockReturnValue({ data: endpointsConfig });
  });

  it('tells two models of one labeled endpoint apart', () => {
    expect(labelOf('vLLM__Qwen3.6-35B-A3B___vLLM')).toEqual({
      name: 'Qwen3.6-35B-A3B',
      note: 'vLLM',
    });
    expect(labelOf('vLLM__gemma-4-31B___vLLM____1')).toEqual({ name: 'gemma-4-31B', note: 'vLLM' });
    expect(labelOf('Ollama__llama3___Local AI')).toEqual({ name: 'llama3', note: 'Local AI' });
  });

  it('still names the model while the endpoints config is not loaded', () => {
    mockEndpointsQuery.mockReturnValue({ data: undefined });
    expect(labelOf('vLLM__gemma-4-31B___vLLM')).toEqual({ name: 'gemma-4-31B', note: 'vLLM' });
    expect(labelOf('Ollama__llama3___Local AI')).toBeUndefined();
  });

  it('leaves a custom name, an unlabeled model and a saved agent to the package', () => {
    expect(labelOf('vLLM__gemma-4-31B___My Bot')).toBeUndefined();
    expect(labelOf('google__gemini-3.6-flash')).toBeUndefined();
    expect(labelOf('agent_1____1')).toBeUndefined();
    expect(labelOf('')).toBeUndefined();
  });

  it("hands the package's header this app's branch hook", () => {
    labelOf('agent_1');
    expect(typeof mockColumnHeader.mock.calls[0][0].useBranch).toBe('function');
  });
});
