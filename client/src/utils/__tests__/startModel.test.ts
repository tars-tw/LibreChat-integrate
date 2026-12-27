import { QueryClient } from '@tanstack/react-query';
import { QueryKeys, EModelEndpoint } from 'librechat-data-provider';
import type {
  TStartupConfig,
  TEndpointsConfig,
  TTarsModelsResponse,
} from 'librechat-data-provider';
import { findStartModel, readStartModel, getStartEndpoints } from '../startModel';

const endpointsConfig = {
  [EModelEndpoint.agents]: { order: 0 },
  [EModelEndpoint.anthropic]: { order: 1, userProvide: false },
  [EModelEndpoint.openAI]: { order: 2, userProvide: false },
  [EModelEndpoint.google]: { order: 3, userProvide: true },
  vLLM: { order: 4, type: EModelEndpoint.custom },
} as unknown as TEndpointsConfig;
const startupConfig = { tarsAuth: true } as TStartupConfig;

const catalogs: Record<string, string[] | undefined> = {
  openAI: ['gpt-5.4-mini', 'gpt-6', 'gpt-legacy'],
  anthropic: ['claude-sonnet-4-6'],
  vLLM: ['Qwen3.6-35B-A3B'],
};
const tarsModels: TTarsModelsResponse = {
  models: ['gpt-5.4-mini', 'gpt-6', 'claude-sonnet-4-6', 'Qwen3.6-35B-A3B'],
  labels: {},
  defaultModel: 'Qwen3.6-35B-A3B',
};
const endpoints = ['openAI', 'anthropic', 'vLLM'];

const find = (
  models: Partial<TTarsModelsResponse> = {},
  lists: Record<string, string[] | undefined> = {},
) =>
  findStartModel({
    tarsModels: { ...tarsModels, ...models },
    endpoints,
    getModels: (endpoint) => ({ ...catalogs, ...lists })[endpoint],
  });

describe('getStartEndpoints', () => {
  it("follows the picker's order, leaving out agents and a provider without a key", () => {
    expect(getStartEndpoints(endpointsConfig, startupConfig)).toEqual(endpoints);
  });

  it('keeps to the endpoints the deployment added to the menu', () => {
    const modelSpecs = { addedEndpoints: ['vLLM'] };
    expect(
      getStartEndpoints(endpointsConfig, { ...startupConfig, modelSpecs } as TStartupConfig),
    ).toEqual(['vLLM']);
  });
});

describe('findStartModel', () => {
  it('names the endpoint that serves the default model, whatever the case', () => {
    expect(find({ defaultModel: 'qwen3.6-35b-a3b' })).toEqual({
      state: 'found',
      endpoint: 'vLLM',
      model: 'Qwen3.6-35B-A3B',
    });
  });

  it('leaves the chat alone while no default is set', () => {
    expect(find({ defaultModel: undefined }, { openAI: undefined })).toEqual({ state: 'none' });
  });

  it('does not wait for the other lists once one holds the default', () => {
    expect(find({}, { openAI: undefined })).toMatchObject({ state: 'found', endpoint: 'vLLM' });
  });

  it('waits while a list that may hold it is loading', () => {
    expect(find({}, { vLLM: undefined })).toEqual({ state: 'pending' });
  });

  it('takes the first model the picker lists when no endpoint serves the default', () => {
    expect(find({}, { vLLM: [] })).toEqual({ state: 'found', endpoint: 'openAI', model: 'gpt-6' });
  });

  it('orders that first model by the name on screen, as the picker does', () => {
    expect(find({ labels: { 'gpt-5.4-mini': 'z 快速' } }, { vLLM: [] })).toMatchObject({
      model: 'gpt-5.4-mini',
    });
  });

  it('starts nowhere in particular when nothing is on offer', () => {
    expect(find({}, { openAI: ['gpt-legacy'], anthropic: [], vLLM: [] })).toEqual({
      state: 'none',
    });
  });
});

describe('readStartModel', () => {
  const read = (seed: (client: QueryClient) => void, startup = startupConfig) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    seed(client);
    return readStartModel(client, endpointsConfig, startup);
  };
  const seedAll = (client: QueryClient) => {
    client.setQueryData([QueryKeys.tarsModels], tarsModels);
    for (const endpoint of endpoints) {
      client.setQueryData([QueryKeys.models, endpoint], { [endpoint]: catalogs[endpoint] });
    }
  };

  it('answers from the lists already fetched', () => {
    expect(read(seedAll)).toMatchObject({ state: 'found', endpoint: 'vLLM' });
  });

  it('is pending before the whitelist, or the models of an endpoint, have arrived', () => {
    expect(read(() => undefined)).toEqual({ state: 'pending' });
    expect(read((client) => client.setQueryData([QueryKeys.tarsModels], tarsModels))).toEqual({
      state: 'pending',
    });
  });

  it('gives up on a whitelist that failed to load', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await client.prefetchQuery([QueryKeys.tarsModels], () => Promise.reject(new Error('down')));
    expect(readStartModel(client, endpointsConfig, startupConfig)).toEqual({ state: 'none' });
  });

  it('counts an endpoint whose models failed to load as serving none', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData([QueryKeys.tarsModels], tarsModels);
    client.setQueryData([QueryKeys.models, 'openAI'], { openAI: catalogs.openAI });
    client.setQueryData([QueryKeys.models, 'anthropic'], { anthropic: catalogs.anthropic });
    await client.prefetchQuery([QueryKeys.models, 'vLLM'], () => Promise.reject(new Error('down')));
    expect(readStartModel(client, endpointsConfig, startupConfig)).toMatchObject({
      endpoint: 'openAI',
      model: 'gpt-6',
    });
  });

  it('looks only at the endpoints a form of its own offers, in their order', () => {
    const client = new QueryClient();
    seedAll(client);
    const readOffered = (offered: string[]) =>
      readStartModel(client, endpointsConfig, startupConfig, offered);
    expect(readOffered(['anthropic', 'vLLM'])).toMatchObject({ endpoint: 'vLLM' });
    expect(readOffered(['anthropic', 'openAI'])).toMatchObject({ endpoint: 'anthropic' });
  });

  it('does nothing without TARS', () => {
    expect(read(seedAll, {} as TStartupConfig)).toEqual({ state: 'none' });
  });
});
