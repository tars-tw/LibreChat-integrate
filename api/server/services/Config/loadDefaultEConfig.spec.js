const mockGetEnabledEndpoints = jest.fn();
const mockLoadAsyncEndpoints = jest.fn();

function mockOptionalModule(moduleName, factory) {
  try {
    require.resolve(moduleName);
    jest.doMock(moduleName, factory);
  } catch {
    jest.doMock(moduleName, factory, { virtual: true });
  }
}

function mockDependencies() {
  mockOptionalModule('librechat-data-provider', () => ({
    ...jest.requireActual('librechat-data-provider'),
    getEnabledEndpoints: mockGetEnabledEndpoints,
  }));

  jest.doMock('./loadAsyncEndpoints', () => mockLoadAsyncEndpoints);

  jest.doMock('./EndpointService', () => ({
    config: {
      agents: { userProvide: false },
      anthropic: false,
      azureOpenAI: false,
      bedrock: false,
      openAI: { userProvide: false },
    },
  }));
}

describe('loadDefaultEndpointsConfig', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    mockDependencies();
  });

  it('does not probe async Google credentials when Google is excluded from enabled endpoints', async () => {
    mockGetEnabledEndpoints.mockReturnValue(['openAI']);
    const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

    const result = await loadDefaultEndpointsConfig();

    expect(mockLoadAsyncEndpoints).not.toHaveBeenCalled();
    expect(result).toEqual({
      openAI: { userProvide: false, order: 0 },
    });
  });

  it('loads async Google credentials when Google is enabled', async () => {
    mockGetEnabledEndpoints.mockReturnValue(['google']);
    mockLoadAsyncEndpoints.mockResolvedValue({ google: { userProvide: false } });
    const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

    const result = await loadDefaultEndpointsConfig();

    expect(mockLoadAsyncEndpoints).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      google: { userProvide: false, order: 0 },
    });
  });
  it.each(['openAI', 'vertexai', 'CustomGoogle'])('does not probe Google for %s', async (name) => {
    mockGetEnabledEndpoints.mockReturnValue(['google', 'openAI', 'custom']);
    const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

    const result = await loadDefaultEndpointsConfig({}, name);

    expect(mockLoadAsyncEndpoints).not.toHaveBeenCalled();
    expect(result).toEqual(name === 'openAI' ? { openAI: { userProvide: false, order: 1 } } : {});
  });

  it('retains the Google availability and user-provided credential result when selected', async () => {
    mockGetEnabledEndpoints.mockReturnValue(['openAI', 'google']);
    mockLoadAsyncEndpoints.mockResolvedValue({ google: { userProvide: true } });
    const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

    expect(await loadDefaultEndpointsConfig({}, 'google')).toEqual({
      google: { userProvide: true, order: 1 },
    });
    mockLoadAsyncEndpoints.mockResolvedValue({ google: false });
    expect(await loadDefaultEndpointsConfig({}, 'google')).toEqual({});
    expect(mockLoadAsyncEndpoints).toHaveBeenCalledTimes(2);
  });

  describe('with pwc_tars configured', () => {
    const tarsAuthUrl = process.env.TARS_AUTH_URL;

    beforeEach(() => {
      process.env.TARS_AUTH_URL = 'http://tars.test';
    });

    afterAll(() => {
      if (tarsAuthUrl === undefined) {
        delete process.env.TARS_AUTH_URL;
        return;
      }
      process.env.TARS_AUTH_URL = tarsAuthUrl;
    });

    it('turns the gateway endpoints on, asking no user for a key, in their configured order', async () => {
      mockGetEnabledEndpoints.mockReturnValue(['openAI', 'azureOpenAI', 'google', 'anthropic']);
      mockLoadAsyncEndpoints.mockResolvedValue({ google: false });
      const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

      expect(await loadDefaultEndpointsConfig()).toEqual({
        openAI: { userProvide: false, order: 0 },
        google: { userProvide: false, order: 2 },
        anthropic: { userProvide: false, order: 3 },
      });
    });

    it('turns on a gateway endpoint selected by name', async () => {
      mockGetEnabledEndpoints.mockReturnValue(['openAI', 'google', 'anthropic']);
      mockLoadAsyncEndpoints.mockResolvedValue({ google: { userProvide: true } });
      const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');

      expect(await loadDefaultEndpointsConfig({}, 'anthropic')).toEqual({
        anthropic: { userProvide: false, order: 2 },
      });
      expect(await loadDefaultEndpointsConfig({}, 'google')).toEqual({
        google: { userProvide: false, order: 1 },
      });
    });
  });
});
