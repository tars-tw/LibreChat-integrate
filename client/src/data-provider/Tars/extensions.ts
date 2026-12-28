import { dataService, QueryKeys } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFileExtensionList, TSaveFileExtensionsRequest } from 'librechat-data-provider';
import type { UseMutationOptions, UseQueryOptions } from '@tanstack/react-query';

export const useTarsFileExtensionsQuery = (options?: UseQueryOptions<TFileExtensionList>) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileExtensions],
    queryFn: () => dataService.getTarsFileExtensions(),
    refetchOnWindowFocus: false,
    ...options,
  });

/** Both writes answer with the whole list; the upload checks of this tab read the file config. */
function useExtensionsMutation<TVariables>(
  mutationFn: (variables: TVariables) => Promise<TFileExtensionList>,
  options?: UseMutationOptions<TFileExtensionList, unknown, TVariables>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.setQueryData([QueryKeys.tarsFileExtensions], data);
      queryClient.invalidateQueries([QueryKeys.fileConfig]);
      options?.onSuccess?.(data, variables, context);
    },
  });
}

export const useSaveTarsFileExtensionsMutation = (
  options?: UseMutationOptions<TFileExtensionList, unknown, TSaveFileExtensionsRequest>,
) => useExtensionsMutation(dataService.saveTarsFileExtensions, options);

export const useDeleteTarsFileExtensionMutation = (
  options?: UseMutationOptions<TFileExtensionList, unknown, string>,
) => useExtensionsMutation(dataService.deleteTarsFileExtension, options);
