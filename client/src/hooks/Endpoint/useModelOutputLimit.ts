import { Providers, resolveModelCatalogKey } from 'librechat-data-provider';
import type { TEndpointsConfig } from 'librechat-data-provider';
import { useTokenConfigQuery } from '~/data-provider';

/**
 * The output limit the server resolved for the selected model (`TModelTokenomics.maxOutput`),
 * for `applyModelOutputLimit`. Undefined while it is unknown or when the server lists none,
 * and the parameters panel then keeps the endpoint's own range.
 */
export function useModelOutputLimit(
  endpointsConfig: TEndpointsConfig | undefined,
  endpoint: string,
  model: string,
): number | undefined {
  const catalogKey =
    endpoint === Providers.VERTEXAI ? endpoint : resolveModelCatalogKey(endpoint, endpointsConfig);
  const { data } = useTokenConfigQuery({ enabled: !!catalogKey && !!model }, catalogKey);
  return data?.[catalogKey]?.[model]?.maxOutput;
}
