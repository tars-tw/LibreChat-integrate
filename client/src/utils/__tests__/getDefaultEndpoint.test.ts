import { LocalStorageKeys } from 'librechat-data-provider';
import type { TEndpointsConfig } from 'librechat-data-provider';
import getDefaultEndpoint from '../getDefaultEndpoint';

const endpointsConfig = {
  agents: { order: 1 },
  assistants: { order: 2 },
  google: { order: 5 },
  vLLM: { order: 9999, type: 'custom' },
} as unknown as TEndpointsConfig;

const storeSetup = (setup: object) =>
  localStorage.setItem(`${LocalStorageKeys.LAST_CONVO_SETUP}_0`, JSON.stringify(setup));

describe('getDefaultEndpoint', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('falls back to the first endpoint in order', () => {
    expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig })).toBe('agents');
  });

  it('falls back to the first model endpoint for a TARS new chat', () => {
    expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig, forgetSavedAgent: true })).toBe(
      'google',
    );
  });

  it('does not return to the last saved agent for a TARS new chat', () => {
    storeSetup({ endpoint: 'agents', agent_id: 'agent_langflow_workflow_1' });

    expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig })).toBe('agents');
    expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig, forgetSavedAgent: true })).toBe(
      'google',
    );
  });

  it('keeps the model endpoint a TARS user last chatted with', () => {
    storeSetup({ endpoint: 'vLLM', model: 'gemma' });

    expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig, forgetSavedAgent: true })).toBe(
      'vLLM',
    );
  });
});
