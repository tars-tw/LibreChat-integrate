import { useQuery, useQueries } from '@tanstack/react-query';
import { QueryKeys, dataService, TARS_FILE_SYSTEM_LINK_CANCELING } from 'librechat-data-provider';
import type {
  TTarsMemory,
  TTarsDomain,
  TTarsPrompt,
  TTarsChunk,
  TTarsUser,
  TTarsSysConfig,
  TTarsModelProfile,
  TTarsModelProfilesResponse,
  TTarsLiteLLMMirror,
  TTarsPrincipalInfo,
  TTarsModelPermission,
  TTarsModelPermissionsResponse,
  TTarsModelAssigneesResponse,
  TTarsMcpDirectToolsResponse,
  TTarsMcpServer,
  TTarsModelOptions,
  TTarsModelsResponse,
  TTarsModelsVersionResponse,
  TTarsChunksResponse,
  TTarsDomainsResponse,
  TTarsKnowledgeBase,
  TTarsKnowledgeBasesResponse,
  TTarsKnowledgeBaseModelBindings,
  TTarsKnowledgeBaseDatasets,
  TTarsDataSecurityAssignment,
  TTarsDataSecurityAssignmentsResponse,
  TTarsKnowledgeBaseChatAssigneesResponse,
  TTarsDownloadSettingsResponse,
  TTarsSourceAccessResponse,
  TTarsDownloadSetting,
  TTarsChatKnowledgeBase,
  TTarsChatKnowledgeBasesResponse,
  TTarsDatabaseTables,
  TTarsDatabasesResponse,
  TTarsWebsiteChunkPage,
  TTarsWhitelistAccountsResponse,
  TTarsSchedule,
  TTarsDatabasePrompt,
  TTarsFileSystemSource,
  TTarsFileSystemFolder,
  TTarsFileListingFilter,
  TTarsFileSystemsResponse,
  TTarsFileSystemFileListing,
  TTarsWebsitesResponse,
  TTarsMcpUserServer,
  TTarsPromptsResponse,
  TTarsDomainPrepareData,
  TTarsPluginToolsResponse,
  TTarsSysConfigsResponse,
  TTarsUsersResponse,
  TTarsUserPrepareData,
  TTarsGroupPrepareData,
  TTarsRolePrepareData,
  TTarsSsoConfig,
  TTarsSsoConfigsResponse,
  TTarsSystemSettings,
  TTarsSyncSchedule,
  TTarsSyncScheduleResponse,
  TTarsMcpLog,
  TTarsMcpLogsResponse,
  TTarsMcpSystemVariable,
  TTarsMcpSystemVariablesResponse,
  TTarsMcpServersResponse,
  TTarsMcpDomainServer,
  TTarsMcpUserSettingsResponse,
  TTarsMcpOAuthStatus,
  TTarsMcpUserOAuthResponse,
  TTarsMcpPermission,
  TTarsMcpPrincipalType,
  TTarsMcpPermissionsResponse,
  TTarsMcpPermissionPrincipal,
  TTarsMcpPermissionPrincipalsResponse,
  TTarsMcpServerPermission,
  TTarsMcpServerPermissionsResponse,
  TTarsMcpDomainToolsResponse,
  TTarsActionLog,
  TTarsActionLogPage,
  TTarsActionLogQuery,
  TTarsActionLogOptionsResponse,
  TTarsAuditQuery,
  TTarsAuditReport,
  TTarsAuditOptionsResponse,
  TTarsMessageTrace,
  TTarsReplaySource,
  TTarsTicket,
  TTarsTicketDetail,
  TTarsTicketsResponse,
  TTarsTicketResponse,
  TTarsTicketOptionsResponse,
  TTarsUsageQuery,
  TTarsProviderUsage,
  TTarsTokenPrepareData,
  TTarsTokenConfigFilters,
  TTarsTokenQuotaFilters,
  TTarsTokenConfigsResponse,
  TTarsTokenQuotasResponse,
  TTarsTokenDefaultsResponse,
  TTarsTokenUsersResponse,
  TTarsTokenReportRange,
  TTarsTokenReportOverview,
  TTarsTokenReportMembersQuery,
  TTarsTokenReportMembersResponse,
  TTarsTokenReportUserQuery,
  TTarsTokenReportUserResponse,
  TTarsTokenReportProvidersQuery,
  TTarsTokenReportProvidersResponse,
  TTarsMyTokenQuotasResponse,
  TTarsEmbeddingUsageQuery,
  TTarsEmbeddingUsageSummary,
  TTarsMessageEmbeddingUsage,
  TTarsReleaseNote,
  TTarsReleaseNotesResponse,
  TTarsWorkflowAccount,
  TTarsWorkflowAccountsResponse,
  TTarsWorkflowSharesResponse,
  TTarsScheduleLimit,
} from 'librechat-data-provider';
import type { QueryClient, UseQueryOptions, QueryObserverResult } from '@tanstack/react-query';
import { useGetStartupConfig } from '../Endpoints';

/** pwc_tars document status: 0 uploaded, 1 processing, 2 completed, 4 failed. */
const PROCESSING_STATUSES = new Set([0, 1]);

/** Whether pwc_tars is still changing these datasets in the background. */
const hasUnsettledDatasets = (data?: TTarsKnowledgeBaseDatasets): boolean =>
  (data?.documents ?? []).some((doc) => PROCESSING_STATUSES.has(doc.status)) ||
  (data?.file_systems ?? []).some(
    (link) => link.is_importing === true || link.status === TARS_FILE_SYSTEM_LINK_CANCELING,
  );

const adminQueryOptions = {
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  refetchOnMount: false,
} as const;

/**
 * Chat-shell queries mount on every page load, including deployments without pwc_tars,
 * where each would be a wasted round trip on the path to the first paint.
 */
const useTarsEnabled = (): boolean => useGetStartupConfig().data?.tarsAuth === true;

/**
 * Lists the pwc_tars specialized brains (專用腦) the authenticated user may
 * access. Returns [] for non-tars users or when the integration is unconfigured.
 */
export const useTarsDomainsQuery = (
  config?: UseQueryOptions<TTarsDomainsResponse, unknown, TTarsDomain[]>,
): QueryObserverResult<TTarsDomain[]> => {
  const tarsEnabled = useTarsEnabled();
  return useQuery<TTarsDomainsResponse, unknown, TTarsDomain[]>(
    [QueryKeys.tarsDomains],
    () => dataService.getTarsDomains(),
    {
      select: (data) => data.domains ?? [],
      ...adminQueryOptions,
      ...config,
      enabled: tarsEnabled && (config?.enabled ?? true),
    },
  );
};

/**
 * Admin: the pwc_tars plugin tools (tars_tool_sdk) found in the plugin folders,
 * for the brain editor's per-plugin switches.
 */
export const useTarsPluginToolsQuery = (
  config?: UseQueryOptions<TTarsPluginToolsResponse>,
): QueryObserverResult<TTarsPluginToolsResponse> => {
  return useQuery<TTarsPluginToolsResponse>(
    [QueryKeys.tarsPluginTools],
    () => dataService.getTarsPluginTools(),
    { ...adminQueryOptions, ...config },
  );
};

/** Admin: all domains, knowledge bases and roles for the domain editor. */
export const useTarsDomainPrepareDataQuery = (
  config?: UseQueryOptions<TTarsDomainPrepareData>,
): QueryObserverResult<TTarsDomainPrepareData> => {
  return useQuery<TTarsDomainPrepareData>(
    [QueryKeys.tarsDomainPrepareData],
    () => dataService.getTarsDomainPrepareData(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: knowledge bases plus the users and groups the access pickers offer.
 * Shares a cache key with `useTarsKnowledgeBasesQuery`, so the two hooks cost
 * one request between them.
 */
export const useTarsKnowledgeBaseOverviewQuery = (
  config?: UseQueryOptions<TTarsKnowledgeBasesResponse>,
): QueryObserverResult<TTarsKnowledgeBasesResponse> => {
  return useQuery<TTarsKnowledgeBasesResponse>(
    [QueryKeys.tarsKnowledgeBases],
    () => dataService.getTarsKnowledgeBases(),
    { ...adminQueryOptions, ...config },
  );
};

/** The rerank / LLM models one knowledge base may be bound to. */
export const useTarsKnowledgeBaseModelBindingsQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<TTarsKnowledgeBaseModelBindings>,
): QueryObserverResult<TTarsKnowledgeBaseModelBindings> => {
  return useQuery<TTarsKnowledgeBaseModelBindings>(
    [QueryKeys.tarsKnowledgeBaseModelBindings, knowledgeBaseId],
    () => dataService.getTarsKnowledgeBaseModelBindings(knowledgeBaseId ?? ''),
    { enabled: knowledgeBaseId != null && knowledgeBaseId !== '', ...adminQueryOptions, ...config },
  );
};

/**
 * Every dataset in a knowledge base, plus the system upload limits.
 *
 * Polls while anything is still ingesting: pwc_tars processes uploads,
 * crawls and document-group syncs on background threads, so the statuses
 * only settle after the request that started them has long returned.
 */
export const useTarsKnowledgeBaseDatasetsQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<TTarsKnowledgeBaseDatasets>,
): QueryObserverResult<TTarsKnowledgeBaseDatasets> => {
  return useQuery<TTarsKnowledgeBaseDatasets>(
    [QueryKeys.tarsKnowledgeBaseDatasets, knowledgeBaseId],
    () => dataService.getTarsKnowledgeBaseDatasets(knowledgeBaseId ?? ''),
    {
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      refetchOnWindowFocus: false,
      refetchInterval: (data) => (hasUnsettledDatasets(data) ? 5000 : false),
      ...config,
    },
  );
};

/** Every data security level of a knowledge base with its assignees; also the level dropdowns' options. */
export const useTarsKnowledgeBaseSecurityQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<
    TTarsDataSecurityAssignmentsResponse,
    unknown,
    TTarsDataSecurityAssignment[]
  >,
): QueryObserverResult<TTarsDataSecurityAssignment[]> => {
  return useQuery<TTarsDataSecurityAssignmentsResponse, unknown, TTarsDataSecurityAssignment[]>(
    [QueryKeys.tarsKnowledgeBaseSecurity, knowledgeBaseId],
    () => dataService.getTarsKnowledgeBaseSecurity(knowledgeBaseId ?? ''),
    {
      select: (data) => data.assignments ?? [],
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      refetchOnWindowFocus: false,
      ...config,
    },
  );
};

/** The knowledge bases the user may use in chat, for the agent builder's pickers. */
export const useTarsChatKnowledgeBasesQuery = (
  config?: UseQueryOptions<TTarsChatKnowledgeBasesResponse, unknown, TTarsChatKnowledgeBase[]>,
): QueryObserverResult<TTarsChatKnowledgeBase[]> =>
  useQuery<TTarsChatKnowledgeBasesResponse, unknown, TTarsChatKnowledgeBase[]>(
    [QueryKeys.tarsChatKnowledgeBases],
    () => dataService.getTarsChatKnowledgeBases(),
    {
      select: (data) => data.knowledgeBases ?? [],
      refetchOnWindowFocus: false,
      ...config,
    },
  );

/**
 * Who may use one knowledge base in chat (`km_permission`), disabled principals included.
 * Readable by an admin or one of the knowledge base's managers.
 */
export const useTarsKnowledgeBaseChatAssigneesQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<TTarsKnowledgeBaseChatAssigneesResponse, unknown, TTarsPrincipalInfo[]>,
): QueryObserverResult<TTarsPrincipalInfo[]> => {
  return useQuery<TTarsKnowledgeBaseChatAssigneesResponse, unknown, TTarsPrincipalInfo[]>(
    [QueryKeys.tarsKnowledgeBaseChatPermissions, knowledgeBaseId],
    () => dataService.getTarsKnowledgeBaseChatPermissions(knowledgeBaseId ?? ''),
    {
      select: (data) => data.principals ?? [],
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      refetchOnWindowFocus: false,
      ...config,
    },
  );
};

/**
 * A knowledge base's download settings (its own, its document groups', its files'); a target
 * not listed follows the level above. Readable by an admin or one of its managers.
 */
export const useTarsKnowledgeBaseDownloadSettingsQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<TTarsDownloadSettingsResponse, unknown, TTarsDownloadSetting[]>,
): QueryObserverResult<TTarsDownloadSetting[]> => {
  return useQuery<TTarsDownloadSettingsResponse, unknown, TTarsDownloadSetting[]>(
    [QueryKeys.tarsKnowledgeBaseDownloadPermissions, knowledgeBaseId],
    () => dataService.getTarsKnowledgeBaseDownloadPermissions(knowledgeBaseId ?? ''),
    {
      select: (data) => data.settings ?? [],
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      refetchOnWindowFocus: false,
      ...config,
    },
  );
};

/** The relay re-decides every download; the links an answer shows may lag a change this long. */
const SOURCE_ACCESS_STALE_MS = 30_000;

/**
 * Which of an answer's cited-file links the signed-in user may download now (file, document
 * group and knowledge-base settings, then the agent's 參考資料下載 switch). Asks nothing for
 * an answer without links.
 */
export const useTarsSourceAccessQuery = (
  links: readonly string[],
): QueryObserverResult<ReadonlySet<string>> => {
  return useQuery<TTarsSourceAccessResponse, unknown, ReadonlySet<string>>(
    [QueryKeys.tarsSourceAccess, ...links],
    () => dataService.getTarsSourceAccess([...links]),
    {
      select: (data) => new Set(data.allowed ?? []),
      enabled: links.length > 0,
      staleTime: SOURCE_ACCESS_STALE_MS,
      refetchOnWindowFocus: false,
    },
  );
};

/**
 * Recurring dataset refreshes. Omitting the knowledge base asks for every one
 * the caller may see, which is what the standalone schedule page wants.
 *
 * Polls while any job is running, since pwc_tars advances `last_status` on a
 * scheduler thread long after the request that started it returned.
 */
export const useTarsSchedulesQuery = (
  knowledgeBaseId?: string,
  config?: UseQueryOptions<{ schedules: TTarsSchedule[] }, unknown, TTarsSchedule[]>,
): QueryObserverResult<TTarsSchedule[]> => {
  return useQuery<{ schedules: TTarsSchedule[] }, unknown, TTarsSchedule[]>(
    [QueryKeys.tarsSchedules, knowledgeBaseId ?? 'all'],
    () => dataService.getTarsSchedules(knowledgeBaseId),
    {
      select: (data) => data.schedules ?? [],
      refetchOnWindowFocus: false,
      refetchInterval: (data) =>
        (data ?? []).some((schedule) => schedule.last_status === 'running') ? 5000 : false,
      ...config,
    },
  );
};

/** The shortest interval pwc_tars allows for one source, from its file count. */
export const useTarsScheduleLimitQuery = (
  params: {
    knowledgeBaseId: string;
    datasetType?: string;
    datasetId?: string;
    associationId?: string | null;
  },
  config?: UseQueryOptions<TTarsScheduleLimit>,
): QueryObserverResult<TTarsScheduleLimit> => {
  const { knowledgeBaseId, datasetType = '', datasetId = '', associationId } = params;
  return useQuery<TTarsScheduleLimit>(
    [QueryKeys.tarsScheduleLimit, knowledgeBaseId, datasetType, datasetId, associationId ?? ''],
    () =>
      dataService.getTarsScheduleLimit({
        knowledgeBaseId,
        datasetType,
        datasetId,
        associationId,
      }),
    {
      enabled: knowledgeBaseId !== '' && datasetType !== '' && datasetId !== '',
      refetchOnWindowFocus: false,
      refetchOnMount: 'always',
      ...config,
    },
  );
};

/** Every crawled chunk of one website dataset. Unpaged, like the document one. */
export const useTarsWebsiteChunksQuery = (
  knowledgeBaseId: string,
  websiteId?: string | null,
  config?: UseQueryOptions<TTarsWebsiteChunkPage>,
): QueryObserverResult<TTarsWebsiteChunkPage> => {
  return useQuery<TTarsWebsiteChunkPage>(
    [QueryKeys.tarsWebsiteChunks, knowledgeBaseId, websiteId],
    () => dataService.getTarsWebsiteChunks(knowledgeBaseId, websiteId ?? ''),
    { enabled: websiteId != null && websiteId !== '', ...adminQueryOptions, ...config },
  );
};

/** The tables a connection exposes, and which are already bound. */
export const useTarsDatabaseTablesQuery = (
  knowledgeBaseId: string,
  databaseId?: string | null,
  config?: UseQueryOptions<TTarsDatabaseTables>,
): QueryObserverResult<TTarsDatabaseTables> => {
  return useQuery<TTarsDatabaseTables>(
    [QueryKeys.tarsDatabaseTables, knowledgeBaseId, databaseId],
    () => dataService.getTarsDatabaseTables(knowledgeBaseId, databaseId ?? ''),
    {
      enabled: databaseId != null && databaseId !== '',
      /** Opening a real connection is slow; do not repeat it on a focus change. */
      refetchOnWindowFocus: false,
      retry: false,
      ...config,
    },
  );
};

/** The schema description the text-to-SQL prompt is built from. */
export const useTarsDatabasePromptQuery = (
  knowledgeBaseId: string,
  databaseId?: string | null,
  config?: UseQueryOptions<TTarsDatabasePrompt>,
): QueryObserverResult<TTarsDatabasePrompt> => {
  return useQuery<TTarsDatabasePrompt>(
    [QueryKeys.tarsDatabasePrompt, knowledgeBaseId, databaseId],
    () => dataService.getTarsDatabasePrompt(knowledgeBaseId, databaseId ?? ''),
    { enabled: databaseId != null && databaseId !== '', ...adminQueryOptions, ...config },
  );
};

/** File servers this knowledge base may import a document group from. */
export const useTarsFileSystemSourcesQuery = (
  knowledgeBaseId?: string | null,
  config?: UseQueryOptions<{ sources: TTarsFileSystemSource[] }, unknown, TTarsFileSystemSource[]>,
): QueryObserverResult<TTarsFileSystemSource[]> => {
  return useQuery<{ sources: TTarsFileSystemSource[] }, unknown, TTarsFileSystemSource[]>(
    [QueryKeys.tarsFileSystemSources, knowledgeBaseId],
    () => dataService.getTarsFileSystemSources(knowledgeBaseId ?? ''),
    {
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      select: (data) => data.sources ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Reading a remote folder is slow and may fail on a locked folder; neither is worth repeating. */
const remoteFolderOptions = { refetchOnWindowFocus: false, retry: false } as const;

/**
 * The files of one folder of a group, for picking what to import; asked for
 * only once `fileSystemId` is given. Past MAX_FILES_LIMIT, counting only files
 * inside the filter's update dates, it says how many it found instead of
 * listing them.
 */
export const useTarsFileSystemFilesQuery = (
  knowledgeBaseId: string,
  fileSystemId: string | null | undefined,
  filter: TTarsFileListingFilter,
  config?: UseQueryOptions<TTarsFileSystemFileListing>,
): QueryObserverResult<TTarsFileSystemFileListing> => {
  return useQuery<TTarsFileSystemFileListing>(
    [QueryKeys.tarsFileSystemFiles, knowledgeBaseId, fileSystemId, filter],
    () => dataService.getTarsFileSystemFiles(knowledgeBaseId, fileSystemId ?? '', filter),
    { enabled: fileSystemId != null && fileSystemId !== '', ...remoteFolderOptions, ...config },
  );
};

/** One folder of a group, one level deep, for choosing the folder to bind. */
export const useTarsFileSystemFolderQuery = (
  knowledgeBaseId: string,
  fileSystemId: string | null | undefined,
  folder: string,
  config?: UseQueryOptions<TTarsFileSystemFolder>,
): QueryObserverResult<TTarsFileSystemFolder> => {
  return useQuery<TTarsFileSystemFolder>(
    [QueryKeys.tarsFileSystemFolder, knowledgeBaseId, fileSystemId, folder],
    () => dataService.getTarsFileSystemFolder(knowledgeBaseId, fileSystemId ?? '', folder),
    { enabled: fileSystemId != null && fileSystemId !== '', ...remoteFolderOptions, ...config },
  );
};

/** Admin: knowledge bases with per-type dataset counts. */
export const useTarsKnowledgeBasesQuery = (
  config?: UseQueryOptions<{ knowledgeBases: TTarsKnowledgeBase[] }, unknown, TTarsKnowledgeBase[]>,
): QueryObserverResult<TTarsKnowledgeBase[]> => {
  return useQuery<{ knowledgeBases: TTarsKnowledgeBase[] }, unknown, TTarsKnowledgeBase[]>(
    [QueryKeys.tarsKnowledgeBases],
    () => dataService.getTarsKnowledgeBases(),
    {
      select: (data) => data.knowledgeBases ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Chunks of a document. Disabled until a `documentId` is known. */
export const useTarsDocumentChunksQuery = (
  documentId?: string | null,
  config?: UseQueryOptions<TTarsChunksResponse, unknown, TTarsChunk[]>,
): QueryObserverResult<TTarsChunk[]> => {
  return useQuery<TTarsChunksResponse, unknown, TTarsChunk[]>(
    [QueryKeys.tarsDocumentChunks, documentId],
    () => dataService.getTarsDocumentChunks(documentId ?? ''),
    {
      enabled: !!documentId,
      select: (data) => data.chunks ?? [],
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...config,
    },
  );
};

/**
 * The three-tier "我的提示" list (personal + specialized brain + its knowledge
 * bases) for the given brain. Disabled until a `domainId` is known.
 */
export const useTarsPromptsQuery = (
  domainId?: string | null,
  config?: UseQueryOptions<TTarsPromptsResponse>,
): QueryObserverResult<TTarsPromptsResponse> => {
  return useQuery<TTarsPromptsResponse>(
    [QueryKeys.tarsPrompts, domainId],
    () => dataService.getTarsPrompts(domainId ?? undefined),
    {
      enabled: !!domainId,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...config,
    },
  );
};

/**
 * The chat's "我的提示" (composer panel, `/` commands, side panel): the selected agent's own
 * prompts, those of the knowledge bases the agent's 知識庫檢索 picked, and personal prompts,
 * limited server-side to the agent the user may view and the knowledge bases they may use in
 * chat. Keyed under `tarsPrompts`, so every prompt edit refreshes it.
 */
export const useTarsChatPromptsQuery = (
  knowledgeBaseIds: readonly string[],
  agentId: string | null,
  config?: UseQueryOptions<TTarsPromptsResponse>,
): QueryObserverResult<TTarsPromptsResponse> => {
  const ids = [...knowledgeBaseIds].sort();
  return useQuery<TTarsPromptsResponse>(
    [QueryKeys.tarsPrompts, 'chat', ids.join(','), agentId ?? ''],
    () => dataService.getTarsChatPrompts(ids, agentId),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...config,
    },
  );
};

/**
 * The user's personal "我的提示" (`prompt` table) — the tier the prompts
 * management page reads and writes. Omitting the brain makes the backend skip
 * the specialized-brain and knowledge-base tiers.
 */
export const useTarsPersonalPromptsQuery = (
  config?: UseQueryOptions<TTarsPromptsResponse>,
): QueryObserverResult<TTarsPromptsResponse> =>
  useTarsPromptsQuery(null, { enabled: true, ...config });

/**
 * Admin: one knowledge base's own prompts (`prompt_to_knowledge_base`), for
 * the knowledge-base manager's "提示詞管理" dialog. Shares the `tarsPrompts`
 * key prefix so the create/update/delete mutations' broad invalidation
 * already covers it.
 */
export const useTarsKnowledgeBasePromptsQuery = (
  knowledgeBaseId: string | null,
  config?: UseQueryOptions<{ prompts: TTarsPrompt[] }, unknown, TTarsPrompt[]>,
): QueryObserverResult<TTarsPrompt[]> => {
  return useQuery<{ prompts: TTarsPrompt[] }, unknown, TTarsPrompt[]>(
    [QueryKeys.tarsPrompts, 'knowledge-base', knowledgeBaseId],
    () => dataService.getTarsKnowledgeBasePrompts(knowledgeBaseId as string),
    {
      select: (data) => data.prompts ?? [],
      enabled: knowledgeBaseId != null && knowledgeBaseId !== '',
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * A saved agent's own prompts (`prompt_to_agent`), for its prompt management page.
 * The server answers 403 unless the caller may edit the agent, so no retry.
 */
export const useTarsAgentPromptsQuery = (
  agentId: string | null,
  config?: UseQueryOptions<{ prompts: TTarsPrompt[] }, unknown, TTarsPrompt[]>,
): QueryObserverResult<TTarsPrompt[]> => {
  return useQuery<{ prompts: TTarsPrompt[] }, unknown, TTarsPrompt[]>(
    [QueryKeys.tarsPrompts, 'agent', agentId],
    () => dataService.getTarsAgentPrompts(agentId as string),
    {
      select: (data) => data.prompts ?? [],
      enabled: agentId != null && agentId !== '',
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...config,
    },
  );
};

/** Admin: every pwc_tars sys_config row (系統參數設定 filters on `is_displayed`). */
export const useTarsSysConfigsQuery = (
  config?: UseQueryOptions<TTarsSysConfigsResponse, unknown, TTarsSysConfig[]>,
): QueryObserverResult<TTarsSysConfig[]> => {
  return useQuery<TTarsSysConfigsResponse, unknown, TTarsSysConfig[]>(
    [QueryKeys.tarsSysConfigs],
    () => dataService.getTarsSysConfigs(),
    {
      select: (data) => data.sysConfigs ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: pwc_tars MCP servers (openapi / custom_api / external / builtin). */
export const useTarsMcpServersQuery = (
  config?: UseQueryOptions<TTarsMcpServersResponse, unknown, TTarsMcpServer[]>,
): QueryObserverResult<TTarsMcpServer[]> => {
  return useQuery<TTarsMcpServersResponse, unknown, TTarsMcpServer[]>(
    [QueryKeys.tarsMcpServers],
    () => dataService.getTarsMcpServers(),
    {
      select: (data) => data.servers ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: one pwc_tars MCP server's detail, including its `mcp_tools` rows. */
export const useTarsMcpServerQuery = (
  serverId: string | null,
  config?: UseQueryOptions<{ server: TTarsMcpServer }, unknown, TTarsMcpServer | null>,
): QueryObserverResult<TTarsMcpServer | null> => {
  return useQuery<{ server: TTarsMcpServer }, unknown, TTarsMcpServer | null>(
    [QueryKeys.tarsMcpServers, serverId],
    () => dataService.getTarsMcpServer(serverId as string),
    {
      select: (data) => data.server ?? null,
      enabled: serverId != null,
      ...adminQueryOptions,
      ...config,
    },
  );
};

export const tarsMcpDirectToolsKey = (serverId: string) =>
  [QueryKeys.tarsMcpServers, serverId, 'direct-tools'] as const;

/** Admin: an OIDC server's tools from the admin's own connection, with its allow-list. */
export const useTarsMcpDirectToolsQuery = (
  serverId: string,
  config?: UseQueryOptions<TTarsMcpDirectToolsResponse>,
): QueryObserverResult<TTarsMcpDirectToolsResponse> => {
  return useQuery<TTarsMcpDirectToolsResponse>(
    tarsMcpDirectToolsKey(serverId),
    () => dataService.getTarsMcpDirectTools(serverId),
    {
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: every user and group holding MCP grants, disabled ones included. */
export const useTarsMcpPermissionPrincipalsQuery = (
  config?: UseQueryOptions<
    TTarsMcpPermissionPrincipalsResponse,
    unknown,
    TTarsMcpPermissionPrincipal[]
  >,
): QueryObserverResult<TTarsMcpPermissionPrincipal[]> => {
  return useQuery<TTarsMcpPermissionPrincipalsResponse, unknown, TTarsMcpPermissionPrincipal[]>(
    [QueryKeys.tarsMcpPermissionPrincipals],
    () => dataService.getTarsMcpPermissionPrincipals(),
    {
      select: (data) => data.principals ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: each listed user's or group's own MCP grants, one query per principal, in order. */
export const useTarsMcpPermissionsQueries = (
  principals: Array<{ type: TTarsMcpPrincipalType; id: string }>,
): QueryObserverResult<TTarsMcpPermission[]>[] =>
  useQueries({
    queries: principals.map((principal) => ({
      queryKey: [QueryKeys.tarsMcpPermissions, principal.type, principal.id],
      queryFn: () => dataService.getTarsMcpPermissions(principal.type, principal.id),
      select: (data: TTarsMcpPermissionsResponse) => data.permissions ?? [],
      ...adminQueryOptions,
    })),
  });

/** Admin: one server's assignees with their tool scope (`null` = nothing to load). */
export const useTarsMcpServerPermissionsQuery = (
  serverId: string | null,
  config?: UseQueryOptions<TTarsMcpServerPermissionsResponse, unknown, TTarsMcpServerPermission[]>,
): QueryObserverResult<TTarsMcpServerPermission[]> => {
  return useQuery<TTarsMcpServerPermissionsResponse, unknown, TTarsMcpServerPermission[]>(
    [QueryKeys.tarsMcpServerPermissions, serverId ?? ''],
    () => dataService.getTarsMcpServerPermissions(serverId as string),
    {
      select: (data) => data.permissions ?? [],
      enabled: serverId != null,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: the `{{TARS_*}}` variables a tool field may bind, resolved for the signed-in admin. */
export const useTarsMcpSystemVariablesQuery = (
  config?: UseQueryOptions<TTarsMcpSystemVariablesResponse, unknown, TTarsMcpSystemVariable[]>,
): QueryObserverResult<TTarsMcpSystemVariable[]> => {
  return useQuery<TTarsMcpSystemVariablesResponse, unknown, TTarsMcpSystemVariable[]>(
    [QueryKeys.tarsMcpSystemVariables],
    () => dataService.getTarsMcpSystemVariables(),
    {
      select: (data) => data.variables ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: recent `mcp_logs` audit rows (newest first). */
export const useTarsMcpLogsQuery = (
  query?: { conversationId?: string; limit?: number },
  config?: UseQueryOptions<TTarsMcpLogsResponse, unknown, TTarsMcpLog[]>,
): QueryObserverResult<TTarsMcpLog[]> => {
  return useQuery<TTarsMcpLogsResponse, unknown, TTarsMcpLog[]>(
    [QueryKeys.tarsMcpLogs, query?.conversationId ?? '', query?.limit ?? 0],
    () => dataService.getTarsMcpLogs(query),
    {
      select: (data) => data.logs ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * The authenticated user's pwc_tars MCP tool panel: domain-visible servers and
 * tools with the user's own enable states and credential status.
 */
export const useTarsMcpUserSettingsQuery = (
  config?: UseQueryOptions<TTarsMcpUserSettingsResponse, unknown, TTarsMcpUserServer[]>,
): QueryObserverResult<TTarsMcpUserServer[]> => {
  return useQuery<TTarsMcpUserSettingsResponse, unknown, TTarsMcpUserServer[]>(
    [QueryKeys.tarsMcpUserSettings],
    () => dataService.getTarsMcpUserSettings(),
    {
      select: (data) => data.servers ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** The user's own account links to servers pwc_tars runs on the user's OAuth sign-in. */
export const useTarsMcpUserOAuthQuery = (
  config?: UseQueryOptions<TTarsMcpUserOAuthResponse, unknown, TTarsMcpOAuthStatus[]>,
): QueryObserverResult<TTarsMcpOAuthStatus[]> => {
  return useQuery<TTarsMcpUserOAuthResponse, unknown, TTarsMcpOAuthStatus[]>(
    [QueryKeys.tarsMcpUserOAuth],
    () => dataService.getTarsMcpUserOAuth(),
    {
      select: (data) => data.servers ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * The chat menu's pwc_tars MCP servers: everything assigned to the user (directly or
 * through an active group), opted-in ones with their usable tools and the rest as
 * pending opt-ins. Not scoped to the selected brain.
 */
export const useTarsMcpChatToolsQuery = (
  config?: UseQueryOptions<TTarsMcpDomainToolsResponse, unknown, TTarsMcpDomainServer[]>,
): QueryObserverResult<TTarsMcpDomainServer[]> => {
  return useQuery<TTarsMcpDomainToolsResponse, unknown, TTarsMcpDomainServer[]>(
    [QueryKeys.tarsMcpChatTools],
    () => dataService.getTarsMcpUserTools(),
    {
      select: (data) => data.servers ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** The hooks below observe the one `tarsModels` entry, so they fetch it the same way. */
const fetchTarsModels = () => dataService.getTarsModels();
const TARS_MODELS_RETRY_MS = 15 * 1000;
const tarsModelsQueryOptions = {
  staleTime: 5 * 60 * 1000,
  retry: false,
  ...adminQueryOptions,
} as const;

/**
 * Everything `GET /api/tars/models` answers: the whitelist, the display names and the default
 * model. Reads the same cache entry as {@link useTarsAllowedModelsQuery}.
 */
export const useTarsModelsQuery = ({
  enabled = true,
}: { enabled?: boolean } = {}): QueryObserverResult<TTarsModelsResponse> => {
  const tarsEnabled = useTarsEnabled();
  return useQuery<TTarsModelsResponse>([QueryKeys.tarsModels], fetchTarsModels, {
    ...tarsModelsQueryOptions,
    enabled: tarsEnabled && enabled,
  });
};

/**
 * Re-reads the list once it has gone stale. Its observers never refetch on their own, so
 * without this an open tab would keep starting chats on a default an admin has since changed.
 */
export const refreshTarsModels = (queryClient: QueryClient): void => {
  void queryClient.prefetchQuery([QueryKeys.tarsModels], fetchTarsModels, {
    staleTime: tarsModelsQueryOptions.staleTime,
  });
};

const selectTarsModelLabels = (data: TTarsModelsResponse): Map<string, string> =>
  new Map(Object.entries(data.labels ?? {}).map(([name, label]) => [name.toLowerCase(), label]));

/**
 * The display names admins gave pwc_tars models, keyed by lower-cased model name.
 * Reads the same cache entry as {@link useTarsAllowedModelsQuery}, so it adds no request.
 */
export const useTarsModelLabelsQuery = (): QueryObserverResult<Map<string, string>> => {
  const tarsEnabled = useTarsEnabled();
  return useQuery<TTarsModelsResponse, unknown, Map<string, string>>(
    [QueryKeys.tarsModels],
    fetchTarsModels,
    { select: selectTarsModelLabels, ...tarsModelsQueryOptions, enabled: tarsEnabled },
  );
};

/**
 * The pwc_tars model_profile whitelist for the model selector. `null` means no restriction
 * (TARS unconfigured); `undefined` means the list is not known yet, or could not be read.
 */
export const useTarsAllowedModelsQuery = (
  config?: UseQueryOptions<TTarsModelsResponse, unknown, string[] | null>,
): QueryObserverResult<string[] | null> => {
  const tarsEnabled = useTarsEnabled();
  return useQuery<TTarsModelsResponse, unknown, string[] | null>(
    [QueryKeys.tarsModels],
    fetchTarsModels,
    {
      select: (data) => data.models ?? null,
      ...tarsModelsQueryOptions,
      /** The selector offers no model until the list is read, so a failed read is asked again. */
      refetchInterval: (_data, query) =>
        query.state.status === 'error' ? TARS_MODELS_RETRY_MS : false,
      ...config,
      enabled: tarsEnabled && (config?.enabled ?? true),
    },
  );
};

/** How soon a page asks again when the last answer named no interval, i.e. it failed. */
const MODELS_VERSION_RETRY_MS = 60 * 1000;

/** Whether the gateway's models changed, asked every `refreshMs` while the tab is visible. */
export const useTarsModelsVersionQuery = (
  isAuthenticated: boolean,
): QueryObserverResult<TTarsModelsVersionResponse> => {
  const tarsEnabled = useTarsEnabled();
  return useQuery<TTarsModelsVersionResponse>(
    [QueryKeys.tarsModelsVersion],
    () => dataService.getTarsModelsVersion(),
    {
      retry: false,
      staleTime: 30 * 1000,
      refetchOnWindowFocus: (query) => query.state.data?.refreshMs !== 0,
      refetchInterval: (data) => (data ? data.refreshMs || false : MODELS_VERSION_RETRY_MS),
      enabled: tarsEnabled && isAuthenticated,
    },
  );
};

/** Admin: LLM / embedding / rerank model options for the upload form. */
export const useTarsModelOptionsQuery = (
  config?: UseQueryOptions<TTarsModelOptions>,
): QueryObserverResult<TTarsModelOptions> => {
  return useQuery<TTarsModelOptions>(
    [QueryKeys.tarsModelOptions],
    () => dataService.getTarsKnowledgeBaseModels(),
    { ...adminQueryOptions, ...config },
  );
};

/** Admin: every pwc_tars account, with online state and resolved role names. */
export const useTarsUsersQuery = (
  config?: UseQueryOptions<TTarsUsersResponse, unknown, TTarsUser[]>,
): QueryObserverResult<TTarsUser[]> => {
  return useQuery<TTarsUsersResponse, unknown, TTarsUser[]>(
    [QueryKeys.tarsUsers],
    () => dataService.getTarsUsers(),
    {
      select: (data) => data.users ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: roles, user groups and SSO status for the user admin editors. */
export const useTarsUserPrepareDataQuery = (
  config?: UseQueryOptions<TTarsUserPrepareData>,
): QueryObserverResult<TTarsUserPrepareData> => {
  return useQuery<TTarsUserPrepareData>(
    [QueryKeys.tarsUserPrepareData],
    () => dataService.getTarsUserPrepareData(),
    { ...adminQueryOptions, ...config },
  );
};

/** Admin: every pwc_tars user group (with its member list) plus all roles. */
export const useTarsUserGroupsQuery = (
  config?: UseQueryOptions<TTarsGroupPrepareData>,
): QueryObserverResult<TTarsGroupPrepareData> => {
  return useQuery<TTarsGroupPrepareData>(
    [QueryKeys.tarsUserGroups],
    () => dataService.getTarsUserGroups(),
    { ...adminQueryOptions, ...config },
  );
};

/** Admin: every pwc_tars model profile, disabled ones included (模型管理). */
export const useTarsModelProfilesQuery = (
  config?: UseQueryOptions<TTarsModelProfilesResponse, unknown, TTarsModelProfile[]>,
): QueryObserverResult<TTarsModelProfile[]> => {
  return useQuery<TTarsModelProfilesResponse, unknown, TTarsModelProfile[]>(
    [QueryKeys.tarsModelProfiles],
    () => dataService.getTarsModelProfiles(),
    { select: (data) => data.profiles ?? [], ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: a preview of pwc_tars's next copy of LiteLLM's model list (where 模型管理's models
 * come from); `managed` is false only while LiteLLM is not configured.
 */
export const useTarsLiteLLMMirrorQuery = (
  config?: UseQueryOptions<TTarsLiteLLMMirror>,
): QueryObserverResult<TTarsLiteLLMMirror> => {
  return useQuery<TTarsLiteLLMMirror>(
    [QueryKeys.tarsLiteLLMMirror],
    () => dataService.getTarsLiteLLMMirror(),
    { ...adminQueryOptions, refetchOnMount: 'always', ...config },
  );
};

/** Admin: every model's direct assignees; a model left out has none and is open to everyone. */
export const useTarsModelPermissionsQuery = (
  config?: UseQueryOptions<TTarsModelPermissionsResponse, unknown, TTarsModelPermission[]>,
): QueryObserverResult<TTarsModelPermission[]> => {
  return useQuery<TTarsModelPermissionsResponse, unknown, TTarsModelPermission[]>(
    [QueryKeys.tarsModelPermissions],
    () => dataService.getTarsModelPermissions(),
    { select: (data) => data.permissions ?? [], ...adminQueryOptions, ...config },
  );
};

/** Admin: one model's assignees for the assign dialog; idle while no model is picked. */
export const useTarsModelAssigneesQuery = (
  modelProfileId: string | null,
  config?: UseQueryOptions<TTarsModelAssigneesResponse>,
): QueryObserverResult<TTarsModelAssigneesResponse> => {
  return useQuery<TTarsModelAssigneesResponse>(
    [QueryKeys.tarsModelPermissions, modelProfileId ?? ''],
    () => dataService.getTarsModelPermission(modelProfileId as string),
    {
      enabled: modelProfileId != null,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: every pwc_tars role plus the specialized brains they can be bound to. */
export const useTarsRolesQuery = (
  config?: UseQueryOptions<TTarsRolePrepareData>,
): QueryObserverResult<TTarsRolePrepareData> => {
  return useQuery<TTarsRolePrepareData>([QueryKeys.tarsRoles], () => dataService.getTarsRoles(), {
    ...adminQueryOptions,
    ...config,
  });
};

/** Admin: pwc_tars licence status and validity window. */
export const useTarsSystemSettingsQuery = (
  config?: UseQueryOptions<TTarsSystemSettings>,
): QueryObserverResult<TTarsSystemSettings> => {
  return useQuery<TTarsSystemSettings>(
    [QueryKeys.tarsSystemSettings],
    () => dataService.getTarsSystemSettings(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Public: pwc_tars licence status and validity window, read on the login page
 * before authentication so a missing/expired licence can be surfaced there.
 */
export const useTarsLicenseStatusQuery = (
  config?: UseQueryOptions<TTarsSystemSettings>,
): QueryObserverResult<TTarsSystemSettings> => {
  return useQuery<TTarsSystemSettings>(
    [QueryKeys.tarsLicenseStatus],
    () => dataService.getTarsLicenseStatus(),
    {
      retry: false,
      /** Unlike `adminQueryOptions`, this must refetch on every mount: the login page can be
       *  reached repeatedly within one SPA session (e.g. redirected back after a token expires)
       *  without a full reload, and a stale cached 'activate' would hide a licence that has
       *  since lapsed or been removed. */
      refetchOnMount: 'always',
      ...config,
    },
  );
};

/** Admin: every stored LDAP configuration. */
export const useTarsSsoConfigsQuery = (
  config?: UseQueryOptions<TTarsSsoConfigsResponse, unknown, TTarsSsoConfig[]>,
): QueryObserverResult<TTarsSsoConfig[]> => {
  return useQuery<TTarsSsoConfigsResponse, unknown, TTarsSsoConfig[]>(
    [QueryKeys.tarsSsoConfigs],
    () => dataService.getTarsSsoConfigs(),
    {
      select: (data) => data.configs ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: the TARS account and groups behind each whitelisted username. Read again on every
 * visit, since accounts also change on their first sign-in and on other admin pages. The
 * previous answer stays while a changed whitelist loads, so its rows do not blank out.
 */
export const useTarsWhitelistAccountsQuery = (
  configId: string,
  usernames: string[],
): QueryObserverResult<TTarsWhitelistAccountsResponse> => {
  return useQuery<TTarsWhitelistAccountsResponse>(
    [QueryKeys.tarsWhitelistAccounts, configId, usernames],
    () => dataService.getTarsSsoWhitelistAccounts({ config_id: configId, users: usernames }),
    {
      ...adminQueryOptions,
      refetchOnMount: 'always',
      keepPreviousData: true,
      retry: 1,
      enabled: usernames.length > 0,
    },
  );
};

/** Admin: one configuration's sync schedule. Disabled until a config is chosen. */
export const useTarsSyncScheduleQuery = (
  configId: string | null,
  config?: UseQueryOptions<TTarsSyncScheduleResponse, unknown, TTarsSyncSchedule | null>,
): QueryObserverResult<TTarsSyncSchedule | null> => {
  return useQuery<TTarsSyncScheduleResponse, unknown, TTarsSyncSchedule | null>(
    [QueryKeys.tarsSyncSchedule, configId ?? ''],
    () => dataService.getTarsSyncSchedule(configId as string),
    {
      enabled: configId != null && configId !== '',
      select: (data) => data.schedule ?? null,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: ticket history for the operator, with live Issue Tracker status. */
export const useTarsTicketsQuery = (
  config?: UseQueryOptions<TTarsTicketsResponse, unknown, TTarsTicket[]>,
): QueryObserverResult<TTarsTicket[]> => {
  return useQuery<TTarsTicketsResponse, unknown, TTarsTicket[]>(
    [QueryKeys.tarsTickets],
    () => dataService.getTarsTickets(),
    {
      select: (data) => data.tickets ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: one ticket with its Issue Tracker status, comments and attachments.
 * Disabled until a ticket is selected, and never cached — the remote status
 * decides whether the form is editable, so a stale value would mislead.
 */
export const useTarsTicketQuery = (
  ticketId: string | null,
  config?: UseQueryOptions<TTarsTicketResponse, unknown, TTarsTicketDetail | null>,
): QueryObserverResult<TTarsTicketDetail | null> => {
  return useQuery<TTarsTicketResponse, unknown, TTarsTicketDetail | null>(
    [QueryKeys.tarsTicket, ticketId ?? ''],
    () => dataService.getTarsTicket(ticketId as string),
    {
      enabled: ticketId != null && ticketId !== '',
      select: (data) => data.ticket ?? null,
      staleTime: 0,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: type / priority / severity domains plus Issue Tracker components. */
export const useTarsTicketOptionsQuery = (
  config?: UseQueryOptions<TTarsTicketOptionsResponse>,
): QueryObserverResult<TTarsTicketOptionsResponse> => {
  return useQuery<TTarsTicketOptionsResponse>(
    [QueryKeys.tarsTicketOptions],
    () => dataService.getTarsTicketOptions(),
    { ...adminQueryOptions, ...config },
  );
};

/** Admin: published release notes for the About page. */
export const useTarsReleaseNotesQuery = (
  config?: UseQueryOptions<TTarsReleaseNotesResponse, unknown, TTarsReleaseNote[]>,
): QueryObserverResult<TTarsReleaseNote[]> => {
  return useQuery<TTarsReleaseNotesResponse, unknown, TTarsReleaseNote[]>(
    [QueryKeys.tarsReleaseNotes],
    () => dataService.getTarsReleaseNotes(),
    {
      select: (data) => data.releaseNotes ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: the Workflow workspaces they can switch into. Refetched on every visit to the page,
 * since the list grows as people open Workflow for the first time.
 */
export const useTarsWorkflowAccountsQuery = (
  config?: UseQueryOptions<TTarsWorkflowAccountsResponse, unknown, TTarsWorkflowAccount[]>,
): QueryObserverResult<TTarsWorkflowAccount[]> => {
  return useQuery<TTarsWorkflowAccountsResponse, unknown, TTarsWorkflowAccount[]>(
    [QueryKeys.tarsWorkflowAccounts],
    () => dataService.getTarsWorkflowAccounts(),
    {
      select: (data) => data.accounts ?? [],
      refetchOnWindowFocus: false,
      ...config,
    },
  );
};

/**
 * Who a Workflow project is shared with, read fresh each time its share dialog opens: Langflow
 * and other owners change it outside this page.
 */
export const useTarsWorkflowSharesQuery = (
  projectId: string | null | undefined,
  config?: UseQueryOptions<TTarsWorkflowSharesResponse>,
): QueryObserverResult<TTarsWorkflowSharesResponse> => {
  return useQuery<TTarsWorkflowSharesResponse>(
    [QueryKeys.tarsWorkflowShares, projectId],
    () => dataService.getTarsWorkflowShares(projectId ?? ''),
    {
      enabled: !!projectId,
      staleTime: 0,
      cacheTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      ...config,
    },
  );
};

/** Admin: the users / specialized brains / knowledge bases the audit filters offer. */
export const useTarsAuditOptionsQuery = (
  config?: UseQueryOptions<TTarsAuditOptionsResponse>,
): QueryObserverResult<TTarsAuditOptionsResponse> => {
  return useQuery<TTarsAuditOptionsResponse>(
    [QueryKeys.tarsAuditOptions],
    () => dataService.getTarsAuditOptions(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: the message audit report for one submitted filter set.
 *
 * Keyed on the filters so re-running an earlier search is free, but disabled
 * until the operator presses Search — the query is expensive upstream and
 * returns the full response text of every message in the period, so it must
 * never fire on a half-typed filter.
 */
export const useTarsAuditReportQuery = (
  query: TTarsAuditQuery | null,
  config?: UseQueryOptions<TTarsAuditReport>,
): QueryObserverResult<TTarsAuditReport> => {
  return useQuery<TTarsAuditReport>(
    [QueryKeys.tarsAuditReport, query],
    () => dataService.getTarsAuditReport(query as TTarsAuditQuery),
    {
      enabled: query != null,
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: one audited message's execution trace. Never cached — a regenerate
 * writes a new batch, so reopening a row must show the latest one — and never
 * retried, since a 404 (the message is gone) is an answer, not a failure.
 */
export const useTarsAuditMessageTraceQuery = (
  messageId: string | null,
  config?: UseQueryOptions<TTarsMessageTrace>,
): QueryObserverResult<TTarsMessageTrace> => {
  return useQuery<TTarsMessageTrace>(
    [QueryKeys.tarsAuditMessageTrace, messageId],
    () => dataService.getTarsAuditMessageTrace(messageId as string),
    {
      enabled: messageId != null,
      cacheTime: 0,
      retry: false,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: what is left of the conversation an audited turn followed, for a replay to bring along. */
export const useTarsReplaySourceQuery = (
  messageId: string,
  config?: UseQueryOptions<TTarsReplaySource>,
): QueryObserverResult<TTarsReplaySource> => {
  return useQuery<TTarsReplaySource>(
    [QueryKeys.tarsReplaySource, messageId],
    () => dataService.getTarsReplaySource(messageId),
    { cacheTime: 0, retry: false, ...adminQueryOptions, ...config },
  );
};

/** Admin: users, action types and modules for the operation-audit filter bar. */
export const useTarsOperationLogOptionsQuery = (
  config?: UseQueryOptions<TTarsActionLogOptionsResponse>,
): QueryObserverResult<TTarsActionLogOptionsResponse> => {
  return useQuery<TTarsActionLogOptionsResponse>(
    [QueryKeys.tarsOperationLogOptions],
    () => dataService.getTarsOperationLogOptions(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: one page of the system operation audit trail.
 *
 * pwc_tars pages this server-side, so the page number belongs in the key —
 * turning a page is a new request, and each one stays cached on its own.
 */
export const useTarsOperationLogsQuery = (
  query: TTarsActionLogQuery | null,
  config?: UseQueryOptions<TTarsActionLogPage>,
): QueryObserverResult<TTarsActionLogPage> => {
  return useQuery<TTarsActionLogPage>(
    [QueryKeys.tarsOperationLogs, query],
    () => dataService.getTarsOperationLogs(query as TTarsActionLogQuery),
    {
      enabled: query != null,
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: one audit row read back by id when its detail panel opens.
 *
 * The list row is already complete enough to render, so the dialog shows it
 * immediately and this only replaces it once pwc_tars answers — a purged row
 * (404) leaves the listed copy on screen.
 */
export const useTarsOperationLogDetailQuery = (
  logId: string | null,
  config?: UseQueryOptions<{ log: TTarsActionLog }, unknown, TTarsActionLog>,
): QueryObserverResult<TTarsActionLog> => {
  return useQuery<{ log: TTarsActionLog }, unknown, TTarsActionLog>(
    [QueryKeys.tarsOperationLogDetail, logId ?? ''],
    () => dataService.getTarsOperationLogDetail(logId as string),
    {
      enabled: logId != null && logId !== '',
      select: (data) => data.log,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: one operator's whole activity in the window, for the timeline panel. */
export const useTarsUserOperationLogsQuery = (
  userId: string | null,
  window: { start_date?: string; end_date?: string },
  config?: UseQueryOptions<{ logs: TTarsActionLog[] }, unknown, TTarsActionLog[]>,
): QueryObserverResult<TTarsActionLog[]> => {
  return useQuery<{ logs: TTarsActionLog[] }, unknown, TTarsActionLog[]>(
    [QueryKeys.tarsOperationLogsByUser, userId ?? '', window],
    () => dataService.getTarsOperationLogsByUser(userId as string, window),
    {
      enabled: userId != null && userId !== '',
      select: (data) => data.logs ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: one month of provider spend.
 *
 * Disabled until the operator presses Search — pwc_tars pages the provider's
 * admin API a day at a time, so it must never fire on a half-typed budget.
 */
export const useTarsProviderUsageQuery = (
  query: TTarsUsageQuery | null,
  config?: UseQueryOptions<TTarsProviderUsage>,
): QueryObserverResult<TTarsProviderUsage> => {
  return useQuery<TTarsProviderUsage>(
    [QueryKeys.tarsProviderUsage, query],
    () => dataService.getTarsProviderUsage(query as TTarsUsageQuery),
    {
      enabled: query != null,
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: the groups and specialized brains the quota forms pick from. */
export const useTarsTokenPrepareDataQuery = (
  config?: UseQueryOptions<TTarsTokenPrepareData>,
): QueryObserverResult<TTarsTokenPrepareData> => {
  return useQuery<TTarsTokenPrepareData>(
    [QueryKeys.tarsTokenPrepareData],
    () => dataService.getTarsTokenPrepareData(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: users matching the personal-quota picker's term. Upstream caps the
 * result at 20 rows, so this stays a search rather than a full listing.
 */
export const useTarsTokenUsersQuery = (
  keyword: string,
  config?: UseQueryOptions<TTarsTokenUsersResponse, unknown, TTarsTokenUsersResponse['users']>,
): QueryObserverResult<TTarsTokenUsersResponse['users']> => {
  return useQuery<TTarsTokenUsersResponse, unknown, TTarsTokenUsersResponse['users']>(
    [QueryKeys.tarsTokenUsers, keyword],
    () => dataService.searchTarsTokenUsers(keyword),
    {
      select: (data) => data.users ?? [],
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: the group-level quota rules, optionally narrowed by the filter bar. */
export const useTarsTokenConfigsQuery = (
  filters: TTarsTokenConfigFilters = {},
  config?: UseQueryOptions<
    TTarsTokenConfigsResponse,
    unknown,
    TTarsTokenConfigsResponse['configs']
  >,
): QueryObserverResult<TTarsTokenConfigsResponse['configs']> => {
  return useQuery<TTarsTokenConfigsResponse, unknown, TTarsTokenConfigsResponse['configs']>(
    [QueryKeys.tarsTokenConfigs, filters],
    () => dataService.getTarsTokenConfigs(filters),
    {
      select: (data) => data.configs ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: the per-person quota overrides. */
export const useTarsTokenQuotasQuery = (
  filters: TTarsTokenQuotaFilters = {},
  config?: UseQueryOptions<TTarsTokenQuotasResponse, unknown, TTarsTokenQuotasResponse['quotas']>,
): QueryObserverResult<TTarsTokenQuotasResponse['quotas']> => {
  return useQuery<TTarsTokenQuotasResponse, unknown, TTarsTokenQuotasResponse['quotas']>(
    [QueryKeys.tarsTokenQuotas, filters],
    () => dataService.getTarsTokenQuotas(filters),
    {
      select: (data) => data.quotas ?? [],
      ...adminQueryOptions,
      refetchOnMount: 'always',
      ...config,
    },
  );
};

/** Admin: the per-provider fallback rules used when no group rule matches. */
export const useTarsTokenDefaultsQuery = (
  config?: UseQueryOptions<
    TTarsTokenDefaultsResponse,
    unknown,
    TTarsTokenDefaultsResponse['defaults']
  >,
): QueryObserverResult<TTarsTokenDefaultsResponse['defaults']> => {
  return useQuery<TTarsTokenDefaultsResponse, unknown, TTarsTokenDefaultsResponse['defaults']>(
    [QueryKeys.tarsTokenDefaults],
    () => dataService.getTarsTokenSystemDefaults(),
    {
      select: (data) => data.defaults ?? [],
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** The signed-in user's own quota per provider, for the sidebar's usage button. */
export const useTarsMyTokenQuotasQuery = (
  config?: UseQueryOptions<
    TTarsMyTokenQuotasResponse,
    unknown,
    TTarsMyTokenQuotasResponse['quotas']
  >,
): QueryObserverResult<TTarsMyTokenQuotasResponse['quotas']> => {
  return useQuery<TTarsMyTokenQuotasResponse, unknown, TTarsMyTokenQuotasResponse['quotas']>(
    [QueryKeys.tarsMyTokenQuotas],
    () => dataService.getTarsMyTokenQuotas(),
    {
      select: (data) => data.quotas ?? [],
      staleTime: 0,
      refetchInterval: 60 * 1000,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      ...config,
    },
  );
};

/**
 * Admin: the token usage report for one period.
 *
 * Disabled until a range is submitted — pwc_tars scans the whole usage log, so
 * it must never fire while the operator is still picking dates.
 */
export const useTarsTokenReportOverviewQuery = (
  range: (TTarsTokenReportRange & { user_group_ids?: string[] }) | null,
  config?: UseQueryOptions<TTarsTokenReportOverview>,
): QueryObserverResult<TTarsTokenReportOverview> => {
  return useQuery<TTarsTokenReportOverview>(
    [QueryKeys.tarsTokenReportOverview, range],
    () =>
      dataService.getTarsTokenReportOverview(
        range as TTarsTokenReportRange & { user_group_ids?: string[] },
      ),
    {
      enabled: range != null,
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: member totals inside the drilled-into user groups. */
export const useTarsTokenReportMembersQuery = (
  query: TTarsTokenReportMembersQuery | null,
  config?: UseQueryOptions<
    TTarsTokenReportMembersResponse,
    unknown,
    TTarsTokenReportMembersResponse['members']
  >,
): QueryObserverResult<TTarsTokenReportMembersResponse['members']> => {
  return useQuery<
    TTarsTokenReportMembersResponse,
    unknown,
    TTarsTokenReportMembersResponse['members']
  >(
    [QueryKeys.tarsTokenReportMembers, query],
    () => dataService.getTarsTokenReportMembers(query as TTarsTokenReportMembersQuery),
    {
      enabled: query != null && query.user_group_ids.length > 0,
      select: (data) => data.members ?? [],
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: each listed person's usage for a period split by provider, counted by
 * user id alone like the personal report. Feeds the quota list's 近 30 天用量;
 * one retry only, since the column waits on it and the list offers its own retry.
 */
export const useTarsTokenReportProvidersQuery = (
  query: TTarsTokenReportProvidersQuery | null,
  config?: UseQueryOptions<
    TTarsTokenReportProvidersResponse,
    unknown,
    TTarsTokenReportProvidersResponse['usage']
  >,
): QueryObserverResult<TTarsTokenReportProvidersResponse['usage']> => {
  return useQuery<
    TTarsTokenReportProvidersResponse,
    unknown,
    TTarsTokenReportProvidersResponse['usage']
  >(
    [QueryKeys.tarsTokenReportProviders, query],
    () => dataService.getTarsTokenReportProviders(query as TTarsTokenReportProvidersQuery),
    {
      enabled: query != null && query.user_ids.length > 0,
      select: (data) => data.usage ?? [],
      keepPreviousData: true,
      retry: 1,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: one person's daily token usage, loaded when their row is opened. */
export const useTarsTokenReportUserQuery = (
  query: TTarsTokenReportUserQuery | null,
  config?: UseQueryOptions<
    TTarsTokenReportUserResponse,
    unknown,
    TTarsTokenReportUserResponse['usage']
  >,
): QueryObserverResult<TTarsTokenReportUserResponse['usage']> => {
  return useQuery<TTarsTokenReportUserResponse, unknown, TTarsTokenReportUserResponse['usage']>(
    [QueryKeys.tarsTokenReportUser, query],
    () => dataService.getTarsTokenReportUser(query as TTarsTokenReportUserQuery),
    {
      enabled: query != null,
      select: (data) => data.usage ?? null,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * Admin: embedding token usage for the report's period. Disabled until a range
 * is submitted, like the chat report it sits under.
 */
export const useTarsEmbeddingUsageQuery = (
  query: TTarsEmbeddingUsageQuery | null,
  config?: UseQueryOptions<TTarsEmbeddingUsageSummary>,
): QueryObserverResult<TTarsEmbeddingUsageSummary> => {
  return useQuery<TTarsEmbeddingUsageSummary>(
    [QueryKeys.tarsEmbeddingUsageSummary, query],
    () => dataService.getTarsEmbeddingUsageSummary(query as TTarsEmbeddingUsageQuery),
    {
      enabled: query != null,
      keepPreviousData: true,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/** Admin: the embedding usage one audited message spent, loaded when its dialog opens. */
export const useTarsMessageEmbeddingUsageQuery = (
  messageId: string | null,
  config?: UseQueryOptions<TTarsMessageEmbeddingUsage>,
): QueryObserverResult<TTarsMessageEmbeddingUsage> => {
  return useQuery<TTarsMessageEmbeddingUsage>(
    [QueryKeys.tarsMessageEmbeddingUsage, messageId],
    () => dataService.getTarsMessageEmbeddingUsage(messageId as string),
    {
      enabled: !!messageId,
      ...adminQueryOptions,
      ...config,
    },
  );
};

/**
 * The application-database connections the user may see (資料源管理 → 應用資料庫):
 * every one for an admin; otherwise those granted to a knowledge base they manage or
 * created by them, with `knowledgeBaseScope` naming what they may grant. Credentials
 * are stripped server-side, so nothing here can be prefilled back into a password field.
 */
export const useTarsDatabasesQuery = (
  config?: UseQueryOptions<TTarsDatabasesResponse>,
): QueryObserverResult<TTarsDatabasesResponse> => {
  return useQuery<TTarsDatabasesResponse>(
    [QueryKeys.tarsDatabases],
    () => dataService.getTarsDatabases(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * The document groups the user may see (資料源管理 → 文檔群組), scoped as
 * {@link useTarsDatabasesQuery}. Credentials are stripped server-side, so nothing
 * here can be prefilled back into a password field.
 */
export const useTarsFileSystemsQuery = (
  config?: UseQueryOptions<TTarsFileSystemsResponse>,
): QueryObserverResult<TTarsFileSystemsResponse> => {
  return useQuery<TTarsFileSystemsResponse>(
    [QueryKeys.tarsFileSystems],
    () => dataService.getTarsFileSystems(),
    { ...adminQueryOptions, ...config },
  );
};

/**
 * Admin: every website dataset (資料源管理 → 外部網站), plus the knowledge
 * bases one may be imported into — pwc_tars returns both in one response.
 */
export const useTarsWebsitesQuery = (
  config?: UseQueryOptions<TTarsWebsitesResponse>,
): QueryObserverResult<TTarsWebsitesResponse> => {
  return useQuery<TTarsWebsitesResponse>(
    [QueryKeys.tarsWebsites],
    () => dataService.getTarsWebsites(),
    { ...adminQueryOptions, ...config },
  );
};

/** The user's pwc_tars personal memory, newest first; `disabled` when pwc_tars's switch is off. */
export const useTarsMemoriesQuery = (
  config?: UseQueryOptions<{ memories: TTarsMemory[]; disabled?: boolean }>,
) => {
  return useQuery<{ memories: TTarsMemory[]; disabled?: boolean }>(
    [QueryKeys.tarsMemories],
    () => dataService.getTarsMemories(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
      ...config,
    },
  );
};
