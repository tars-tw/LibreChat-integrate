import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { StartModel } from '~/utils/startModel';
import { useGetEndpointsQuery, useGetStartupConfig, useTarsModelsQuery } from '~/data-provider';
import { getStartEndpoints, readStartModel } from '~/utils/startModel';
import { useModelCatalog } from '~/data-provider/Endpoints/models';
import { mapEndpoints } from '~/utils/endpoints';

const NO_ENDPOINTS: string[] = [];
const IDLE: StartModel = { state: 'none' };

/**
 * The model a new chat starts on (see `StartModel`), re-read as the lists behind it arrive.
 * With a default set, the endpoints' models load right away instead of on browser idle, since
 * the chat cannot start before one of them turns out to serve it. `offered` replaces the
 * endpoints of the chat's picker.
 */
export default function useStartModel(enabled: boolean, offered?: string[]): StartModel {
  const queryClient = useQueryClient();
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { data: tarsModels } = useTarsModelsQuery({ enabled });
  const searches = enabled && !!tarsModels?.defaultModel;
  /** Only what the server enabled has a list to load; waiting on any other would never end. */
  const own = useMemo(
    () =>
      offered && endpointsConfig
        ? mapEndpoints(endpointsConfig).filter((endpoint) => offered.includes(endpoint))
        : undefined,
    [offered, endpointsConfig],
  );
  const endpoints = useMemo(
    () => (searches ? (own ?? getStartEndpoints(endpointsConfig, startupConfig)) : NO_ENDPOINTS),
    [searches, own, endpointsConfig, startupConfig],
  );
  /** Observed for the re-render each arriving list brings; `readStartModel` reads the cache. */
  useModelCatalog(undefined, { eager: true, endpoints });
  return enabled ? readStartModel(queryClient, endpointsConfig, startupConfig, own) : IDLE;
}
