import {
  QueryKeys,
  EModelEndpoint,
  getEndpointField,
  isAgentsEndpoint,
} from 'librechat-data-provider';
import type {
  TModelsConfig,
  TStartupConfig,
  TEndpointsConfig,
  TTarsModelsResponse,
} from 'librechat-data-provider';
import type { QueryClient } from '@tanstack/react-query';
import { isTarsProviderKeyMissing, mapEndpoints } from './endpoints';
import { compareModelNames } from './models';

/** Providers offered by the model picker, in display order; every custom endpoint follows. */
export const MODEL_ENDPOINT_ORDER: string[] = [
  EModelEndpoint.openAI,
  EModelEndpoint.google,
  EModelEndpoint.anthropic,
];

/**
 * The model a new chat starts on once an admin set a default one (模型管理): `found` names it,
 * `none` leaves the chat to start as it does without a default, and `pending` means the
 * lists that tell the two apart are still loading.
 */
export type StartModel =
  | { state: 'none' }
  | { state: 'pending' }
  | { state: 'found'; endpoint: string; model: string };

const NONE: StartModel = { state: 'none' };
const PENDING: StartModel = { state: 'pending' };

/** The endpoints whose models a TARS new chat can start on, in the model picker's order. */
export function getStartEndpoints(
  endpointsConfig: TEndpointsConfig | undefined,
  startupConfig: TStartupConfig | undefined,
): string[] {
  if (!endpointsConfig) {
    return [];
  }
  const added = startupConfig?.modelSpecs?.addedEndpoints ?? [];
  const offered = mapEndpoints(endpointsConfig).filter(
    (endpoint) =>
      !isAgentsEndpoint(endpoint) &&
      (added.length === 0 || added.includes(endpoint)) &&
      getEndpointField(endpointsConfig, endpoint, 'addressBlocked') !== true &&
      !isTarsProviderKeyMissing(endpointsConfig, endpoint, startupConfig?.tarsAuth),
  );
  return [
    ...MODEL_ENDPOINT_ORDER.filter((endpoint) => offered.includes(endpoint as EModelEndpoint)),
    ...offered.filter(
      (endpoint) => getEndpointField(endpointsConfig, endpoint, 'type') === EModelEndpoint.custom,
    ),
  ];
}

/**
 * Finds the endpoint that serves the default model, since pwc_tars names only the model. When
 * none does, a new chat takes the first model the picker lists instead.
 */
export function findStartModel({
  tarsModels: { defaultModel, models: allowed, labels },
  endpoints,
  getModels,
}: {
  tarsModels: TTarsModelsResponse;
  endpoints: string[];
  /** An endpoint's models; undefined while they load. */
  getModels: (endpoint: string) => string[] | undefined;
}): StartModel {
  if (!defaultModel) {
    return NONE;
  }
  const wanted = defaultModel.toLowerCase();
  const allowedNames = allowed && new Set(allowed.map((name) => name.toLowerCase()));
  const shownName = (model: string) => labels?.[model] ?? model;
  let loading = false;
  let first: StartModel | undefined;
  for (const endpoint of endpoints) {
    const models = getModels(endpoint);
    if (!models) {
      loading = true;
      continue;
    }
    const model = models.find((name) => name.toLowerCase() === wanted);
    if (model) {
      return { state: 'found', endpoint, model };
    }
    const offered = models.filter((name) => allowedNames?.has(name.toLowerCase()) ?? true);
    if (!first && offered.length > 0) {
      offered.sort((a, b) => compareModelNames(shownName(a), shownName(b)));
      first = { state: 'found', endpoint, model: offered[0] };
    }
  }
  return loading ? PENDING : (first ?? NONE);
}

/**
 * The start model as far as the lists already fetched can tell, without waiting for any. A form
 * that offers endpoints of its own, such as the agent builder, passes them in its order.
 */
export function readStartModel(
  queryClient: QueryClient,
  endpointsConfig: TEndpointsConfig | undefined,
  startupConfig: TStartupConfig | undefined,
  endpoints: string[] = getStartEndpoints(endpointsConfig, startupConfig),
): StartModel {
  if (startupConfig?.tarsAuth !== true) {
    return NONE;
  }
  const tarsModels = queryClient.getQueryState<TTarsModelsResponse>([QueryKeys.tarsModels]);
  if (!tarsModels?.data) {
    return tarsModels?.status === 'error' ? NONE : PENDING;
  }
  return findStartModel({
    tarsModels: tarsModels.data,
    endpoints,
    getModels: (endpoint) => {
      const list = queryClient.getQueryState<TModelsConfig>([QueryKeys.models, endpoint]);
      return list?.data || list?.status === 'error' ? (list.data?.[endpoint] ?? []) : undefined;
    },
  });
}
