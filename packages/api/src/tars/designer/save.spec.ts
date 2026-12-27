import type { TEndpointsConfig } from 'librechat-data-provider';
import { toDesignerModels } from './save';

describe('toDesignerModels', () => {
  const modelsConfig = {
    openAI: ['gpt-a'],
    bedrock: ['claude-on-bedrock'],
    vLLM: ['local-a', 'local-b'],
    google: [],
    agents: ['gpt-a'],
  };
  const endpointsConfig = {
    openAI: { order: 0 },
    vLLM: { order: 1 },
    google: { order: 2 },
    agents: { order: 3 },
  } as TEndpointsConfig;

  it('offers only the endpoints that are turned on, have models and can run an agent', () => {
    expect(toDesignerModels(modelsConfig, endpointsConfig)).toEqual({
      openAI: ['gpt-a'],
      vLLM: ['local-a', 'local-b'],
    });
  });

  it('offers nothing while either config cannot be read', () => {
    expect(toDesignerModels(modelsConfig, null)).toEqual({});
    expect(toDesignerModels(undefined, endpointsConfig)).toEqual({});
  });
});
