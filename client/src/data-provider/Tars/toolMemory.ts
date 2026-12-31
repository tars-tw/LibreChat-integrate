import { dataService, QueryKeys } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TTarsToolMemorySettingsPayload,
  TTarsToolMemorySettingsUpdate,
} from 'librechat-data-provider';
import type { UseMutationOptions, UseQueryOptions } from '@tanstack/react-query';

export const useTarsToolMemorySettingsQuery = (
  options?: UseQueryOptions<TTarsToolMemorySettingsPayload>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsToolMemorySettings],
    queryFn: () => dataService.getTarsToolMemorySettings(),
    refetchOnWindowFocus: false,
    ...options,
  });

export const useUpdateTarsToolMemorySettingsMutation = (
  options?: UseMutationOptions<
    TTarsToolMemorySettingsPayload,
    unknown,
    TTarsToolMemorySettingsUpdate
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TTarsToolMemorySettingsUpdate) =>
      dataService.updateTarsToolMemorySettings(payload),
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.setQueryData([QueryKeys.tarsToolMemorySettings], data);
      queryClient.invalidateQueries([QueryKeys.tarsSysConfigs]);
      options?.onSuccess?.(data, variables, context);
    },
  });
};
