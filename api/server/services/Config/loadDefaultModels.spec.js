jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  withTarsVertexModels: jest.fn(jest.requireActual('@librechat/api').withTarsVertexModels),
  getAnthropicModels: jest.fn(),
  getAppConfigOptionsFromUser: jest.fn(),
  getBedrockModels: jest.fn(),
  getGoogleModels: jest.fn(),
  getOpenAIModels: jest.fn(),
  mergeHeaders: jest.fn(),
}));
jest.mock('./app');
jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn() },
}));

const { logger } = require('@librechat/data-schemas');
const { EModelEndpoint, Providers } = require('librechat-data-provider');
const {
  fetchModels,
  getAnthropicModels,
  getBedrockModels,
  getGoogleModels,
  getOpenAIModels,
  withTarsVertexModels,
} = require('@librechat/api');
const loadDefaultModels = require('./loadDefaultModels');

describe('loadDefaultModels', () => {
  const request = { config: {}, user: { id: 'user-1' } };

  beforeEach(() => {
    jest.clearAllMocks();
    getOpenAIModels.mockResolvedValue(['gpt-5']);
    getAnthropicModels.mockResolvedValue(['claude-sonnet']);
    getBedrockModels.mockReturnValue(['amazon.nova-pro-v1:0']);
    getGoogleModels.mockResolvedValue(['gemini-3.7-flash']);
  });

  it('returns the Google catalog once under its configured endpoint', async () => {
    const models = await loadDefaultModels(request);

    expect(models).toEqual(
      expect.objectContaining({
        [EModelEndpoint.openAI]: ['gpt-5'],
        [EModelEndpoint.google]: ['gemini-3.7-flash'],
        [EModelEndpoint.anthropic]: ['claude-sonnet'],
        [EModelEndpoint.bedrock]: ['amazon.nova-pro-v1:0'],
      }),
    );
    expect(models[Providers.VERTEXAI]).toBeUndefined();
    expect(getGoogleModels).toHaveBeenCalledTimes(1);
  });

  it('adds the Vertex models to the Google list', async () => {
    await loadDefaultModels(request);

    expect(withTarsVertexModels).toHaveBeenCalledWith(['gemini-3.7-flash']);
  });

  it('forwards endpoints.google.baseURL to getGoogleModels as reverseProxyUrl', async () => {
    const config = {
      endpoints: {
        [EModelEndpoint.google]: {
          fetch: true,
          baseURL: 'https://yaml-google-proxy.example.test',
        },
      },
    };
    await loadDefaultModels({ ...request, config });

    expect(getGoogleModels).toHaveBeenCalledWith(
      expect.objectContaining({
        fetch: true,
        reverseProxyUrl: 'https://yaml-google-proxy.example.test',
      }),
    );
  });

  it('keeps the configured Google catalog empty when its model source fails', async () => {
    const error = new Error('Google models unavailable');
    getGoogleModels.mockRejectedValue(error);

    const models = await loadDefaultModels(request);

    expect(models[EModelEndpoint.google]).toEqual([]);
    expect(models[Providers.VERTEXAI]).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Error getting Google models:', error);
  });
});
