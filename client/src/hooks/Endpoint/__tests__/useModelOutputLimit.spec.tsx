import { renderHook } from '@testing-library/react';
import type { TEndpointsConfig, TTokenConfigMap } from 'librechat-data-provider';
import { useModelOutputLimit } from '../useModelOutputLimit';

/** `undefined` is a query that is loading or failed: both leave the hook without data. */
let mockTokenConfig: TTokenConfigMap | undefined;
const mockQuery = jest.fn();
jest.mock('~/data-provider', () => ({
  useTokenConfigQuery: (config: { enabled?: boolean }, endpoint: string) => {
    mockQuery(config, endpoint);
    return { data: config?.enabled === false ? undefined : mockTokenConfig };
  },
}));

const endpointsConfig = {
  openAI: { order: 0 },
  vLLM: { order: 1, type: 'custom' },
} as TEndpointsConfig;

beforeEach(() => {
  mockTokenConfig = undefined;
  mockQuery.mockClear();
});

describe('useModelOutputLimit', () => {
  it("gives the model's limit from its endpoint's token config", () => {
    mockTokenConfig = {
      openAI: { 'gpt-4.1-mini': { context: 1047576, maxOutput: 32768 }, 'gpt-5.4': {} },
    };
    const listed = renderHook(() => useModelOutputLimit(endpointsConfig, 'openAI', 'gpt-4.1-mini'));
    expect(listed.result.current).toBe(32768);
    expect(mockQuery).toHaveBeenLastCalledWith({ enabled: true }, 'openAI');
    const unlisted = renderHook(() => useModelOutputLimit(endpointsConfig, 'openAI', 'gpt-5.4'));
    expect(unlisted.result.current).toBeUndefined();
  });

  it('gives none while the token config is unknown', () => {
    const { result } = renderHook(() => useModelOutputLimit(endpointsConfig, 'openAI', 'gpt-5.4'));
    expect(result.current).toBeUndefined();
  });

  it('asks nothing before a model is chosen', () => {
    mockTokenConfig = { openAI: { '': { maxOutput: 1 } } };
    const { result } = renderHook(() => useModelOutputLimit(endpointsConfig, 'openAI', ''));
    expect(result.current).toBeUndefined();
    expect(mockQuery).toHaveBeenLastCalledWith({ enabled: false }, 'openAI');
  });
});
