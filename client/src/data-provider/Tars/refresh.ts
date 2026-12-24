import { useEffect, useRef } from 'react';
import { QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useTarsModelsVersionQuery } from './queries';

/**
 * After a change the lists are read again on each check until one comes this much later:
 * pwc_tars copies the gateway's models once a minute and the user's permitted list is
 * cached for another, so the first read can still miss the new model.
 */
const SETTLE_MS = 3 * 60 * 1000;

/**
 * Re-reads everything the model menus are drawn from. Some of these are unmounted while the
 * change arrives and read with `refetchOnMount: false`, hence `refetchType: 'all'`. The token
 * config is read again on mount by itself, and has entries no one asked for that would fail.
 */
export function refreshModelLists(queryClient: QueryClient): void {
  for (const key of [QueryKeys.models, QueryKeys.endpoints, QueryKeys.tarsModels]) {
    queryClient.invalidateQueries([key], { refetchType: 'all' });
  }
  queryClient.invalidateQueries([QueryKeys.tokenConfig]);
}

/** Shows a model added, changed or removed in LiteLLM on a page that is already open. */
export const useTarsModelRefresh = (isAuthenticated = false): void => {
  const queryClient = useQueryClient();
  const { data, dataUpdatedAt } = useTarsModelsVersionQuery(isAuthenticated);
  const version = data?.version;
  const seen = useRef<string | null>(null);
  const settlesAt = useRef<number | null>(null);

  useEffect(() => {
    if (!version) {
      return;
    }
    if (seen.current != null && seen.current !== version) {
      settlesAt.current = dataUpdatedAt + SETTLE_MS;
    }
    seen.current = version;
    if (settlesAt.current == null) {
      return;
    }
    refreshModelLists(queryClient);
    if (dataUpdatedAt >= settlesAt.current) {
      settlesAt.current = null;
    }
  }, [version, dataUpdatedAt, queryClient]);
};
