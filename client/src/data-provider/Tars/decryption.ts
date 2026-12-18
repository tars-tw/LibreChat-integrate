import { dataService, QueryKeys } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TTarsDecryptPolicy,
  TTarsDecryptHealthResult,
  TTarsDecryptLogPage,
  TTarsDecryptSettings,
  TTarsDecryptSettingsInput,
  TTarsDecryptTestResult,
  TTarsDecryptUserSetting,
  TTarsDecryptUserSettingInput,
  TTarsDecryptVariable,
} from 'librechat-data-provider';
import type { UseMutationOptions, UseQueryOptions } from '@tanstack/react-query';

export const useTarsFileDecryptionConfigQuery = (
  options?: UseQueryOptions<{ data: TTarsDecryptSettings }, unknown, TTarsDecryptSettings>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileDecryption],
    queryFn: () => dataService.getTarsFileDecryptionConfig(),
    select: (res) => res.data,
    refetchOnWindowFocus: false,
    ...options,
  });

export const useSaveTarsFileDecryptionConfigMutation = (
  options?: UseMutationOptions<
    { data: TTarsDecryptSettings; message?: string },
    unknown,
    TTarsDecryptSettingsInput
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TTarsDecryptSettingsInput) =>
      dataService.saveTarsFileDecryptionConfig(payload),
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryption]);
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryptionPolicy]);
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryptionUserSettings]);
      options?.onSuccess?.(data, variables, context);
    },
  });
};

/** The non-secret decryption rules, which tell an encrypted upload from one the browser cannot read. */
export const useTarsFileDecryptionPolicyQuery = (
  options?: UseQueryOptions<{ data: TTarsDecryptPolicy }, unknown, TTarsDecryptPolicy>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileDecryptionPolicy],
    queryFn: () => dataService.getTarsFileDecryptionPolicy(),
    select: (res) => res.data,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    ...options,
  });

export const useTarsFileDecryptionVariablesQuery = (
  options?: UseQueryOptions<{ data: TTarsDecryptVariable[] }, unknown, TTarsDecryptVariable[]>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileDecryptionVariables],
    queryFn: () => dataService.getTarsFileDecryptionVariables(),
    select: (res) => res.data,
    refetchOnWindowFocus: false,
    ...options,
  });

export const useTestTarsFileDecryptionHealthMutation = (
  options?: UseMutationOptions<
    { data: TTarsDecryptHealthResult },
    unknown,
    TTarsDecryptSettingsInput
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TTarsDecryptSettingsInput) =>
      dataService.testTarsFileDecryptionHealth(payload),
    ...options,
    onSettled: (data, error, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryption]);
      options?.onSettled?.(data, error, variables, context);
    },
  });
};

export const useTestTarsFileDecryptionFileMutation = (
  options?: UseMutationOptions<{ data: TTarsDecryptTestResult }, unknown, FormData>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (formData: FormData) => dataService.testTarsFileDecryptionFile(formData),
    ...options,
    onSettled: (data, error, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryption]);
      options?.onSettled?.(data, error, variables, context);
    },
  });
};

export const useTarsFileDecryptionLogsQuery = (
  params: {
    page?: number;
    page_size?: number;
    status?: string;
    source_channel?: string;
    search?: string;
  },
  options?: UseQueryOptions<{ data: TTarsDecryptLogPage }, unknown, TTarsDecryptLogPage>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileDecryptionLogs, params],
    queryFn: () => dataService.getTarsFileDecryptionLogs(params),
    select: (res) => res.data,
    refetchOnWindowFocus: false,
    ...options,
  });

export const useTarsFileDecryptionUserSettingsQuery = (
  options?: UseQueryOptions<{ data: TTarsDecryptUserSetting }, unknown, TTarsDecryptUserSetting>,
) =>
  useQuery({
    queryKey: [QueryKeys.tarsFileDecryptionUserSettings],
    queryFn: () => dataService.getTarsFileDecryptionUserSettings(),
    select: (res) => res.data,
    refetchOnWindowFocus: false,
    ...options,
  });

export const useSaveTarsFileDecryptionUserSettingsMutation = (
  options?: UseMutationOptions<
    { data: TTarsDecryptUserSetting; message?: string },
    unknown,
    TTarsDecryptUserSettingInput
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TTarsDecryptUserSettingInput) =>
      dataService.saveTarsFileDecryptionUserSettings(payload),
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryptionUserSettings]);
      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useClearTarsFileDecryptionUserSettingsMutation = (
  options?: UseMutationOptions<{ data: TTarsDecryptUserSetting; message?: string }, unknown, void>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => dataService.clearTarsFileDecryptionUserSettings(),
    ...options,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileDecryptionUserSettings]);
      options?.onSuccess?.(data, variables, context);
    },
  });
};
