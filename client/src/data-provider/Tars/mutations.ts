import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  TTarsTicket,
  TTarsDomain,
  TTarsPrompt,
  TTarsDocument,
  TTarsChunk,
  TTarsDomainInput,
  TTarsPluginToolsResponse,
  TTarsPromptInput,
  TTarsPromptCategoryRenameInput,
  TTarsPromptCategoryRenameResponse,
  TTarsKnowledgeBase,
  TTarsSysConfigUpdate,
  TTarsDocumentReprocess,
  TTarsRetryStuckDocumentsResult,
  TTarsKnowledgeBaseInput,
  TTarsKnowledgeBaseUpdate,
  TTarsKnowledgeBaseModelUpdate,
  TTarsDatasetWebsite,
  TTarsDatasetDatabase,
  TTarsDatabaseInput,
  TTarsDatabaseConnectionTest,
  TTarsFileSystemSource,
  TTarsFileSystemInput,
  TTarsFileSystemConnectionTest,
  TTarsFileSystemTestInput,
  TTarsWebsiteImportInput,
  TTarsFileSystemImportInput,
  TTarsFileSystemImportResult,
  TTarsFileSystemSyncInput,
  TTarsFileSystemSyncResult,
  TTarsDatasetLevelInput,
  TTarsDatasetLevelResult,
  TTarsDataSecurityAssignmentSavePayload,
  TTarsDataSecurityAssignmentSaveResult,
  TTarsKnowledgeBaseChatSaveResult,
  TTarsKnowledgeBaseChatSavePayload,
  TTarsDownloadSaveResult,
  TTarsDownloadSavePayload,
  TTarsDatasetBatchDelete,
  TTarsSchedule,
  TTarsScheduleInput,
  TTarsScheduleUpdate,
  TTarsMcpTool,
  TTarsMcpServer,
  TTarsMcpDirectToolsResponse,
  TTarsMcpFileFieldsUpdate,
  TTarsMcpSyncResult,
  TTarsMcpToolUpdate,
  TTarsMcpParsedSpec,
  TTarsMcpParseOpenapiInput,
  TTarsMcpServerInput,
  TTarsMcpBatchDeleteResult,
  TTarsMcpUserServerUpdate,
  TTarsMcpOAuthStatus,
  TTarsMcpOAuthStartResponse,
  TTarsMcpPrincipalType,
  TTarsMcpPermissionSaveResult,
  TTarsMcpPermissionSavePayload,
  TTarsMcpServerPermissionSaveResult,
  TTarsMcpServerPermissionSavePayload,
  TTarsUser,
  TTarsUserInput,
  TTarsUserUpdate,
  TTarsUsersResponse,
  TTarsUserImportResult,
  TTarsBulkUserUpdatePayload,
  TTarsUserGroupInput,
  TTarsUserGroupWithMembers,
  TTarsModelProfileInput,
  TTarsModelProfileSync,
  TTarsModelProfileWriteResult,
  TTarsModelPermissionSaveResult,
  TTarsModelPermissionSavePayload,
  TTarsRoleInput,
  TTarsRoleDetail,
  TTarsSystemSettings,
  TTarsLdapConfigInput,
  TTarsWhitelistUser,
  TTarsProvisionInput,
  TTarsProvisionResponse,
  TTarsLdapTreeResponse,
  TTarsAdSyncSummary,
  TTarsSyncScheduleInput,
  TTarsTokenConfig,
  TTarsTokenUserQuota,
  TTarsTokenConfigInput,
  TTarsTokenQuotaInput,
  TTarsTokenSystemDefaultInput,
  TTarsTokenQuotaBatchInput,
  TTarsTokenQuotaBatchResult,
  TTarsTokenQuotaBatchDeleteInput,
  TTarsTokenQuotaBatchDeleteResult,
  TTarsWorkflowTicket,
  TTarsWorkflowActAs,
  TTarsWorkflowSharesResponse,
  TTarsWorkflowSharesSaveRequest,
} from 'librechat-data-provider';
import type { UseMutationResult, UseMutationOptions } from '@tanstack/react-query';
import { tarsMcpDirectToolsKey } from './queries';

type DomainResponse = { domain: TTarsDomain };
type KnowledgeResponse = { knowledgeBase: TTarsKnowledgeBase };
type PromptResponse = { prompt: TTarsPrompt };
type McpServerResponse = { server: TTarsMcpServer };

/**
 * The chat reads brains through `useTarsDomainsQuery` with `refetchOnMount: false`,
 * and its observer is unmounted while the admin page is open — a plain
 * invalidation would leave that inactive query stale until a full reload, so the
 * chat would keep offering plugins the admin just switched off. `refetchType:
 * 'all'` refetches inactive queries too. A brain save also rewrites the
 * `domain_ids` of every role it binds or unbinds, so the role listing goes too.
 */
const invalidateDomains = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsDomainPrepareData]);
  queryClient.invalidateQueries([QueryKeys.tarsDomains], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsRoles]);
};

export const useCreateTarsDomainMutation = (
  options?: UseMutationOptions<DomainResponse, unknown, TTarsDomainInput>,
): UseMutationResult<DomainResponse, unknown, TTarsDomainInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsDomainInput) => dataService.createTarsDomain(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateDomains(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsDomainMutation = (
  options?: UseMutationOptions<
    DomainResponse,
    unknown,
    { id: string | number; data: TTarsDomainInput }
  >,
): UseMutationResult<DomainResponse, unknown, { id: string | number; data: TTarsDomainInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string | number; data: TTarsDomainInput }) =>
      dataService.updateTarsDomain(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateDomains(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsDomainMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string | number>,
): UseMutationResult<{ success: boolean }, unknown, string | number> => {
  const queryClient = useQueryClient();
  return useMutation((id: string | number) => dataService.deleteTarsDomain(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateDomains(queryClient);
      /** pwc_tars deletes the brain's prompts and token limit settings with it. LibreChat's
       *  MCP grants are per user/group (`sys_mcp_permission`), so they are untouched. */
      queryClient.invalidateQueries([QueryKeys.tarsPrompts]);
      queryClient.invalidateQueries([QueryKeys.tarsTokenConfigs]);
      options?.onSuccess?.(...args);
    },
  });
};

/** Admin: re-scan the plugin folders; the listing query is replaced with the fresh scan. */
export const useReloadTarsPluginToolsMutation = (
  options?: UseMutationOptions<TTarsPluginToolsResponse, unknown, void>,
): UseMutationResult<TTarsPluginToolsResponse, unknown, void> => {
  const queryClient = useQueryClient();
  return useMutation(() => dataService.reloadTarsPluginTools(), {
    ...options,
    onSuccess: (...args) => {
      queryClient.setQueryData([QueryKeys.tarsPluginTools], args[0]);
      options?.onSuccess?.(...args);
    },
  });
};

/** Any schedule change refreshes every scoped listing of them. */
const invalidateSchedules = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsSchedules]);
};

const useScheduleMutation = <TData, TVariables>(
  mutate: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, unknown, TVariables>,
): UseMutationResult<TData, unknown, TVariables> => {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    ...options,
    onSuccess: (...args) => {
      invalidateSchedules(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useCreateTarsScheduleMutation = (
  options?: UseMutationOptions<{ schedule: TTarsSchedule | null }, unknown, TTarsScheduleInput>,
) =>
  useScheduleMutation((data: TTarsScheduleInput) => dataService.createTarsSchedule(data), options);

export const useUpdateTarsScheduleMutation = (
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { id: string; data: TTarsScheduleUpdate }
  >,
) =>
  useScheduleMutation(
    ({ id, data }: { id: string; data: TTarsScheduleUpdate }) =>
      dataService.updateTarsSchedule(id, data),
    options,
  );

export const useDeleteTarsScheduleMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
) => useScheduleMutation((id: string) => dataService.deleteTarsSchedule(id), options);

/** What a batch delete managed: the ids deleted and the ids pwc_tars refused or could not take. */
export interface TarsSchedulesDeleteResult {
  deleted: string[];
  failed: string[];
}

/**
 * Deletes several schedules. pwc_tars has no batch call for them, so they go one
 * after another, a failure noted rather than stopping the rest, and the lists
 * refresh once at the end instead of after every row. `onProgress` hears how
 * many are done so far.
 */
export const useDeleteTarsSchedulesMutation = (
  options?: UseMutationOptions<
    TarsSchedulesDeleteResult,
    unknown,
    { ids: string[]; onProgress?: (done: number) => void }
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation(
    async ({ ids, onProgress }: { ids: string[]; onProgress?: (done: number) => void }) => {
      const result: TarsSchedulesDeleteResult = { deleted: [], failed: [] };
      for (const id of ids) {
        try {
          await dataService.deleteTarsSchedule(id);
          result.deleted.push(id);
        } catch {
          result.failed.push(id);
        }
        onProgress?.(result.deleted.length + result.failed.length);
      }
      return result;
    },
    {
      ...options,
      onSettled: (...args) => {
        invalidateSchedules(queryClient);
        options?.onSettled?.(...args);
      },
    },
  );
};

/** Run, stop and restart differ only in which call they make. */
export const useTarsScheduleActionMutation = (
  action: 'run' | 'stop' | 'restart',
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
) => {
  const call = {
    run: dataService.runTarsSchedule,
    stop: dataService.stopTarsSchedule,
    restart: dataService.restartTarsSchedule,
  }[action];
  return useScheduleMutation((id: string) => call(id), options);
};

export const useUpdateTarsScheduleSyncAllMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, { id: string; isSyncAll: boolean }>,
) =>
  useScheduleMutation(
    ({ id, isSyncAll }: { id: string; isSyncAll: boolean }) =>
      dataService.updateTarsScheduleSyncAll(id, isSyncAll),
    options,
  );

const invalidateKnowledgeBases = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBases]);
  queryClient.invalidateQueries([QueryKeys.tarsDomainPrepareData]);
  /** The detail page reads the knowledge base from its dataset response. */
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets]);
};

export const useCreateTarsKnowledgeBaseMutation = (
  options?: UseMutationOptions<KnowledgeResponse, unknown, TTarsKnowledgeBaseInput>,
): UseMutationResult<KnowledgeResponse, unknown, TTarsKnowledgeBaseInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsKnowledgeBaseInput) => dataService.createTarsKnowledgeBase(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateKnowledgeBases(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsKnowledgeBaseMutation = (
  options?: UseMutationOptions<
    KnowledgeResponse,
    unknown,
    { id: string; data: TTarsKnowledgeBaseUpdate }
  >,
): UseMutationResult<
  KnowledgeResponse,
  unknown,
  { id: string; data: TTarsKnowledgeBaseUpdate }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsKnowledgeBaseUpdate }) =>
      dataService.updateTarsKnowledgeBase(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateKnowledgeBases(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/**
 * Deleting a knowledge base takes it out of every data source it was granted or bound to, so
 * the 應用資料庫, 文檔群組 and 外部網站 lists go too. None of them is mounted on the page that
 * deletes, and they read with `refetchOnMount: false`, hence `refetchType: 'all'`: left stale,
 * they would name the deleted base by its id.
 */
const invalidateGrantedSources = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsDatabases], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsFileSystems], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsWebsites], { refetchType: 'all' });
};

export const useDeleteTarsKnowledgeBaseMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsKnowledgeBase(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateKnowledgeBases(queryClient);
      invalidateGrantedSources(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

/**
 * Rebinds one knowledge base's rerank / LLM model. pwc_tars has no batch
 * endpoint, so the batch dialog calls this once per selected base.
 */
export const useUpdateTarsKnowledgeBaseModelBindingsMutation = (
  options?: UseMutationOptions<
    KnowledgeResponse,
    unknown,
    { id: string; data: TTarsKnowledgeBaseModelUpdate }
  >,
): UseMutationResult<
  KnowledgeResponse,
  unknown,
  { id: string; data: TTarsKnowledgeBaseModelUpdate }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsKnowledgeBaseModelUpdate }) =>
      dataService.updateTarsKnowledgeBaseModelBindings(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateKnowledgeBases(queryClient);
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseModelBindings]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** Anything that changes a knowledge base's datasets refreshes the same list. */
const invalidateDatasets = (
  queryClient: ReturnType<typeof useQueryClient>,
  knowledgeBaseId: string,
) => {
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBases]);
};

/**
 * Builds a mutation whose only side effect is refreshing the dataset list.
 * Every dataset action shares that shape, so writing it once keeps the
 * individual hooks down to their call.
 */
const useDatasetMutation = <TData, TVariables>(
  knowledgeBaseId: string,
  mutate: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, unknown, TVariables>,
): UseMutationResult<TData, unknown, TVariables> => {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    ...options,
    onSuccess: (...args) => {
      invalidateDatasets(queryClient, knowledgeBaseId);
      options?.onSuccess?.(...args);
    },
  });
};

export const useImportTarsWebsiteMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { website: TTarsDatasetWebsite | null },
    unknown,
    TTarsWebsiteImportInput
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    (data: TTarsWebsiteImportInput) => dataService.importTarsWebsiteDataset(knowledgeBaseId, data),
    options,
  );

export const useUpdateTarsWebsiteMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { website: TTarsDatasetWebsite | null },
    unknown,
    { websiteId: string; name: string; description?: string }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ websiteId, name, description }: { websiteId: string; name: string; description?: string }) =>
      dataService.updateTarsWebsiteDataset(knowledgeBaseId, websiteId, { name, description }),
    options,
  );

export const useDeleteTarsWebsiteMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    (websiteId: string) => dataService.deleteTarsWebsiteDataset(knowledgeBaseId, websiteId),
    options,
  );

export const useBindTarsDatabaseMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { databaseId: string; tables: string[] }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ databaseId, tables }: { databaseId: string; tables: string[] }) =>
      dataService.bindTarsDatabase(knowledgeBaseId, databaseId, tables),
    options,
  );

export const useUnbindTarsDatabaseMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    (databaseId: string) => dataService.unbindTarsDatabase(knowledgeBaseId, databaseId),
    options,
  );

export const useUpdateTarsDatabasePromptMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { databaseId: string; bindingId: string; tableInfo: string }
  >,
): UseMutationResult<
  { success: boolean },
  unknown,
  { databaseId: string; bindingId: string; tableInfo: string }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({
      databaseId,
      bindingId,
      tableInfo,
    }: {
      databaseId: string;
      bindingId: string;
      tableInfo: string;
    }) =>
      dataService.updateTarsDatabasePrompt(knowledgeBaseId, databaseId, { bindingId, tableInfo }),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsDatabasePrompt, knowledgeBaseId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useSetTarsDatasetLevelMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { result: TTarsDatasetLevelResult },
    unknown,
    TTarsDatasetLevelInput
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    (data: TTarsDatasetLevelInput) => dataService.setTarsDatasetLevel(knowledgeBaseId, data),
    options,
  );

type SecuritySave = { levelId: string; data: TTarsDataSecurityAssignmentSavePayload };
type SecuritySaveResponse = { result: TTarsDataSecurityAssignmentSaveResult };

export const useSaveTarsKnowledgeBaseSecurityMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<SecuritySaveResponse, unknown, SecuritySave>,
): UseMutationResult<SecuritySaveResponse, unknown, SecuritySave> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ levelId, data }: SecuritySave) =>
      dataService.saveTarsKnowledgeBaseSecurity(knowledgeBaseId, levelId, data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseSecurity, knowledgeBaseId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type ChatPermissionSave = { knowledgeBaseId: string; data: TTarsKnowledgeBaseChatSavePayload };
type ChatPermissionSaveResponse = { result: TTarsKnowledgeBaseChatSaveResult };

/**
 * Overwrites one knowledge base's chat list. The id travels with each call, so the
 * create dialog can save the list for a knowledge base it has only just created.
 */
export const useSaveTarsKnowledgeBaseChatPermissionsMutation = (
  options?: UseMutationOptions<ChatPermissionSaveResponse, unknown, ChatPermissionSave>,
): UseMutationResult<ChatPermissionSaveResponse, unknown, ChatPermissionSave> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ knowledgeBaseId, data }: ChatPermissionSave) =>
      dataService.saveTarsKnowledgeBaseChatPermissions(knowledgeBaseId, data),
    {
      ...options,
      onSuccess: (...args) => {
        const [, { knowledgeBaseId }] = args;
        queryClient.invalidateQueries([
          QueryKeys.tarsKnowledgeBaseChatPermissions,
          knowledgeBaseId,
        ]);
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBases]);
        queryClient.invalidateQueries([QueryKeys.tarsChatKnowledgeBases]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type DownloadPermissionSave = { knowledgeBaseId: string; data: TTarsDownloadSavePayload };
type DownloadPermissionSaveResponse = { result: TTarsDownloadSaveResult };

/**
 * Sets the download setting of a knowledge base, or of some of its document groups or files.
 * The id travels with each call, so the create dialog can save it for a knowledge base it
 * has only just created. The list's summary shows the knowledge base's own setting.
 */
export const useSaveTarsKnowledgeBaseDownloadPermissionsMutation = (
  options?: UseMutationOptions<DownloadPermissionSaveResponse, unknown, DownloadPermissionSave>,
): UseMutationResult<DownloadPermissionSaveResponse, unknown, DownloadPermissionSave> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ knowledgeBaseId, data }: DownloadPermissionSave) =>
      dataService.saveTarsKnowledgeBaseDownloadPermissions(knowledgeBaseId, data),
    {
      ...options,
      onSuccess: (...args) => {
        const [, { knowledgeBaseId }] = args;
        queryClient.invalidateQueries([
          QueryKeys.tarsKnowledgeBaseDownloadPermissions,
          knowledgeBaseId,
        ]);
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBases]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useImportTarsFileSystemMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    TTarsFileSystemImportResult,
    unknown,
    { fileSystemId: string; data: TTarsFileSystemImportInput }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ fileSystemId, data }: { fileSystemId: string; data: TTarsFileSystemImportInput }) =>
      dataService.importTarsFileSystemDataset(knowledgeBaseId, fileSystemId, data),
    options,
  );

type FileSystemSyncVariables = TTarsFileSystemSyncInput & {
  fileSystemId: string;
  associationId: string;
};

export const useRefreshTarsFileSystemMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<TTarsFileSystemSyncResult, unknown, FileSystemSyncVariables>,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ fileSystemId, ...data }: FileSystemSyncVariables) =>
      dataService.refreshTarsFileSystemDataset(knowledgeBaseId, fileSystemId, data),
    options,
  );

export const useRebuildTarsFileSystemMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { fileSystemId: string; associationId: string; chunkSize?: number; overlap?: number }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({
      fileSystemId,
      associationId,
      chunkSize,
      overlap,
    }: {
      fileSystemId: string;
      associationId: string;
      chunkSize?: number;
      overlap?: number;
    }) =>
      dataService.rebuildTarsFileSystemDataset(knowledgeBaseId, fileSystemId, {
        associationId,
        chunkSize,
        overlap,
      }),
    options,
  );

export const useReprocessTarsFileSystemMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { fileSystemId: string; associationId: string }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ fileSystemId, associationId }: { fileSystemId: string; associationId: string }) =>
      dataService.reprocessTarsFileSystemDataset(knowledgeBaseId, fileSystemId, {
        associationId,
      }),
    options,
  );

export const useCancelTarsFileSystemImportMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { fileSystemId: string; associationId: string }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ fileSystemId, associationId }: { fileSystemId: string; associationId: string }) =>
      dataService.cancelTarsFileSystemImport(knowledgeBaseId, fileSystemId, { associationId }),
    options,
  );

export const useUnlinkTarsFileSystemMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { fileSystemId: string; associationId: string }
  >,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    ({ fileSystemId, associationId }: { fileSystemId: string; associationId: string }) =>
      dataService.unlinkTarsFileSystemDataset(knowledgeBaseId, fileSystemId, {
        associationId,
      }),
    options,
  );

/**
 * pwc_tars answers 202 and deletes on a background thread, so the refreshed
 * list may still show rows that are on their way out.
 */
export const useBatchDeleteTarsDatasetsMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<{ accepted: number }, unknown, TTarsDatasetBatchDelete>,
) =>
  useDatasetMutation(
    knowledgeBaseId,
    (data: TTarsDatasetBatchDelete) => dataService.batchDeleteTarsDatasets(knowledgeBaseId, data),
    options,
  );

export const useUploadTarsKnowledgeBaseMutation = (
  options?: UseMutationOptions<Record<string, unknown>, unknown, FormData>,
): UseMutationResult<Record<string, unknown>, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation((data: FormData) => dataService.uploadTarsKnowledgeBase(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateKnowledgeBases(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

const invalidateDocuments = (
  queryClient: ReturnType<typeof useQueryClient>,
  knowledgeBaseId: string,
) => {
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
  /** The detail page reads documents from the combined dataset list. */
  invalidateDatasets(queryClient, knowledgeBaseId);
};

export const useUploadTarsDocumentsMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<Record<string, unknown>, unknown, FormData>,
): UseMutationResult<Record<string, unknown>, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: FormData) => dataService.uploadTarsKnowledgeBaseDocuments(knowledgeBaseId, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateDocuments(queryClient, knowledgeBaseId);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** The same upload for a knowledge base being created, whose id is only known once it exists. */
export const useUploadTarsSeedFileMutation = (): UseMutationResult<
  Record<string, unknown>,
  unknown,
  { knowledgeBaseId: string; data: FormData }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ knowledgeBaseId, data }: { knowledgeBaseId: string; data: FormData }) =>
      dataService.uploadTarsKnowledgeBaseDocuments(knowledgeBaseId, data),
    {
      onSuccess: (_result, { knowledgeBaseId }) =>
        invalidateDocuments(queryClient, knowledgeBaseId),
    },
  );
};

export const useRenameTarsDocumentMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    { document: TTarsDocument },
    unknown,
    { docId: string; newFilename: string }
  >,
): UseMutationResult<
  { document: TTarsDocument },
  unknown,
  { docId: string; newFilename: string }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ docId, newFilename }: { docId: string; newFilename: string }) =>
      dataService.renameTarsKnowledgeBaseDocument(knowledgeBaseId, docId, newFilename),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
        /** The detail page reads documents from the combined dataset list. */
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsDocumentMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation(
    (docId: string) => dataService.deleteTarsKnowledgeBaseDocument(knowledgeBaseId, docId),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
        /** The detail page reads documents from the combined dataset list. */
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBases]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useReprocessTarsDocumentMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<
    Record<string, unknown>,
    unknown,
    { docId: string; data: TTarsDocumentReprocess }
  >,
): UseMutationResult<
  Record<string, unknown>,
  unknown,
  { docId: string; data: TTarsDocumentReprocess }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ docId, data }: { docId: string; data: TTarsDocumentReprocess }) =>
      dataService.reprocessTarsKnowledgeBaseDocument(knowledgeBaseId, docId, data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
        /** The detail page reads documents from the combined dataset list. */
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/**
 * Resubmits every document in the knowledge base stuck at status=1 with no
 * background task actually still running for it (a worker that died mid-run,
 * not one still working) — the recovery path for rows a normal reprocess
 * already leaves alone.
 */
export const useRetryTarsStuckDocumentsMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<TTarsRetryStuckDocumentsResult, unknown, void>,
): UseMutationResult<TTarsRetryStuckDocumentsResult, unknown, void> => {
  const queryClient = useQueryClient();
  return useMutation(() => dataService.retryTarsStuckDocuments(knowledgeBaseId), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
      /** The detail page reads documents from the combined dataset list. */
      queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
      options?.onSuccess?.(...args);
    },
  });
};

/** Same recovery path as {@link useRetryTarsStuckDocumentsMutation}, scoped to one document. */
export const useRetryTarsStuckDocumentMutation = (
  knowledgeBaseId: string,
  options?: UseMutationOptions<TTarsRetryStuckDocumentsResult, unknown, string>,
): UseMutationResult<TTarsRetryStuckDocumentsResult, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation(
    (docId: string) => dataService.retryTarsStuckDocument(knowledgeBaseId, docId),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDocuments, knowledgeBaseId]);
        /** The detail page reads documents from the combined dataset list. */
        queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useUpdateTarsChunkMutation = (
  docId: string,
  options?: UseMutationOptions<
    { chunk: TTarsChunk },
    unknown,
    { chunkId: string; data: { content: string } }
  >,
): UseMutationResult<
  { chunk: TTarsChunk },
  unknown,
  { chunkId: string; data: { content: string } }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ chunkId, data }: { chunkId: string; data: { content: string } }) =>
      dataService.updateTarsChunk(docId, chunkId, data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsDocumentChunks, docId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useSetTarsChunkEnabledMutation = (
  docId: string,
  options?: UseMutationOptions<
    { chunk: TTarsChunk },
    unknown,
    { chunkId: string; enabled: boolean }
  >,
): UseMutationResult<{ chunk: TTarsChunk }, unknown, { chunkId: string; enabled: boolean }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ chunkId, enabled }: { chunkId: string; enabled: boolean }) =>
      dataService.setTarsChunkEnabled(docId, chunkId, enabled),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsDocumentChunks, docId]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsChunkMutation = (
  docId: string,
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((chunkId: string) => dataService.deleteTarsChunk(docId, chunkId), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsDocumentChunks, docId]);
      options?.onSuccess?.(...args);
    },
  });
};

const invalidatePrompts = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsPrompts]);
};

export const useCreateTarsPromptMutation = (
  options?: UseMutationOptions<PromptResponse, unknown, TTarsPromptInput>,
): UseMutationResult<PromptResponse, unknown, TTarsPromptInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsPromptInput) => dataService.createTarsPrompt(data), {
    ...options,
    onSuccess: (...args) => {
      invalidatePrompts(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsPromptMutation = (
  options?: UseMutationOptions<PromptResponse, unknown, { id: string; data: TTarsPromptInput }>,
): UseMutationResult<PromptResponse, unknown, { id: string; data: TTarsPromptInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsPromptInput }) =>
      dataService.updateTarsPrompt(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidatePrompts(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type DeleteTarsPromptVariables = {
  id: string;
  domainId?: string;
  knowledgeBaseId?: string;
  agentId?: string;
};

export const useDeleteTarsPromptMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, DeleteTarsPromptVariables>,
): UseMutationResult<{ success: boolean }, unknown, DeleteTarsPromptVariables> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, domainId, knowledgeBaseId, agentId }: DeleteTarsPromptVariables) =>
      dataService.deleteTarsPrompt(id, { domainId, knowledgeBaseId, agentId }),
    {
      ...options,
      onSuccess: (...args) => {
        invalidatePrompts(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** Renames a category across one tier's prompts, or merges it into another. */
export const useRenameTarsPromptCategoryMutation = (
  options?: UseMutationOptions<
    TTarsPromptCategoryRenameResponse,
    unknown,
    TTarsPromptCategoryRenameInput
  >,
): UseMutationResult<
  TTarsPromptCategoryRenameResponse,
  unknown,
  TTarsPromptCategoryRenameInput
> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: TTarsPromptCategoryRenameInput) => dataService.renameTarsPromptCategory(data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidatePrompts(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useUpdateTarsSysConfigMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, TTarsSysConfigUpdate>,
): UseMutationResult<{ success: boolean }, unknown, TTarsSysConfigUpdate> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsSysConfigUpdate) => dataService.updateTarsSysConfig(data), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsSysConfigs]);
      queryClient.invalidateQueries([QueryKeys.endpoints]);
      options?.onSuccess?.(...args);
    },
  });
};

/**
 * Every view of `sys_mcp_permission`: the overview (server counts and the assigned list),
 * each principal's grants and each server's assignees. pwc_tars also drops grants when a
 * server, tool, user or group goes away, so those mutations call this too. `refetchType:
 * 'all'` because admin queries never refetch on mount — one invalidated while its tab or
 * page is closed would otherwise come back stale.
 */
const invalidateTarsMcpGrants = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsMcpPermissionPrincipals], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsMcpPermissions], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsMcpServerPermissions], { refetchType: 'all' });
};

/**
 * Every view of `sys_model_permission`: the overview (each model's counts and names) and
 * each model's assignees. pwc_tars also drops grants when a model, user or group is
 * deleted, and a user's or group's name/status shows in those lists, so the user, group
 * and model-profile mutations call this too. `refetchType: 'all'` for the same reason as
 * `invalidateTarsMcpGrants`.
 */
const invalidateTarsModelGrants = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsModelPermissions], { refetchType: 'all' });
};

const invalidateTarsMcp = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsMcpServers]);
  queryClient.invalidateQueries([QueryKeys.tarsMcpUserSettings]);
  queryClient.invalidateQueries([QueryKeys.tarsMcpChatTools]);
  /** Admin mutations change the injected per-server gateway entries — refresh the native MCP surfaces too. */
  queryClient.invalidateQueries([QueryKeys.mcpServers]);
  queryClient.invalidateQueries([QueryKeys.mcpTools]);
  queryClient.invalidateQueries([QueryKeys.mcpConnectionStatus]);
};

export const useCreateTarsMcpServerMutation = (
  options?: UseMutationOptions<McpServerResponse, unknown, TTarsMcpServerInput>,
): UseMutationResult<McpServerResponse, unknown, TTarsMcpServerInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsMcpServerInput) => dataService.createTarsMcpServer(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsMcp(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsMcpServerMutation = (
  options?: UseMutationOptions<
    McpServerResponse,
    unknown,
    { id: string; data: Partial<TTarsMcpServerInput> }
  >,
): UseMutationResult<
  McpServerResponse,
  unknown,
  { id: string; data: Partial<TTarsMcpServerInput> }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: Partial<TTarsMcpServerInput> }) =>
      dataService.updateTarsMcpServer(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsMcp(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsMcpServerMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsMcpServer(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsMcp(queryClient);
      invalidateTarsMcpGrants(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useBatchDeleteTarsMcpServersMutation = (
  options?: UseMutationOptions<{ result: TTarsMcpBatchDeleteResult }, unknown, string[]>,
): UseMutationResult<{ result: TTarsMcpBatchDeleteResult }, unknown, string[]> => {
  const queryClient = useQueryClient();
  return useMutation((ids: string[]) => dataService.batchDeleteTarsMcpServers(ids), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsMcp(queryClient);
      invalidateTarsMcpGrants(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useTestTarsMcpServerMutation = (
  options?: UseMutationOptions<{ result: Record<string, unknown> }, unknown, string>,
): UseMutationResult<{ result: Record<string, unknown> }, unknown, string> => {
  return useMutation((id: string) => dataService.testTarsMcpServer(id), options);
};

export const useSyncTarsMcpServerMutation = (
  options?: UseMutationOptions<{ result: TTarsMcpSyncResult }, unknown, string>,
): UseMutationResult<{ result: TTarsMcpSyncResult }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.syncTarsMcpServer(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsMcp(queryClient);
      invalidateTarsMcpGrants(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useParseTarsMcpOpenapiMutation = (
  options?: UseMutationOptions<{ parsed: TTarsMcpParsedSpec }, unknown, TTarsMcpParseOpenapiInput>,
): UseMutationResult<{ parsed: TTarsMcpParsedSpec }, unknown, TTarsMcpParseOpenapiInput> => {
  return useMutation((data) => dataService.parseTarsMcpOpenapi(data), options);
};

export const useUpdateTarsMcpUserServerMutation = (
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { id: string; data: TTarsMcpUserServerUpdate }
  >,
): UseMutationResult<
  { success: boolean },
  unknown,
  { id: string; data: TTarsMcpUserServerUpdate }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsMcpUserServerUpdate }) =>
      dataService.updateTarsMcpUserServer(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        /** The native MCP listings depend on the opt-in too, so an enabled server
         *  reaches the agent builder without waiting for their refresh interval. */
        invalidateTarsMcp(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** Starts linking the user's own account; the caller opens the returned provider URL. */
export const useStartTarsMcpUserOAuthMutation = (
  options?: UseMutationOptions<TTarsMcpOAuthStartResponse, unknown, string>,
): UseMutationResult<TTarsMcpOAuthStartResponse, unknown, string> =>
  useMutation((id: string) => dataService.startTarsMcpUserOAuth(id), options);

/** Finishes a link with what the provider returned to the callback page. */
export const useCompleteTarsMcpUserOAuthMutation = (
  options?: UseMutationOptions<
    { result?: TTarsMcpOAuthStatus },
    unknown,
    { code: string; state: string }
  >,
): UseMutationResult<
  { result?: TTarsMcpOAuthStatus },
  unknown,
  { code: string; state: string }
> => {
  const queryClient = useQueryClient();
  return useMutation((data) => dataService.completeTarsMcpUserOAuth(data), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsMcpUserOAuth]);
      invalidateTarsMcp(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useDisconnectTarsMcpUserOAuthMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.disconnectTarsMcpUserOAuth(id), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsMcpUserOAuth]);
      invalidateTarsMcp(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useSaveTarsMcpUserCredentialsMutation = (
  options?: UseMutationOptions<
    { result: Record<string, unknown> },
    unknown,
    { id: string; credentials: Record<string, string> }
  >,
): UseMutationResult<
  { result: Record<string, unknown> },
  unknown,
  { id: string; credentials: Record<string, string> }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, credentials }: { id: string; credentials: Record<string, string> }) =>
      dataService.saveTarsMcpUserCredentials(id, credentials),
    {
      ...options,
      onSuccess: (...args) => {
        /** A server waiting on credentials is hidden from the native MCP listings
         * (agent builder, chat menu); saving them can bring it back. */
        invalidateTarsMcp(queryClient);
        /** pwc_tars re-syncs the server's tools once it authenticates. */
        queryClient.invalidateQueries([QueryKeys.tarsMcpChatTools]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useClearTarsMcpUserCredentialsMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.clearTarsMcpUserCredentials(id), {
    ...options,
    onSuccess: (...args) => {
      /** Clearing them hides the server from the native MCP listings again. */
      invalidateTarsMcp(queryClient);
      queryClient.invalidateQueries([QueryKeys.tarsMcpChatTools]);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsMcpDirectToolsMutation = (
  serverId: string,
  options?: UseMutationOptions<{ enabled_tools: string[] }, unknown, string[]>,
): UseMutationResult<{ enabled_tools: string[] }, unknown, string[]> => {
  const queryClient = useQueryClient();
  return useMutation(
    (enabledTools: string[]) => dataService.updateTarsMcpDirectTools(serverId, enabledTools),
    {
      ...options,
      onSuccess: (...args) => {
        /** The panel builds its next save from this list, and the refetch reads the live server. */
        const opened = new Set(args[0].enabled_tools);
        queryClient.setQueryData<TTarsMcpDirectToolsResponse>(
          tarsMcpDirectToolsKey(serverId),
          (current) =>
            current && {
              ...current,
              tools: current.tools.map((tool) => ({ ...tool, is_enabled: opened.has(tool.name) })),
            },
        );
        invalidateTarsMcp(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** Loading until the tools are read again, so the next change starts from what was saved. */
export const useUpdateTarsMcpFileFieldsMutation = (
  serverId: string,
  options?: Pick<UseMutationOptions<{ success: boolean }, unknown>, 'onError'>,
): UseMutationResult<{ success: boolean }, unknown, TTarsMcpFileFieldsUpdate> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: TTarsMcpFileFieldsUpdate) => dataService.updateTarsMcpFileFields(serverId, data),
    {
      onError: (error) => options?.onError?.(error, undefined, undefined),
      onSuccess: async () => {
        invalidateTarsMcp(queryClient);
        await queryClient.invalidateQueries([QueryKeys.tarsMcpServers, serverId]);
      },
    },
  );
};

export const useUpdateTarsMcpToolMutation = (
  options?: UseMutationOptions<
    { tool: TTarsMcpTool },
    unknown,
    { id: string; data: TTarsMcpToolUpdate }
  >,
): UseMutationResult<{ tool: TTarsMcpTool }, unknown, { id: string; data: TTarsMcpToolUpdate }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsMcpToolUpdate }) =>
      dataService.updateTarsMcpTool(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsMcp(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsMcpToolMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsMcpTool(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsMcp(queryClient);
      invalidateTarsMcpGrants(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

/**
 * A grant change moves what every affected user sees, so every view of the grants
 * (whichever side — principal or server — saved them) and the user-facing MCP
 * surfaces all refresh.
 */
const invalidateTarsMcpPermissions = (queryClient: ReturnType<typeof useQueryClient>) => {
  invalidateTarsMcpGrants(queryClient);
  queryClient.invalidateQueries([QueryKeys.tarsMcpChatTools]);
  invalidateTarsMcp(queryClient);
};

type McpPermissionSaveResponse = { result: TTarsMcpPermissionSaveResult };

export const useSaveTarsMcpPermissionsMutation = (
  options?: UseMutationOptions<McpPermissionSaveResponse, unknown, TTarsMcpPermissionSavePayload>,
): UseMutationResult<McpPermissionSaveResponse, unknown, TTarsMcpPermissionSavePayload> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: TTarsMcpPermissionSavePayload) => dataService.saveTarsMcpPermissions(data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsMcpPermissions(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type McpServerPermissionSaveResponse = { result: TTarsMcpServerPermissionSaveResult };

/** Overwrites one server's assignees (the server-centric side of the same grants). */
export const useSaveTarsMcpServerPermissionsMutation = (
  options?: UseMutationOptions<
    McpServerPermissionSaveResponse,
    unknown,
    TTarsMcpServerPermissionSavePayload
  >,
): UseMutationResult<
  McpServerPermissionSaveResponse,
  unknown,
  TTarsMcpServerPermissionSavePayload
> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: TTarsMcpServerPermissionSavePayload) => dataService.saveTarsMcpServerPermissions(data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsMcpPermissions(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type McpPermissionTarget = { type: TTarsMcpPrincipalType; id: string };

/** Removes every grant of one user or group (disabled ones included). */
export const useDeleteTarsMcpPermissionsMutation = (
  options?: UseMutationOptions<{ deleted: number }, unknown, McpPermissionTarget>,
): UseMutationResult<{ deleted: number }, unknown, McpPermissionTarget> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ type, id }: McpPermissionTarget) => dataService.deleteTarsMcpPermissions(type, id),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsMcpPermissions(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type UserResponse = { user: TTarsUser };

/**
 * Account edits also change the group member lists and, since pwc_tars copies a
 * user's groups onto their token quota rows, the quota listings. The MCP grant views
 * show each user's name and status, and a deleted user's grants go with it.
 */
const invalidateUsers = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsUsers]);
  queryClient.invalidateQueries([QueryKeys.tarsWhitelistAccounts]);
  queryClient.invalidateQueries([QueryKeys.tarsUserGroups]);
  queryClient.invalidateQueries([QueryKeys.tarsTokenQuotas]);
  invalidateTarsMcpGrants(queryClient);
  invalidateTarsModelGrants(queryClient);
};

export const useCreateTarsUserMutation = (
  options?: UseMutationOptions<UserResponse, unknown, TTarsUserInput>,
): UseMutationResult<UserResponse, unknown, TTarsUserInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsUserInput) => dataService.createTarsUser(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsUserMutation = (
  options?: UseMutationOptions<UserResponse, unknown, { id: string; data: TTarsUserUpdate }>,
): UseMutationResult<UserResponse, unknown, { id: string; data: TTarsUserUpdate }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsUserUpdate }) => dataService.updateTarsUser(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateUsers(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsUserMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsUser(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useBulkUpdateTarsUsersMutation = (
  options?: UseMutationOptions<TTarsUsersResponse, unknown, TTarsBulkUserUpdatePayload>,
): UseMutationResult<TTarsUsersResponse, unknown, TTarsBulkUserUpdatePayload> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsBulkUserUpdatePayload) => dataService.bulkUpdateTarsUsers(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useBulkDeleteTarsUsersMutation = (
  options?: UseMutationOptions<{ success: boolean; deletedCount: number }, unknown, string[]>,
): UseMutationResult<{ success: boolean; deletedCount: number }, unknown, string[]> => {
  const queryClient = useQueryClient();
  return useMutation((ids: string[]) => dataService.bulkDeleteTarsUsers(ids), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

/** A reset also lifts pwc_tars's sign-in lock, so the listing is refetched. */
export const useResetTarsUserPasswordMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, { id: string; password: string }>,
): UseMutationResult<{ success: boolean }, unknown, { id: string; password: string }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, password }: { id: string; password: string }) =>
      dataService.resetTarsUserPassword(id, password),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateUsers(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useUnlockTarsUserLoginMutation = (
  options?: UseMutationOptions<UserResponse, unknown, string>,
): UseMutationResult<UserResponse, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.unlockTarsUserLogin(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useImportTarsUsersMutation = (
  options?: UseMutationOptions<TTarsUserImportResult, unknown, FormData>,
): UseMutationResult<TTarsUserImportResult, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation((data: FormData) => dataService.importTarsUsers(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateUsers(queryClient);
      /** pwc_tars creates any group a row names that does not exist yet. */
      queryClient.invalidateQueries([QueryKeys.tarsUserPrepareData]);
      options?.onSuccess?.(...args);
    },
  });
};

type GroupResponse = { group: TTarsUserGroupWithMembers };

/**
 * Group edits also change what the user admin page shows (a user's groups and
 * the roles those groups grant), so both caches are refreshed together. The MCP
 * grant views show each group's name and status, and a deleted group's grants go with it.
 */
const invalidateUserGroups = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsUserGroups]);
  queryClient.invalidateQueries([QueryKeys.tarsUsers]);
  queryClient.invalidateQueries([QueryKeys.tarsUserPrepareData]);
  invalidateTarsMcpGrants(queryClient);
  invalidateTarsModelGrants(queryClient);
};

export const useCreateTarsUserGroupMutation = (
  options?: UseMutationOptions<GroupResponse, unknown, TTarsUserGroupInput>,
): UseMutationResult<GroupResponse, unknown, TTarsUserGroupInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsUserGroupInput) => dataService.createTarsUserGroup(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateUserGroups(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsUserGroupMutation = (
  options?: UseMutationOptions<GroupResponse, unknown, { id: string; data: TTarsUserGroupInput }>,
): UseMutationResult<GroupResponse, unknown, { id: string; data: TTarsUserGroupInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsUserGroupInput }) =>
      dataService.updateTarsUserGroup(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateUserGroups(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsUserGroupMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsUserGroup(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateUserGroups(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useAddTarsUserGroupMembersMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, { id: string; userIds: string[] }>,
): UseMutationResult<{ success: boolean }, unknown, { id: string; userIds: string[] }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, userIds }: { id: string; userIds: string[] }) =>
      dataService.addTarsUserGroupMembers(id, userIds),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateUserGroups(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useRemoveTarsUserGroupMemberMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, { id: string; userId: string }>,
): UseMutationResult<{ success: boolean }, unknown, { id: string; userId: string }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, userId }: { id: string; userId: string }) =>
      dataService.removeTarsUserGroupMember(id, userId),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateUserGroups(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/**
 * A profile write changes the chat model whitelist, the model options of the
 * knowledge-base editor and the chat model list itself. Their observers are
 * mostly unmounted while the admin page is open and read with
 * `refetchOnMount: false`, hence `refetchType: 'all'`.
 */
const invalidateModelProfiles = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsModelProfiles]);
  queryClient.invalidateQueries([QueryKeys.tarsModels], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.tarsModelOptions], { refetchType: 'all' });
  queryClient.invalidateQueries([QueryKeys.models], { refetchType: 'all' });
  invalidateTarsModelGrants(queryClient);
};

export const useCreateTarsModelProfileMutation = (
  options?: UseMutationOptions<TTarsModelProfileWriteResult, unknown, TTarsModelProfileInput>,
): UseMutationResult<TTarsModelProfileWriteResult, unknown, TTarsModelProfileInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsModelProfileInput) => dataService.createTarsModelProfile(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateModelProfiles(queryClient);
      /** A value sent with the model was stored as that provider's sys_config key. */
      if (args[1].sysConfigKey && args[1].apiKeyValue) {
        queryClient.invalidateQueries([QueryKeys.tarsSysConfigs], { refetchType: 'all' });
        queryClient.invalidateQueries([QueryKeys.endpoints]);
      }
      options?.onSuccess?.(...args);
    },
  });
};

type ModelProfileUpdate = { id: string; data: TTarsModelProfileInput };

export const useUpdateTarsModelProfileMutation = (
  options?: UseMutationOptions<TTarsModelProfileWriteResult, unknown, ModelProfileUpdate>,
): UseMutationResult<TTarsModelProfileWriteResult, unknown, ModelProfileUpdate> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: ModelProfileUpdate) => dataService.updateTarsModelProfile(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateModelProfiles(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type ModelProfileDeleteResult = { success: boolean; sync: TTarsModelProfileSync | null };

export const useDeleteTarsModelProfileMutation = (
  options?: UseMutationOptions<ModelProfileDeleteResult, unknown, string>,
): UseMutationResult<ModelProfileDeleteResult, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsModelProfile(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateModelProfiles(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

type ModelPermissionSave = { modelProfileId: string; data: TTarsModelPermissionSavePayload };
type ModelPermissionSaveResponse = { result: TTarsModelPermissionSaveResult };

export const useSaveTarsModelPermissionMutation = (
  options?: UseMutationOptions<ModelPermissionSaveResponse, unknown, ModelPermissionSave>,
): UseMutationResult<ModelPermissionSaveResponse, unknown, ModelPermissionSave> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ modelProfileId, data }: ModelPermissionSave) =>
      dataService.saveTarsModelPermission(modelProfileId, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsModelGrants(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type RoleResponse = { role: TTarsRoleDetail };

/**
 * Roles feed the user and group editors, marking one the default role makes
 * pwc_tars clear the flag on every other role, and pwc_tars mirrors a role's
 * brains onto each brain's `role_ids` — so the whole listing, both dependent
 * pages and the brain listings (which include the roles) are refreshed.
 */
const invalidateRoles = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsRoles]);
  queryClient.invalidateQueries([QueryKeys.tarsUserPrepareData]);
  queryClient.invalidateQueries([QueryKeys.tarsUserGroups]);
  queryClient.invalidateQueries([QueryKeys.tarsUsers]);
  invalidateDomains(queryClient);
};

export const useCreateTarsRoleMutation = (
  options?: UseMutationOptions<RoleResponse, unknown, TTarsRoleInput>,
): UseMutationResult<RoleResponse, unknown, TTarsRoleInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsRoleInput) => dataService.createTarsRole(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateRoles(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsRoleMutation = (
  options?: UseMutationOptions<
    RoleResponse,
    unknown,
    { id: string | number; data: TTarsRoleInput }
  >,
): UseMutationResult<RoleResponse, unknown, { id: string | number; data: TTarsRoleInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string | number; data: TTarsRoleInput }) =>
      dataService.updateTarsRole(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateRoles(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsRoleMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string | number>,
): UseMutationResult<{ success: boolean }, unknown, string | number> => {
  const queryClient = useQueryClient();
  return useMutation((id: string | number) => dataService.deleteTarsRole(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateRoles(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

const invalidateSystemLogo = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsSystemSettings]);
};

export const useUploadTarsSystemLogoMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, FormData>,
): UseMutationResult<{ success: boolean }, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation((data: FormData) => dataService.uploadTarsSystemLogo(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateSystemLogo(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useRemoveTarsSystemLogoMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, void>,
): UseMutationResult<{ success: boolean }, unknown, void> => {
  const queryClient = useQueryClient();
  return useMutation(() => dataService.removeTarsSystemLogo(), {
    ...options,
    onSuccess: (...args) => {
      invalidateSystemLogo(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useImportTarsLicenseMutation = (
  options?: UseMutationOptions<TTarsSystemSettings, unknown, FormData>,
): UseMutationResult<TTarsSystemSettings, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation((data: FormData) => dataService.importTarsLicense(data), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsSystemSettings]);
      options?.onSuccess?.(...args);
    },
  });
};

/**
 * An LDAP change can add, remove or disable pwc_tars accounts and groups, so
 * the user and group listings are refreshed alongside the configurations.
 */
const invalidateSsoConfigs = (queryClient: ReturnType<typeof useQueryClient>): Promise<void> => {
  const configs = queryClient.invalidateQueries([QueryKeys.tarsSsoConfigs]);
  queryClient.invalidateQueries([QueryKeys.tarsWhitelistAccounts]);
  queryClient.invalidateQueries([QueryKeys.tarsUsers]);
  queryClient.invalidateQueries([QueryKeys.tarsUserGroups]);
  return configs;
};

export const useCreateTarsSsoConfigMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, TTarsLdapConfigInput>,
): UseMutationResult<{ success: boolean }, unknown, TTarsLdapConfigInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsLdapConfigInput) => dataService.createTarsSsoConfig(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateSsoConfigs(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

/**
 * Stays loading until the saved configuration has been read back: the whitelist is rewritten
 * whole, so an edit started from the old one would undo this save.
 */
export const useUpdateTarsSsoConfigMutation = (
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { id: string; data: TTarsLdapConfigInput }
  >,
): UseMutationResult<{ success: boolean }, unknown, { id: string; data: TTarsLdapConfigInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsLdapConfigInput }) =>
      dataService.updateTarsSsoConfig(id, data),
    {
      ...options,
      onSuccess: async (...args) => {
        options?.onSuccess?.(...args);
        await invalidateSsoConfigs(queryClient);
      },
    },
  );
};

export const useDeleteTarsSsoConfigMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsSsoConfig(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateSsoConfigs(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useTestTarsSsoConnectionMutation = (
  options?: UseMutationOptions<
    { message: string },
    unknown,
    { config_id?: string } & TTarsLdapConfigInput
  >,
): UseMutationResult<
  { message: string },
  unknown,
  { config_id?: string } & TTarsLdapConfigInput
> => {
  return useMutation((data) => dataService.testTarsSsoConnection(data), options);
};

export const useTarsLdapTreeMutation = (
  options?: UseMutationOptions<
    TTarsLdapTreeResponse,
    unknown,
    { config_id?: string } & TTarsLdapConfigInput
  >,
): UseMutationResult<
  TTarsLdapTreeResponse,
  unknown,
  { config_id?: string } & TTarsLdapConfigInput
> => {
  return useMutation((data) => dataService.getTarsLdapTree(data), options);
};

export const useTarsSsoWhitelistMutation = (
  options?: UseMutationOptions<
    { users: TTarsWhitelistUser[] },
    unknown,
    { whitelist_users: string } & TTarsLdapConfigInput
  >,
): UseMutationResult<
  { users: TTarsWhitelistUser[] },
  unknown,
  { whitelist_users: string } & TTarsLdapConfigInput
> => {
  return useMutation((data) => dataService.getTarsSsoWhitelist(data), options);
};

/** Refetches even after a failure: a timed-out request can still finish in pwc_tars. */
export const useProvisionTarsAdAccountsMutation = (
  options?: UseMutationOptions<
    TTarsProvisionResponse,
    unknown,
    { id: string; data: TTarsProvisionInput }
  >,
): UseMutationResult<
  TTarsProvisionResponse,
  unknown,
  { id: string; data: TTarsProvisionInput }
> => {
  const queryClient = useQueryClient();
  return useMutation(({ id, data }) => dataService.provisionTarsAdAccounts(id, data), {
    ...options,
    onSettled: (...args) => {
      invalidateUsers(queryClient);
      options?.onSettled?.(...args);
    },
  });
};

export const useImportTarsAdDataMutation = (
  options?: UseMutationOptions<{ message: string }, unknown, { id: string; enableUsers: boolean }>,
): UseMutationResult<{ message: string }, unknown, { id: string; enableUsers: boolean }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, enableUsers }: { id: string; enableUsers: boolean }) =>
      dataService.importTarsAdData(id, enableUsers),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateSsoConfigs(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

/** Read on demand when a saved configuration's group source changes, so it is not cached. */
export const useTarsAdSyncSummaryMutation = (
  options?: UseMutationOptions<TTarsAdSyncSummary, unknown, string>,
): UseMutationResult<TTarsAdSyncSummary, unknown, string> => {
  return useMutation((id: string) => dataService.getTarsAdSyncSummary(id), options);
};

export const useDeleteTarsAdDataMutation = (
  options?: UseMutationOptions<{ message: string }, unknown, string>,
): UseMutationResult<{ message: string }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsAdData(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateSsoConfigs(queryClient);
      queryClient.invalidateQueries([QueryKeys.tarsSyncSchedule]);
      options?.onSuccess?.(...args);
    },
  });
};

export const useSaveTarsSyncScheduleMutation = (
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { id: string; data: TTarsSyncScheduleInput }
  >,
): UseMutationResult<
  { success: boolean },
  unknown,
  { id: string; data: TTarsSyncScheduleInput }
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsSyncScheduleInput }) =>
      dataService.saveTarsSyncSchedule(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsSyncSchedule]);
        queryClient.invalidateQueries([QueryKeys.tarsSsoConfigs]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsSyncScheduleMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsSyncSchedule(id), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsSyncSchedule]);
      queryClient.invalidateQueries([QueryKeys.tarsSsoConfigs]);
      options?.onSuccess?.(...args);
    },
  });
};

export const useCreateTarsTicketMutation = (
  options?: UseMutationOptions<{ ticket: TTarsTicket }, unknown, FormData>,
): UseMutationResult<{ ticket: TTarsTicket }, unknown, FormData> => {
  const queryClient = useQueryClient();
  return useMutation((data: FormData) => dataService.createTarsTicket(data), {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsTickets]);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsTicketMutation = (
  options?: UseMutationOptions<{ ticket: TTarsTicket }, unknown, { id: string; data: FormData }>,
): UseMutationResult<{ ticket: TTarsTicket }, unknown, { id: string; data: FormData }> => {
  const queryClient = useQueryClient();
  return useMutation(({ id, data }) => dataService.updateTarsTicket(id, data), {
    ...options,
    onSuccess: (result, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsTickets]);
      queryClient.invalidateQueries([QueryKeys.tarsTicket, variables.id]);
      options?.onSuccess?.(result, variables, context);
    },
  });
};

/** A reply lands on the Issue Tracker, so only the detail needs re-reading. */
export const useCreateTarsTicketCommentMutation = (
  options?: UseMutationOptions<{ id: string | null }, unknown, { id: string; body: string }>,
): UseMutationResult<{ id: string | null }, unknown, { id: string; body: string }> => {
  const queryClient = useQueryClient();
  return useMutation(({ id, body }) => dataService.createTarsTicketComment(id, body), {
    ...options,
    onSuccess: (result, variables, context) => {
      queryClient.invalidateQueries([QueryKeys.tarsTicket, variables.id]);
      options?.onSuccess?.(result, variables, context);
    },
  });
};

type TokenConfigResponse = { config: TTarsTokenConfig };
type TokenQuotaResponse = { quota: TTarsTokenUserQuota };

/** Every quota surface reads from the same three tables, so they refresh together. */
const invalidateTarsTokenQuotas = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsTokenConfigs]);
  queryClient.invalidateQueries([QueryKeys.tarsTokenQuotas]);
  queryClient.invalidateQueries([QueryKeys.tarsTokenDefaults]);
};

export const useCreateTarsTokenConfigMutation = (
  options?: UseMutationOptions<TokenConfigResponse, unknown, TTarsTokenConfigInput>,
): UseMutationResult<TokenConfigResponse, unknown, TTarsTokenConfigInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsTokenConfigInput) => dataService.createTarsTokenConfig(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsTokenQuotas(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsTokenConfigMutation = (
  options?: UseMutationOptions<
    TokenConfigResponse,
    unknown,
    { id: string; data: TTarsTokenConfigInput }
  >,
): UseMutationResult<TokenConfigResponse, unknown, { id: string; data: TTarsTokenConfigInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsTokenConfigInput }) =>
      dataService.updateTarsTokenConfig(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsTokenQuotas(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsTokenConfigMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsTokenConfig(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsTokenQuotas(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useCreateTarsTokenQuotaMutation = (
  options?: UseMutationOptions<TokenQuotaResponse, unknown, TTarsTokenQuotaInput>,
): UseMutationResult<TokenQuotaResponse, unknown, TTarsTokenQuotaInput> => {
  const queryClient = useQueryClient();
  return useMutation((data: TTarsTokenQuotaInput) => dataService.createTarsTokenQuota(data), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsTokenQuotas(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useUpdateTarsTokenQuotaMutation = (
  options?: UseMutationOptions<
    TokenQuotaResponse,
    unknown,
    { id: string; data: TTarsTokenQuotaInput }
  >,
): UseMutationResult<TokenQuotaResponse, unknown, { id: string; data: TTarsTokenQuotaInput }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, data }: { id: string; data: TTarsTokenQuotaInput }) =>
      dataService.updateTarsTokenQuota(id, data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsTokenQuotas(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useBatchSetTarsTokenQuotasMutation = (
  options?: UseMutationOptions<TTarsTokenQuotaBatchResult, unknown, TTarsTokenQuotaBatchInput>,
): UseMutationResult<TTarsTokenQuotaBatchResult, unknown, TTarsTokenQuotaBatchInput> => {
  const queryClient = useQueryClient();
  return useMutation<TTarsTokenQuotaBatchResult, unknown, TTarsTokenQuotaBatchInput>(
    (data) => dataService.batchSetTarsTokenQuotas(data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsTokenQuotas]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useBatchDeleteTarsTokenQuotasMutation = (
  options?: UseMutationOptions<
    TTarsTokenQuotaBatchDeleteResult,
    unknown,
    TTarsTokenQuotaBatchDeleteInput
  >,
): UseMutationResult<
  TTarsTokenQuotaBatchDeleteResult,
  unknown,
  TTarsTokenQuotaBatchDeleteInput
> => {
  const queryClient = useQueryClient();
  return useMutation<TTarsTokenQuotaBatchDeleteResult, unknown, TTarsTokenQuotaBatchDeleteInput>(
    (data) => dataService.batchDeleteTarsTokenQuotas(data),
    {
      ...options,
      onSuccess: (...args) => {
        queryClient.invalidateQueries([QueryKeys.tarsTokenQuotas]);
        queryClient.invalidateQueries([QueryKeys.tarsMyTokenQuotas]);
        options?.onSuccess?.(...args);
      },
    },
  );
};

export const useDeleteTarsTokenQuotaMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsTokenQuota(id), {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsTokenQuotas(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

/** Upserts the fallback rule for one provider. */
export const useUpdateTarsTokenDefaultMutation = (
  options?: UseMutationOptions<TokenConfigResponse, unknown, TTarsTokenSystemDefaultInput>,
): UseMutationResult<TokenConfigResponse, unknown, TTarsTokenSystemDefaultInput> => {
  const queryClient = useQueryClient();
  return useMutation(
    (data: TTarsTokenSystemDefaultInput) => dataService.updateTarsTokenSystemDefault(data),
    {
      ...options,
      onSuccess: (...args) => {
        invalidateTarsTokenQuotas(queryClient);
        options?.onSuccess?.(...args);
      },
    },
  );
};

type DatabaseResponse = { database: TTarsDatasetDatabase | null };

/**
 * Every connection mutation also changes which knowledge bases may use it, so
 * the knowledge-base dataset views are invalidated alongside the list itself.
 */
const invalidateTarsDatabases = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.tarsDatabases]);
  queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets]);
};

const useDatabaseMutation = <TData, TVariables>(
  mutate: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, unknown, TVariables>,
): UseMutationResult<TData, unknown, TVariables> => {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    ...options,
    onSuccess: (...args) => {
      invalidateTarsDatabases(queryClient);
      options?.onSuccess?.(...args);
    },
  });
};

export const useCreateTarsDatabaseMutation = (
  options?: UseMutationOptions<DatabaseResponse, unknown, TTarsDatabaseInput>,
): UseMutationResult<DatabaseResponse, unknown, TTarsDatabaseInput> =>
  useDatabaseMutation((data: TTarsDatabaseInput) => dataService.createTarsDatabase(data), options);

/** Creates a connection from an uploaded SQLite file (`multipart/form-data`). */
export const useUploadTarsSqliteDatabaseMutation = (
  options?: UseMutationOptions<DatabaseResponse, unknown, FormData>,
): UseMutationResult<DatabaseResponse, unknown, FormData> =>
  useDatabaseMutation((data: FormData) => dataService.uploadTarsSqliteDatabase(data), options);

export const useUpdateTarsDatabaseMutation = (
  options?: UseMutationOptions<DatabaseResponse, unknown, { id: string; data: TTarsDatabaseInput }>,
): UseMutationResult<DatabaseResponse, unknown, { id: string; data: TTarsDatabaseInput }> =>
  useDatabaseMutation(
    ({ id, data }: { id: string; data: TTarsDatabaseInput }) =>
      dataService.updateTarsDatabase(id, data),
    options,
  );

export const useDeleteTarsDatabaseMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> =>
  useDatabaseMutation((id: string) => dataService.deleteTarsDatabase(id), options);

/**
 * Opens the connection and lists its tables and views. Not a cache mutation —
 * it uses `useMutation` because it is an explicit, on-demand action.
 */
export const useTestTarsDatabaseConnectionMutation = (
  options?: UseMutationOptions<
    TTarsDatabaseConnectionTest,
    unknown,
    TTarsDatabaseInput & { databaseId?: string }
  >,
): UseMutationResult<
  TTarsDatabaseConnectionTest,
  unknown,
  TTarsDatabaseInput & { databaseId?: string }
> =>
  useMutation(
    (data: TTarsDatabaseInput & { databaseId?: string }) =>
      dataService.testTarsDatabaseConnection(data),
    options,
  );

type FileSystemResponse = { fileSystem: TTarsFileSystemSource | null };

/**
 * A document group's grants decide which knowledge bases may import from it,
 * so the knowledge-base dataset views are invalidated alongside the list.
 */
const useFileSystemMutation = <TData, TVariables>(
  mutate: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, unknown, TVariables>,
): UseMutationResult<TData, unknown, TVariables> => {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsFileSystems]);
      queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets]);
      options?.onSuccess?.(...args);
    },
  });
};

export const useCreateTarsFileSystemMutation = (
  options?: UseMutationOptions<FileSystemResponse, unknown, TTarsFileSystemInput>,
): UseMutationResult<FileSystemResponse, unknown, TTarsFileSystemInput> =>
  useFileSystemMutation(
    (data: TTarsFileSystemInput) => dataService.createTarsFileSystem(data),
    options,
  );

export const useUpdateTarsFileSystemMutation = (
  options?: UseMutationOptions<
    FileSystemResponse,
    unknown,
    { id: string; data: TTarsFileSystemInput }
  >,
): UseMutationResult<FileSystemResponse, unknown, { id: string; data: TTarsFileSystemInput }> =>
  useFileSystemMutation(
    ({ id, data }: { id: string; data: TTarsFileSystemInput }) =>
      dataService.updateTarsFileSystem(id, data),
    options,
  );

export const useDeleteTarsFileSystemMutation = (
  options?: UseMutationOptions<{ success: boolean }, unknown, string>,
): UseMutationResult<{ success: boolean }, unknown, string> =>
  useFileSystemMutation((id: string) => dataService.deleteTarsFileSystem(id), options);

/**
 * Opens the connection and lists what the share holds. Not a cache mutation —
 * it uses `useMutation` because it is an explicit, on-demand action.
 */
export const useTestTarsFileSystemConnectionMutation = (
  options?: UseMutationOptions<TTarsFileSystemConnectionTest, unknown, TTarsFileSystemTestInput>,
): UseMutationResult<TTarsFileSystemConnectionTest, unknown, TTarsFileSystemTestInput> =>
  useMutation(
    (data: TTarsFileSystemTestInput) => dataService.testTarsFileSystemConnection(data),
    options,
  );

/**
 * The 外部網站 master page reaches the same pwc_tars datasets the knowledge-base
 * detail page does, so both caches are invalidated after every change.
 */
const useWebsiteSourceMutation = <TData, TVariables>(
  mutate: (variables: TVariables) => Promise<TData>,
  options?: UseMutationOptions<TData, unknown, TVariables>,
): UseMutationResult<TData, unknown, TVariables> => {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    ...options,
    /** Multi-base saves and deletes can fail part-way, after some calls landed. */
    onSettled: (...args) => {
      queryClient.invalidateQueries([QueryKeys.tarsWebsites]);
      queryClient.invalidateQueries([QueryKeys.tarsKnowledgeBaseDatasets]);
      options?.onSettled?.(...args);
    },
  });
};

export interface TarsWebsiteBindingsInput {
  /** Absent for a new website. */
  id?: string;
  name: string;
  url: string;
  description?: string;
  enabled: boolean;
  knowledgeBaseIds: string[];
  /**
   * Chosen on create only. An edit leaves them out, so a base bound later is
   * split with the settings pwc_tars stored on the site.
   */
  chunkSize?: number;
  chunkOverlap?: number;
}

export interface TarsWebsiteBindingsResult {
  /** Knowledge bases whose import failed; the others were saved. */
  failed: string[];
}

/**
 * Creates or edits a website together with its knowledge-base bindings.
 *
 * Each import crawls and embeds inside its own request, so the bases are
 * imported one call at a time from here rather than in one long server request.
 * On edit, pwc_tars unbinds the removed bases and reports the added ones.
 */
export const useSaveTarsWebsiteBindingsMutation = (
  options?: UseMutationOptions<TarsWebsiteBindingsResult, unknown, TarsWebsiteBindingsInput>,
): UseMutationResult<TarsWebsiteBindingsResult, unknown, TarsWebsiteBindingsInput> =>
  useWebsiteSourceMutation(async (input: TarsWebsiteBindingsInput) => {
    const { id, knowledgeBaseIds, ...website } = input;

    if (id == null && knowledgeBaseIds.length === 0) {
      await dataService.createTarsWebsiteSource(website);
      return { failed: [] };
    }

    const toImport =
      id != null
        ? (
            await dataService.updateTarsWebsiteSource(id, {
              name: website.name,
              description: website.description,
              knowledgeBaseIds,
            })
          ).kbIdsToImport
        : knowledgeBaseIds;

    const failed: string[] = [];
    for (const knowledgeBaseId of toImport) {
      try {
        await dataService.createTarsWebsiteSource({ ...website, knowledgeBaseId });
      } catch {
        failed.push(knowledgeBaseId);
      }
    }
    return { failed };
  }, options);

export const useDeleteTarsWebsiteSourceMutation = (
  options?: UseMutationOptions<
    { success: boolean },
    unknown,
    { id: string; knowledgeBaseIds: string[] }
  >,
): UseMutationResult<{ success: boolean }, unknown, { id: string; knowledgeBaseIds: string[] }> =>
  useWebsiteSourceMutation(
    async ({ id, knowledgeBaseIds }: { id: string; knowledgeBaseIds: string[] }) => {
      if (knowledgeBaseIds.length === 0) {
        return dataService.deleteTarsWebsiteSource(id, null);
      }
      for (const knowledgeBaseId of knowledgeBaseIds) {
        await dataService.deleteTarsWebsiteSource(id, knowledgeBaseId);
      }
      return { success: true };
    },
    options,
  );

/** Each call mints a new one-time ticket, so this is a mutation rather than a cached query. */
export const useTarsWorkflowTicketMutation = (
  options?: UseMutationOptions<TTarsWorkflowTicket, unknown, TTarsWorkflowActAs | undefined>,
): UseMutationResult<TTarsWorkflowTicket, unknown, TTarsWorkflowActAs | undefined> =>
  useMutation((actAs?: TTarsWorkflowActAs) => dataService.createTarsWorkflowTicket(actAs), options);

/** Replaces a Workflow project's share list; the dialog's query takes the saved list. */
export const useSaveTarsWorkflowSharesMutation = (
  projectId: string,
  options?: UseMutationOptions<
    TTarsWorkflowSharesResponse,
    unknown,
    TTarsWorkflowSharesSaveRequest
  >,
): UseMutationResult<TTarsWorkflowSharesResponse, unknown, TTarsWorkflowSharesSaveRequest> => {
  const queryClient = useQueryClient();
  return useMutation(
    (body: TTarsWorkflowSharesSaveRequest) => dataService.saveTarsWorkflowShares(projectId, body),
    {
      ...options,
      onSuccess: (data, variables, context) => {
        queryClient.setQueryData([QueryKeys.tarsWorkflowShares, projectId], data);
        options?.onSuccess?.(data, variables, context);
      },
    },
  );
};

export const useClearTarsMemoriesMutation = () => {
  const queryClient = useQueryClient();
  return useMutation(() => dataService.clearTarsMemories(), {
    onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsMemories]),
  });
};

export const useCreateTarsMemoryMutation = () => {
  const queryClient = useQueryClient();
  return useMutation((content: string) => dataService.createTarsMemory(content), {
    onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsMemories]),
  });
};

/** Edits one memory. Every outcome refetches: an edit replaces the record's id, and a stale id means the list moved on. */
export const useUpdateTarsMemoryMutation = () => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, content }: { id: string; content: string }) => dataService.updateTarsMemory(id, content),
    { onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsMemories]) },
  );
};

export const useDeleteTarsMemoryMutation = () => {
  const queryClient = useQueryClient();
  return useMutation((id: string) => dataService.deleteTarsMemory(id), {
    onSettled: () => queryClient.invalidateQueries([QueryKeys.tarsMemories]),
  });
};

export const useUpdateTarsMemoryPreferencesMutation = () => {
  const queryClient = useQueryClient();
  return useMutation(
    (memoryAutoUpdate: boolean) => dataService.updateTarsMemoryPreferences({ memoryAutoUpdate }),
    { onSettled: () => queryClient.invalidateQueries([QueryKeys.user]) },
  );
};
