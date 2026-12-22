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

  describe('when providers have no key', () => {
    const azureOnly = {
      agents: { order: 1 },
      openAI: { order: 2, userProvide: true },
      google: { order: 5, userProvide: true },
      Azure: { order: 9999, type: 'custom' },
    } as unknown as TEndpointsConfig;

    it('starts a TARS new chat on the first provider that has one', () => {
      expect(
        getDefaultEndpoint({ convoSetup: {}, endpointsConfig: azureOnly, forgetSavedAgent: true }),
      ).toBe('Azure');
    });

    it('does not return to a last used provider whose key is gone', () => {
      storeSetup({ endpoint: 'openAI', model: 'gpt-5.4-mini' });

      expect(
        getDefaultEndpoint({ convoSetup: {}, endpointsConfig: azureOnly, forgetSavedAgent: true }),
      ).toBe('Azure');
      expect(getDefaultEndpoint({ convoSetup: {}, endpointsConfig: azureOnly })).toBe('openAI');
    });

    it('keeps the first model endpoint when none has a key', () => {
      const { Azure: _azure, ...keyless } = azureOnly as Record<string, object>;

      expect(
        getDefaultEndpoint({
          convoSetup: {},
          endpointsConfig: keyless as unknown as TEndpointsConfig,
          forgetSavedAgent: true,
        }),
      ).toBe('openAI');
    });
  });
});
