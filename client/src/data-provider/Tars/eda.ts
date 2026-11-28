import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TTarsEdaFile,
  TTarsEdaRecord,
  TTarsEdaAgentOwner,
  TTarsEdaRuleArgs,
  TTarsEdaFileUpload,
} from 'librechat-data-provider';
import type {
  UseQueryOptions,
  UseMutationResult,
  QueryObserverResult,
} from '@tanstack/react-query';

/** What reaches one record or file: its id, and the saved agent that owns it, if one does. */
export type TarsEdaRowRef = { id: string; agent_id?: string | null };

const listOptions = {
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const;

/** The saved agents whose schematic screens the user can open. */
export const useTarsEdaAgentsQuery = (
  config?: UseQueryOptions<TTarsEdaAgentOwner[]>,
): QueryObserverResult<TTarsEdaAgentOwner[]> =>
  useQuery<TTarsEdaAgentOwner[]>([QueryKeys.tarsEdaAgents], () => dataService.getTarsEdaAgents(), {
    ...listOptions,
    ...config,
  });

/** An owner's (brain or saved agent) schematic-to-netlist conversions, newest first. */
export const useTarsEdaRecordsQuery = (
  ownerId: string,
  config?: UseQueryOptions<TTarsEdaRecord[]>,
): QueryObserverResult<TTarsEdaRecord[]> =>
  useQuery<TTarsEdaRecord[]>(
    [QueryKeys.tarsEdaRecords, ownerId],
    () => dataService.getTarsEdaRecords(ownerId),
    { ...listOptions, ...config, enabled: !!ownerId && (config?.enabled ?? true) },
  );

export const useDeleteTarsEdaRecordMutation = (): UseMutationResult<
  { id: string },
  unknown,
  TarsEdaRowRef
> => {
  const queryClient = useQueryClient();
  return useMutation(
    (row: TarsEdaRowRef) => dataService.deleteTarsEdaRecord(row.id, row.agent_id),
    {
      onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsEdaRecords]),
    },
  );
};

/** An owner's (brain or saved agent) schematic library, newest first. */
export const useTarsEdaFilesQuery = (
  ownerId: string,
  config?: UseQueryOptions<TTarsEdaFile[]>,
): QueryObserverResult<TTarsEdaFile[]> =>
  useQuery<TTarsEdaFile[]>(
    [QueryKeys.tarsEdaFiles, ownerId],
    () => dataService.getTarsEdaFiles(ownerId),
    { ...listOptions, ...config, enabled: !!ownerId && (config?.enabled ?? true) },
  );

export const useUploadTarsEdaFilesMutation = (
  ownerId: string,
): UseMutationResult<TTarsEdaFileUpload, unknown, File[]> => {
  const queryClient = useQueryClient();
  return useMutation(
    (files: File[]) => {
      const data = new FormData();
      for (const file of files) {
        data.append('files', file, file.name);
      }
      return dataService.uploadTarsEdaFiles(ownerId, data);
    },
    { onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsEdaFiles, ownerId]) },
  );
};

export const useDeleteTarsEdaFileMutation = (): UseMutationResult<
  { id: string },
  unknown,
  TarsEdaRowRef
> => {
  const queryClient = useQueryClient();
  return useMutation((row: TarsEdaRowRef) => dataService.deleteTarsEdaFile(row.id, row.agent_id), {
    onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsEdaFiles]),
  });
};

/**
 * Reads one rules command's reply for the user. Every reading command shares the
 * `tarsEdaRules` key, so a change made through {@link useTarsEdaRuleMutation} refreshes them all.
 */
export const useTarsEdaRuleQuery = <TResult>(
  ownerId: string,
  command: string,
  args: TTarsEdaRuleArgs = {},
  config?: UseQueryOptions<TResult>,
): QueryObserverResult<TResult> =>
  useQuery<TResult>(
    [QueryKeys.tarsEdaRules, ownerId, command, args],
    () => dataService.runTarsEdaRuleCommand<TResult>(command, ownerId, args),
    { ...listOptions, ...config, enabled: !!ownerId && (config?.enabled ?? true) },
  );

export interface TarsEdaRuleCall {
  command: string;
  args?: TTarsEdaRuleArgs;
}

/** Runs a rules command that changes the user's settings, then re-reads what the screens show. */
export const useTarsEdaRuleMutation = <TResult = unknown>(
  ownerId: string,
): UseMutationResult<TResult, unknown, TarsEdaRuleCall> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ command, args }: TarsEdaRuleCall) =>
      dataService.runTarsEdaRuleCommand<TResult>(command, ownerId, args),
    { onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsEdaRules, ownerId]) },
  );
};
