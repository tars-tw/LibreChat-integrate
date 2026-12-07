const { logger } = require('@librechat/data-schemas');
const { createContentAggregator } = require('@librechat/agents');
const {
  createMarketplaceAwareAgentLoader,
  agentSigningKeys,
  createSessionReadTools,
  createSessionSend,
  createSessionStart,
  START_SESSION,
  SEND_MESSAGE,
  isEnabled,
  initializeAgent,
  withTurnUsage,
  readUsageKey,
  createSkillFilePrimer,
  primeInvokedSkillsForProfiles,
  validateAgentModel,
  requestRun,
  GenerationJobManager,
  getCustomEndpointConfig,
  discoverConnectedAgents,
  getAgentStartupTelemetry,
  selectChatMessageAttachments,
  resolveToolRoleGrants,
  createChatSdkFileSession,
  createA2AFileHost,
  createArtifactChannel,
  createToolProgressEmitter,
  getCodeApiAuthHeaders,
  hasEntityEmbeddings,
  prepareChatRun,
  runUnderGrant,
} = require('@librechat/api');
const { CacheKeys, EModelEndpoint, isEphemeralAgentId } = require('librechat-data-provider');
const {
  createToolEndCallback,
  createAttachmentEmitter,
  createPtcProgressEmitter,
  createBackgroundCodeResultHandler,
  getDefaultHandlers,
} = require('~/server/controllers/agents/callbacks');
const {
  loadAgentTools,
  loadToolsForExecution,
  getAccessibleMcpServerNames,
} = require('~/server/services/ToolService');
const { getAccessibleMCPServers } = require('~/server/services/MCP');
const { filterFilesByAgentAccess } = require('~/server/services/Files/permissions');
const {
  getSkillToolDeps,
  getSkillDbMethods,
  buildAgentToolContext,
  resolveMemoryAvailability,
  enrichLoadedToolsWithAgentContext,
} = require('./skillDeps');
const {
  loadCodeApiKey,
  provisionToCodeEnv,
  provisionToVectorDB,
  checkSessionsAlive,
  digestFile,
} = require('~/server/services/Files/provision');
const { createProvisionFilesCallback } = require('~/server/services/Files/provisionCallback');
const { getEndpointModelsConfig } = require('~/server/controllers/ModelController');
const { checkPermission, findAccessibleResources } = require('~/server/services/PermissionService');
const AgentClient = require('~/server/controllers/agents/client');
const { processAddedConvo } = require('./addedConvo');
const { getLinkedInstructionsResolver } = require('./linkedInstructions');
const subagentThreadTaskStore = require('./subagentThreadStore');
const {
  preregisterBackgroundToolCompletion,
  pendingBackgroundToolCompletions,
  createBackgroundToolResultPersistence,
  claimBackgroundToolResult,
  createDeadBackgroundToolClaimRecovery,
} = require('./backgroundCompletion');
const { getLogStores } = require('~/cache');
const db = require('~/models');

/** Agents a run loads as subagents or graph members; a marketplace-disabled copy reads as missing. */
const loadAgentCopy = createMarketplaceAwareAgentLoader((query) =>
  db.getAgentWithVersionCount(query),
);
const { createRunFileBindings } = require('~/server/services/Files/runFiles');
const { getAppConfig } = require('~/server/services/Config');
const resolveWatchTools = require('~/server/services/Events/watch');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { encodeAndFormat } = require('~/server/services/Files/images/encode');
const { processCodeOutput, runPreviewFinalize } = require('~/server/services/Files/Code/process');
const { determineFileType } = require('~/server/utils');

const SUBAGENT_GRAPH_LOAD_CONCURRENCY = 4;

/**
 * Creates a tool loader function for the agent.
 * @param {ServerRequest} req - Request-backed tool adapter input
 * @param {ServerResponse} res - Response-backed tool adapter input
 * @param {AbortSignal} signal - The abort signal
 * @param {string | null} [streamId] - The stream ID for resumable mode
 * @param {boolean} [definitionsOnly=false] - When true, returns only serializable
 *   tool definitions without creating full tool instances (for event-driven mode)
 * @param {number} [jobCreatedAt] - The generation epoch that owns emitted tool events
 * @param {boolean} [unattended] - Nobody can follow a sign-in prompt for this run
 */
function createToolLoader(
  req,
  res,
  signal,
  streamId = null,
  definitionsOnly = false,
  jobCreatedAt,
  upstreamTokenProvider,
  upstreamTokenProviderResolver,
  unattended,
) {
  /**
   * @param {object} params
   * @param {string} params.agentId
   * @param {string[]} params.tools
   * @param {string} params.provider
   * @param {string} params.model
   * @param {AgentToolResources} params.tool_resources
   * @returns {Promise<{
   *   tools?: StructuredTool[],
   *   toolContextMap: Record<string, unknown>,
   *   toolDefinitions?: import('@librechat/agents').LCTool[],
   *   userMCPAuthMap?: Record<string, Record<string, string>>,
   *   toolRegistry?: import('@librechat/agents').LCToolRegistry
   * } | undefined>}
   */
  return async function loadTools({
    tools,
    model,
    agentId,
    provider,
    tool_options,
    tool_resources,
    repositoryInstructions,
    prefetchRepositoryInstructions,
    tars_knowledge_bases,
    requestBody,
    codeExecutionContext,
    attachedEnvironmentOptOut,
    accessibleMcpServerNames,
  }) {
    const agent = {
      id: agentId,
      tools,
      provider,
      model,
      tool_options,
      repositoryInstructions,
      tars_knowledge_bases,
    };
    try {
      return await loadAgentTools({
        req,
        res,
        agent,
        prefetchRepositoryInstructions,
        signal,
        streamId,
        jobCreatedAt,
        requestBody,
        tool_resources,
        codeExecutionContext,
        attachedEnvironmentOptOut,
        definitionsOnly,
        accessibleMcpServerNames,
        upstreamTokenProvider,
        upstreamTokenProviderResolver,
        ...(unattended === true && { unattended }),
      });
    } catch (error) {
      if (isFatalAgentInitializationError(error, { signal }) || isContentFilterError(error)) {
        throw error;
      }
      logger.error('Error loading tools for agent ' + agentId, error);
    }
  };
}

/**
 * Initializes the AgentClient for a given request/response cycle.
 * @param {Object} params
 * @param {Express.Request} params.req
 * @param {Express.Response} params.res Only for the run's event handlers and client; setup
 *   itself writes to the run's stream, never to the response.
 * @param {import('@librechat/api').ReportViolation} [params.reportViolation] Records a
 *   violation against the caller; the route binds it over its own request.
 * @param {AbortSignal} params.signal
 * @param {Object} params.endpointOption
 * @param {number} [params.jobCreatedAt]
 * @param {string} [params.checkpointNamespace] Immutable saver-level generation scope
 * @param {string} [params.foregroundRunId] Canonical response identity for foreground execution
 * @param {import('@librechat/api').MCPRuntimeRequestBody} [params.requestBody]
 * @param {import('@librechat/api').UpstreamTokenProvider} [params.upstreamTokenProvider]
 * @param {import('@librechat/api').UpstreamTokenProviderResolver} [params.upstreamTokenProviderResolver]
 * @param {boolean} [params.isResume] Whether this initialization is replaying an
 *   already-in-flight turn (a resumed stream), rather than starting a new one.
 *   Resolution of every agent's `instructionsPrompt` link still runs, cache-first,
 *   but usage is not recorded again for the same turn.
 */
const initializeClientWithProvider = async ({
  req,
  res,
  reportViolation,
  signal,
  endpointOption,
  executionContext: runContext,
  jobCreatedAt,
  checkpointNamespace,
  foregroundRunId,
  requestBody,
  toolTimingReplayEvents,
  upstreamTokenProvider,
  upstreamTokenProviderResolver,
  isResume,
  turnUsage,
  admitAgent,
}) => {
  if (!endpointOption) {
    throw new Error('Endpoint option not provided');
  }
  const { scope, streamId } = requestRun(req);
  const appConfig = req.config;
  const startupTelemetry = getAgentStartupTelemetry(req);

  /** @type {Array<UsageMetadata>} */
  const collectedUsage = [];
  /** @type {import('@librechat/api').GoogleThoughtSignatures} */
  const collectedThoughtSignatures = {};
  /** @type {ArtifactPromises} */
  const artifactPromises = [];
  /** @type {Map<string, import('@librechat/api').ToolInputValidationError>} */
  const toolInputValidationErrors = new Map();
  const { contentParts, aggregateContent, stepMap } = createContentAggregator();

  const skillDbMethods = getSkillDbMethods();
  /** Each validation, including handoff and subagents, loads only its agent's provider models. */
  const getEndpointModels = (endpoint) => getEndpointModelsConfig(req, endpoint);
  /** The app's database methods for every agent this run initializes. */
  const agentDeps = {
    turnUsage,
    getProjectFiles: db.getProjectFiles,
    getFiles: db.getFiles,
    getUserKey: db.getUserKey,
    getMessages: db.getMessages,
    getConvoFiles: db.getConvoFiles,
    getConvoExcludedFiles: db.getConvoExcludedFiles,
    getAccessibleMcpServerNames,
    getAccessibleMCPServers,
    recordFilesUsage: db.recordFilesUsage,
    getUserKeyValues: db.getUserKeyValues,
    getUserCodeFiles: db.getUserCodeFiles,
    getDeferredProvisionFiles: db.getDeferredProvisionFiles,
    getToolFilesByIds: db.getToolFilesByIds,
    getCodeGeneratedFiles: db.getCodeGeneratedFiles,
    filterFilesByAgentAccess,
    listSkillsByAccess: skillDbMethods.listSkillsByAccess,
    listAlwaysApplySkills: skillDbMethods.listAlwaysApplySkills,
    getSkillByName: skillDbMethods.getSkillByName,
    provisionToCodeEnv,
    provisionToVectorDB,
    checkSessionsAlive,
    adoptLegacySearchEmbeddings: db.adoptLegacySearchEmbeddings,
    hasEntityEmbeddings,
    loadCodeApiKey,
    uploadRegistry: getSkillToolDeps()?.uploadRegistry,
    updateFile: db.updateFile,
    getRoleByName: db.getRoleByName,
  };

  const {
    sender,
    runFiles,
    agentConfigs,
    primaryAgent,
    primaryConfig,
    subagentTasks,
    conversationId,
    userMCPAuthMap,
    toolEndCallback,
    eventChildActivity,
    primeInvokedSkills,
    toolExecuteOptions,
    resolveMcpServerName,
    invokedSkillIdentities,
    requestBody: runtimeRequestBody,
    resolveEndpointTokenConfig,
    endpointTokenConfigByAgentId,
    agentContextAttachmentsByAgentId,
  } = await prepareChatRun(
    {
      scope,
      turnUsage,
      signal,
      streamId,
      isResume,
      runContext,
      admitAgent,
      requestBody,
      endpointOption,
      foregroundRunId,
      modelSpecs: appConfig?.modelSpecs?.list,
      requestFiles: req.body.files ?? [],
      skillsToggle: req.body.ephemeralAgent?.skills,
    },
    {
      db,
      tools: {
        createArtifactToolEnd: (queueGeneratedFile) =>
          createToolEndCallback({
            req,
            res,
            artifactPromises,
            streamId,
            jobCreatedAt,
            queueGeneratedFile,
          }),
        loadForExecution: (batch) =>
          loadToolsForExecution({
            ...batch,
            req,
            streamId,
            jobCreatedAt,
            conversationId: batch.requestBody?.conversationId,
            upstreamTokenProvider,
            upstreamTokenProviderResolver,
            artifactChannel: createArtifactChannel({
              streamId,
              jobCreatedAt,
              streams: GenerationJobManager,
            }),
            ...(runContext?.unattended === true && { unattended: true }),
          }),
        enrichLoaded: ({ result, ctx }) => enrichLoadedToolsWithAgentContext({ result, req, ctx }),
        getActionObserver: () => req._agentEventActionObserver,
        getDetachedActions: () => req._agentEventDetachedActionLifecycle,
        createProvisionFiles: (input) => createProvisionFilesCallback({ req, ...input }),
        persistBackgroundCodeResult: createBackgroundCodeResultHandler({
          req,
          streamId,
          jobCreatedAt,
          updateToolCallResult: db.updateToolCallResult,
        }),
        backgroundCompletion: {
          preregister: preregisterBackgroundToolCompletion,
          pending: pendingBackgroundToolCompletions,
          persist: createBackgroundToolResultPersistence({
            req,
            updateToolCallResult: db.updateToolCallResult,
          }),
          claim: (input) => claimBackgroundToolResult(db, input),
          recoverDeadClaim: createDeadBackgroundToolClaimRecovery(
            db.releaseBackgroundToolResultClaims,
            (conversationId) => GenerationJobManager.getJob(conversationId),
            ({ userId, conversationId, claimId }) =>
              GenerationJobManager.fenceGenerationClaimForRecovery(
                userId,
                claimId,
                conversationId,
                conversationId,
              ),
          ),
        },
        emitAttachment: createAttachmentEmitter({ streamId, jobCreatedAt }),
        emitPtcProgress: createPtcProgressEmitter({ streamId, jobCreatedAt }),
        emitToolProgress: createToolProgressEmitter({
          streamId,
          jobCreatedAt,
          streams: GenerationJobManager,
        }),
        skillTools: getSkillToolDeps(),
        primer: {
          getAuthHeaders: (workerId) => getCodeApiAuthHeaders(req, workerId),
          digestFile: (file, digestSignal) => digestFile({ req, file, signal: digestSignal }),
          recordImport: db.recordFileWorkspaceImport,
        },
        createRunFiles: ({ contexts, getInputs, requestFiles }) =>
          createRunFileBindings({
            req,
            contexts,
            createdAt: jobCreatedAt,
            loadFiles: (fileIds) => db.getRunFileCandidates(fileIds, req.user.tenantId),
            filterFiles: filterFilesByAgentAccess,
            requestFiles,
            getInputs,
            artifactPromises,
            emitAttachment: createAttachmentEmitter({ streamId, jobCreatedAt }),
          }),
        publishTaskActivity: (threadId, taskId, event) =>
          subagentThreadTaskStore.publishTaskActivity(threadId, taskId, event),
      },
      subagents: {
        loadAgentCopy,
        checkPermission,
        getAppConfig,
        getAccessibleMcpServerNames,
        buildAgentToolContext,
        createProvisionFilesCallback,
        primeSkillFiles: createSkillFilePrimer({ req, ...getSkillToolDeps() }),
        threadStore: subagentThreadTaskStore,
      },
      skills: {
        listSkillsByAccess: skillDbMethods.listSkillsByAccess,
        listAlwaysApplySkills: skillDbMethods.listAlwaysApplySkills,
        getSkillByName: skillDbMethods.getSkillByName,
        canCreate: () => getSkillToolDeps().canCreateSkill({ req }),
        findAccessible: findAccessibleResources,
        prime: (input) => primeInvokedSkillsForProfiles({ req, ...input, ...getSkillToolDeps() }),
      },
      resolveToolRoleGrants: () =>
        resolveToolRoleGrants({
          req,
          getRoleByName: db.getRoleByName,
          context: 'initializeClient',
        }),
      resolveMemoryAvailability: (enabledCapabilities) =>
        resolveMemoryAvailability({
          enabledCapabilities,
          memoryConfig: appConfig?.memory,
          user: req.user,
          getRoleByName: db.getRoleByName,
        }),
      resolveLinkedInstructions: getLinkedInstructionsResolver(),
      initializeAgent: (params) => initializeAgent({ ...params, req }, agentDeps),
      validateAgentModel: (agent) =>
        validateAgentModel({
          agent,
          config: appConfig,
          role: req.user?.role,
          getEndpointModels,
          reportViolation,
        }),
      /** Event-driven mode: only load tool definitions, not full instances */
      loadAgentTools: (load) =>
        loadAgentTools({
          ...load,
          req,
          streamId,
          jobCreatedAt,
          definitionsOnly: true,
          upstreamTokenProvider,
          upstreamTokenProviderResolver,
          ...(runContext?.unattended === true && { unattended: true }),
        }),
      discoverConnectedAgents: (params, onAgentInitialized) =>
        discoverConnectedAgents(
          { ...params, req, getEndpointModels },
          {
            getAgent: loadAgentCopy,
            checkPermission,
            reportViolation,
            db: agentDeps,
            onAgentInitialized,
            initializeAgent,
            validateAgentModel,
          },
        ),
      processAddedConvo: (run) =>
        processAddedConvo({ ...run, req, reportViolation, getEndpointModels }),
      getCustomEndpointConfig,
      getTokenConfigStore: () => getLogStores(CacheKeys.TOKEN_CONFIG),
    },
  );

  /**
   * Agent context store - populated after initialization, accessed by callback via closure.
   * Maps agentId -> { userMCPAuthMap, agent, tool_resources, toolRegistry, openAIApiKey }
   * @type {Map<string, {
   *   userMCPAuthMap?: Record<string, Record<string, string>>,
   *   agent?: object,
   *   tool_resources?: object,
   *   toolRegistry?: import('@librechat/agents').LCToolRegistry,
   *   requestScopedConnections?: import('@librechat/api').RequestScopedMCPConnectionStore,
   *   openAIApiKey?: string
   * }>}
   */
  const agentToolContexts = new Map();
  /** Per-call subagent machine routing; assigned once the request's code inputs are known. */
  let subagentCodeRouting;
  const getRoutedToolContext = (agentId, executionContext) =>
    subagentCodeRouting?.getToolContext(agentId, executionContext);
  let runFileBindings;
  const artifactToolEndCallback = createToolEndCallback({
    req,
    res,
    artifactPromises,
    streamId,
    jobCreatedAt,
    queueGeneratedFile: createGeneratedFileQueue({
      agentToolContexts,
      resolvePrimaryAgentId: () => primaryConfig?.id,
      resolveExecutionContext: getRoutedToolContext,
      resolveSharedContext: (agentId, executionContext) =>
        runFileBindings.getContext(agentId, executionContext),
    }),
  });
  const resolveMcpServerName = (toolName, agentId) => {
    if (typeof toolName !== 'string' || typeof agentId !== 'string') {
      return undefined;
    }
    const context = agentToolContexts.get(agentId);
    const registered = context?.toolRegistry?.get?.(toolName);
    if (typeof registered?.mcpRawServerName === 'string') {
      return normalizeServerName(registered.mcpRawServerName);
    }
    for (const [serverName, tools] of Object.entries(context?.mcpAvailableTools ?? {})) {
      if (tools?.[toolName]?.function) {
        return normalizeServerName(serverName);
      }
    }
    return undefined;
  };
  /** Attach only the host-resolved route for the actually executing agent.
   * Runnable metadata is transport data and may contain caller-controlled
   * keys, so discard any incoming route context before resolving from the
   * server-owned per-agent map. This covers both traditional TOOL_END events
   * and event-driven ON_TOOL_EXECUTE callbacks. */
  const toolEndCallback = async (data, metadata = {}) => {
    /** Event-actor action receipt: recorded in graph context at execution time
     * so fork classification never races the asynchronously populated run-step
     * collection. Observational only — a recorder failure must not disturb the
     * tool result path. */
    if (typeof req._agentEventActionObserver === 'function') {
      try {
        req._agentEventActionObserver(data);
      } catch (observerError) {
        logger.warn('[toolEndCallback] Event actor action observer failed', observerError);
      }
    }
    /** Policy-withheld outputs exist solely as execution evidence for the
     * observer above; nothing may flow to artifact processing. */
    if (data?.outputFiltered === true) {
      return;
    }
    const node = typeof metadata.langgraph_node === 'string' ? metadata.langgraph_node : '';
    const nodeAgentId = node.startsWith(GraphNodeKeys.TOOLS)
      ? node.slice(GraphNodeKeys.TOOLS.length)
      : undefined;
    const executingAgentId =
      metadata.executingAgentId ?? metadata.agentId ?? metadata.agent_id ?? nodeAgentId;
    const soleContext =
      agentToolContexts.size === 1 ? agentToolContexts.values().next().value : null;
    const trustedContext =
      getRoutedToolContext(executingAgentId, metadata.executionContext) ??
      (typeof executingAgentId === 'string' ? agentToolContexts.get(executingAgentId) : null) ??
      soleContext;
    const callbackMetadata = { ...metadata };
    delete callbackMetadata.codeExecutionContext;
    if (trustedContext?.codeExecutionContext) {
      callbackMetadata.codeExecutionContext = trustedContext.codeExecutionContext;
    }
    return runFileBindings.deliverToolEnd(artifactToolEndCallback, data, callbackMetadata);
  };
  /** @type {Map<string, import('@librechat/api').EndpointTokenConfig | undefined>} */
  const endpointTokenConfigByAgentId = new Map();

  const invokedSkillIdentities = new Map();
  const emitAttachment = createAttachmentEmitter({ res, streamId, jobCreatedAt });
  const toolExecuteOptions = {
    scheduledMCPExecution: scheduleExecution(getMCPRequestContext(req, res)),
    runContext,
    // Keep foreground cancellation owned by this request even when the agents
    // SDK rebuilds a graph for approval resume. The SDK event's breaker signal
    // is composed with this authoritative job signal by the handler.
    runSignal: signal,
    foregroundRunId,
    attachedCommandStepIds: new Set(),
    skillCalls: new Map(),
    ordinaryToolCancellation: ordinaryToolCancellationEnabled,
    backgroundCompletionResultMaxChars,
    loadTools: async (
      toolNames,
      agentId,
      _configurable,
      callerCapabilityProjection,
      runSignal,
      executionContext,
    ) => {
      const ctx =
        getRoutedToolContext(agentId, executionContext) ??
        runFileBindings.getContext(agentId, executionContext) ??
        {};
      logger.debug(`[ON_TOOL_EXECUTE] ctx found: ${!!ctx.userMCPAuthMap}, agent: ${ctx.agent?.id}`);
      logger.debug(`[ON_TOOL_EXECUTE] toolRegistry size: ${ctx.toolRegistry?.size ?? 'undefined'}`);

      const result = await loadToolsForExecution({
        req,
        res,
        signal: runSignal ?? signal,
        streamId,
        conversationId,
        requestBody: runtimeRequestBody,
        toolNames,
        agent: ctx.agent,
        runFileCodeExecutionContext: runFileBindings.getCodeExecutionContext(
          agentId,
          executionContext,
        ),
        toolRegistry: ctx.toolRegistry,
        callerCapabilityProjection,
        backgroundToolNames: ctx.backgroundToolNames,
        intentToolNames: ctx.intentToolNames,
        mcpAvailableTools: ctx.mcpAvailableTools,
        requestScopedConnections: ctx.requestScopedConnections,
        userMCPAuthMap: ctx.userMCPAuthMap,
        upstreamTokenProvider,
        upstreamTokenProviderResolver,
        tool_resources: ctx.tool_resources,
        actionsEnabled: ctx.actionsEnabled,
        accessibleMcpServerNames: ctx.accessibleMcpServerNames,
        jobCreatedAt,
        ...(runContext?.unattended === true && { unattended: true }),
        emitAttachment,
      });

      logger.debug(`[ON_TOOL_EXECUTE] loaded ${result.loadedTools?.length ?? 0} tools`);
      /** Per-agent narrowed flag (admin capability AND agent.tools
       *  includes execute_code), captured in `agentToolContexts` when
       *  the agent initialized. Falls back to `false` on any stray
       *  ctx miss so a skills-only agent never gains sandbox access
       *  even if capability lookup somehow skips. */
      return enrichLoadedToolsWithAgentContext({
        result,
        req,
        ctx,
      });
    },
    toolEndCallback,
    /** Bound later by request.js once the authenticated Event Actor owner and
     * generation fence are known. Ordinary background calls remain unchanged. */
    eventActorDetachedAction: {
      reserve: (input) =>
        req._agentEventDetachedActionLifecycle?.reserve(input) ??
        Promise.resolve({ status: 'ignored' }),
      markRunning: (input) =>
        req._agentEventDetachedActionLifecycle?.markRunning(input) ?? Promise.resolve(false),
      settle: (input) =>
        req._agentEventDetachedActionLifecycle?.settle(input) ?? Promise.resolve(false),
      wake: (input) => req._agentEventDetachedActionLifecycle?.wake(input) ?? Promise.resolve(),
    },
    persistBackgroundCodeResult: createBackgroundCodeResultHandler({
      req,
      streamId,
      jobCreatedAt,
      updateToolCallResult: db.updateToolCallResult,
    }),
    backgroundToolCompletion: {
      ...(completionWakeupsEnabled ? { preregister: preregisterBackgroundToolCompletion } : {}),
      /** Deliveries admitted before wake-ups were disabled still drain and still count. */
      pending: pendingBackgroundToolCompletions,
      persist: createBackgroundToolResultPersistence({
        req,
        updateToolCallResult: db.updateToolCallResult,
      }),
      claim: (input) => claimBackgroundToolResult(db, input),
      recoverDeadClaim: createDeadBackgroundToolClaimRecovery(
        db.releaseBackgroundToolResultClaims,
        (conversationId) => GenerationJobManager.getJob(conversationId),
        ({ userId, conversationId, claimId }) =>
          GenerationJobManager.fenceGenerationClaimForRecovery(
            userId,
            claimId,
            conversationId,
            conversationId,
          ),
      ),
    },
    emitAttachment,
    emitPtcProgress: createPtcProgressEmitter({ res, streamId, jobCreatedAt }),
    onSkillResolved: (skill, { agentId }) => {
      if (agentId === primaryConfig.id) {
        invokedSkillIdentities.set(skill.id, skill);
      }
    },
    ...getSkillToolDeps(),
    provisionFiles: createProvisionFilesCallback({
      req,
      agentToolContexts,
      resolvePrimaryAgentId: () => primaryConfig?.id,
      resolveExecutionContext: getRoutedToolContext,
    }),
  };

  const primeAttachments = createWorkspaceAttachmentPrimer({
    toolContexts: agentToolContexts,
    getProvisionFiles: () => toolExecuteOptions.provisionFiles,
    deps: {
      userId: req.user.id,
      conversationId,
      getAuthHeaders: (workerId) => getCodeApiAuthHeaders(req, workerId),
      digestFile: (file, digestSignal) => digestFile({ req, file, signal: digestSignal }),
      recordImport: db.recordFileWorkspaceImport,
      codeApiMaxRetryWaitMs: appConfig?.endpoints?.agents?.codeApiMaxRetryWaitMs,
      timeoutMs: appConfig?.endpoints?.agents?.workspaceAttachments?.timeoutMs,
      concurrency: appConfig?.endpoints?.agents?.workspaceAttachments?.concurrency,
      uploadOrder: isStableContextEnabled(appConfig),
    },
  });

  const summarizationOptions =
    appConfig?.summarization?.enabled === false ? { enabled: false } : { enabled: true };

  /**
   * Per-request map of per-subagent `createContentAggregator` instances
   * keyed by the parent's `tool_call_id`. The handler in `callbacks.js`
   * lazily creates an aggregator for each distinct `parentToolCallId`
   * and folds every `ON_SUBAGENT_UPDATE` event into it as they stream
   * in. `AgentClient` pulls each aggregator's `contentParts` at message
   * save time and attaches them to the matching `subagent` tool_call so
   * the child's reasoning / tool calls / final text survive a page
   * refresh — the client-side Recoil atom is best-effort live-only.
   */
  const subagentAggregatorsByToolCallId = new Map();

  /** Backend prices each model call authoritatively (premium tiers, cache
   *  rates) and emits the cost on on_token_usage when contextCost is on, so
   *  the gauge sums real costs instead of re-deriving from base rates. The
   *  rates are the producing agent's, so the streamed and persisted
   *  `metadata.usage.cost` matches the per-agent balance transaction. */
  const usageCost = {
    enabled: appConfig?.interfaceConfig?.contextCost === true,
    pricing: { getMultiplier: db.getMultiplier, getCacheMultiplier: db.getCacheMultiplier },
    endpointTokenConfig: primaryConfig.endpointTokenConfig,
    resolveEndpointTokenConfig,
  };

  /** Latest visible context snapshot + every emitted usage payload for this
   *  response, captured by the handlers and persisted on the response message's
   *  metadata so the breakdown and branch/total cost survive a reload.
   *  `onSnapshot` is installed by the client to publish run state after each snapshot.
   *  @type {{ latest: import('librechat-data-provider').TContextUsageEvent | null, count: number, onSnapshot?: () => void }} */
  const contextUsageSink = { latest: null, count: 0 };
  /** @type {Array<import('librechat-data-provider').TTokenUsageEvent>} */
  const usageEmitSink = [];
  /** @type {import('@librechat/api').OutputTruncationSink} */
  const truncationSink = {};

  const eventHandlers = getDefaultHandlers({
    res,
    contentParts,
    stepMap,
    toolInputValidationErrors,
    toolExecuteOptions,
    summarizationOptions,
    aggregateContent,
    toolEndCallback,
    collectedUsage,
    collectedThoughtSignatures,
    streamId,
    jobCreatedAt,
    subagentAggregatorsByToolCallId,
    usageCost,
    contextUsageSink,
    usageEmitSink,
    truncationSink,
    eventChildActivity,
    resolveMcpServerName,
    toolTimingReplayEvents,
  });

  const client = new AgentClient({
    agentUsage: turnUsage?.agents,
    req,
    res,
    sender,
    contentParts,
    stepMap,
    agentConfigs,
    eventHandlers,
    collectedUsage,
    collectedThoughtSignatures,
    aggregateContent,
    artifactPromises,
    onSkillPrimed: turnUsage?.skill,
    primeInvokedSkills,
    invokedSkillIdentities,
    agent: primaryConfig,
    spec: endpointOption.spec,
    traceContext: { modelLabel: endpointOption.model_parameters?.modelLabel },
    iconURL: endpointOption.iconURL,
    chatProjectId: endpointOption.chatProjectId,
    ...selectChatMessageAttachments(primaryConfig, isResume),
    currentRequestAttachments: primaryConfig.currentRequestAttachments,
    agentContextAttachmentsByAgentId,
    endpointType: endpointOption.endpointType,
    resendFiles: primaryConfig.resendFiles ?? true,
    excludedFiles: primaryConfig.excludedFiles,
    imageDetail: primaryConfig.imageDetail,
    maxContextTokens: primaryConfig.maxContextTokens,
    endpoint: isEphemeralAgentId(primaryConfig.id) ? primaryConfig.endpoint : EModelEndpoint.agents,
    subagentAggregatorsByToolCallId,
    subagentTasks,
    runFiles: runFiles.session,
    sessionReads: createSessionReadTools(
      req,
      primaryConfig.id,
      agentSigningKeys(process.env, 'session-cursor')[0],
      db,
    ),
    sessionStart: await createSessionStart(
      req,
      {
        agentId: primaryConfig.id,
        conversationId,
        createdAt: jobCreatedAt,
        selected: primaryAgent.tools?.includes(START_SESSION),
        triggered: runContext?.source != null,
      },
      {
        db,
        read: db.getSessionStartState,
        jobs: GenerationJobManager,
        moderationEnabled: isEnabled(process.env.OPENAI_MODERATION),
        getConfig: ({ id, tenantId, role, idOnTheSource }) =>
          getAppConfig({ userId: id, tenantId, role, idOnTheSource, failClosed: true }),
        enqueue: (...args) =>
          require('~/server/services/Agents/triggers').enqueueAgentTrigger(...args),
      },
    ),
    sessionSend: createSessionSend(
      req,
      {
        agentId: primaryConfig.id,
        conversationId,
        createdAt: jobCreatedAt,
        selected: primaryAgent.tools?.includes(SEND_MESSAGE),
        triggered: runContext?.source != null,
      },
      {
        db,
        jobs: GenerationJobManager,
        moderationEnabled: isEnabled(process.env.OPENAI_MODERATION),
        getConfig: ({ id, tenantId, role, idOnTheSource }) =>
          getAppConfig({ userId: id, tenantId, role, idOnTheSource, failClosed: true }),
        queue: {
          methods: db,
          lifecycle: {
            schedule: (...args) =>
              require('~/server/services/Agents/triggers').scheduleAgentQueuedTurn(...args),
            cancel: (...args) =>
              require('~/server/services/Agents/triggers').cancelAgentQueuedTurn(...args),
          },
        },
      },
    ),
    watch: await resolveWatchTools({ user: req.user, agentId: primaryConfig.id, conversationId }),
    sdkFiles: createChatSdkFileSession({
      audit: (event) => logger.warn('[agents:sdk-files]', event),
      host: req.app?.locals?.sdkFileHost,
      req,
      getInputs: () => primaryConfig.currentRequestAttachments,
      loadFiles: (ids) => db.getRunFileCandidates(ids, req.user.tenantId, { storageOnly: true }),
      filterFiles: filterFilesByAgentAccess,
      getStrategyFunctions,
    }),
    a2aFiles: createA2AFileHost({
      req,
      agentId: primaryConfig.id,
      getInputs: () => primaryConfig.currentRequestAttachments,
      loadFiles: (ids) => db.getRunFileCandidates(ids, req.user.tenantId, { storageOnly: true }),
      filterFiles: filterFilesByAgentAccess,
      createFile: db.createFile,
      findFileById: db.findFileById,
      getRetentionExpiry,
      getFileStrategy,
      getStrategyFunctions,
    }),
    /** Resolved endpoint token/pricing config so spending and cost reflect
     *  configured rates for custom-endpoint agents instead of defaults. */
    endpointTokenConfig: primaryConfig.endpointTokenConfig,
    /** Per-agent override of the above for multi-endpoint graphs (connected
     *  agents + subagents); falls back to the primary config when an agent
     *  isn't present or has no configured rates. */
    endpointTokenConfigByAgentId,
    resolveEndpointTokenConfig,
    /** Capture sinks the handlers fill during the run; `sendCompletion` reads
     *  them to persist the breakdown + usage rollup on the response message. */
    contextUsageSink,
    usageEmitSink,
    truncationSink,
    startupTelemetry,
    toolInputValidationErrors,
    jobCreatedAt,
    checkpointNamespace,
    mcpRequestBody: runtimeRequestBody,
  });

  if (streamId) {
    GenerationJobManager.setCollectedUsage(streamId, collectedUsage, jobCreatedAt);
  }

  return { client, userMCPAuthMap };
};

/**
 * Creates an agent initializer whose host may resolve renewable credentials at
 * the execution boundary. The resolver returns a provider closure rather than
 * token material so refresh remains owned by the host integration.
 *
 * @param {object} [dependencies]
 * @param {import('@librechat/api').HostUpstreamTokenProviderResolver} [dependencies.resolveUpstreamTokenProvider]
 * @param {import('@librechat/api').ScheduledMCPBearerHost} [dependencies.scheduledBearerHost]
 */
function createInitializeClient(dependencies = {}) {
  const initialize = withTurnUsage(initializeClientWithProvider, {
    getSecret: readUsageKey,
    write: db.recordItemUsage,
  });
  const grantDeps = {
    hosts: {
      schedule: () => require('~/server/services/Schedules/consent'),
      key: () => require('~/server/services/ApiKeys/grants'),
      subscription: () => require('~/server/services/Events/subject'),
    },
    getJobStore: () => GenerationJobManager.getJobStore(),
    bearerHost: dependencies.scheduledBearerHost,
    resolveTokenProvider: dependencies.resolveUpstreamTokenProvider,
    recordFailure: (input) =>
      require('~/server/services/Schedules').recordMCPToolAuthFailure(input),
    registerSettlement: (input) =>
      require('~/server/services/Schedules').registerMCPSettlement(input),
  };
  return async (params) =>
    runUnderGrant(
      { ...params, restoredJob: params.scheduleJobIdentity },
      grantDeps,
      (upstreamTokenProviderResolver) => initialize({ ...params, upstreamTokenProviderResolver }),
    );
}

const initializeClient = createInitializeClient();

module.exports = { createInitializeClient, initializeClient };
