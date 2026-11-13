const { nanoid } = require('nanoid');
const {
  withRefusedMCP,
  validateRequest,
  createErrorResponse,
  AgentRunEnvelopeError,
  createAgentRunEnvelope,
  createAgentModelHandlers,
  createRemoteAgentExecutor,
  isChatCompletionValidationFailure,
  withChatCompletionOutputAdmission,
} = require('@librechat/api');
const { findAccessibleResources } = require('~/server/services/PermissionService');
const remoteAgentPorts = require('~/server/controllers/agents/remote');
const db = require('~/models');

const filterFilesByRemoteAgentAccess = (params) =>
  filterFilesByAgentAccess({ ...params, resourceType: ResourceType.REMOTE_AGENT });

/**
 * Creates a tool loader function for the agent.
 * @param {Object} runtime - Request-backed tool adapter state
 * @param {import('express').Request} runtime.req
 * @param {import('express').Response} runtime.res
 * @param {AbortSignal} runtime.signal - The abort signal
 * @param {boolean} [runtime.definitionsOnly=true] - When true, returns only serializable
 *   tool definitions without creating full tool instances (for event-driven mode)
 */
function createToolLoader({ req, res, signal, unattended, definitionsOnly = true }) {
  return async function loadTools({
    tools,
    model,
    agentId,
    provider,
    tool_options,
    tool_resources,
    tars_knowledge_bases,
    requestBody,
    codeExecutionContext,
    attachedEnvironmentOptOut,
    accessibleMcpServerNames,
  }) {
    const agent = { id: agentId, tools, provider, model, tool_options, tars_knowledge_bases };
    try {
      return await loadAgentTools({
        req,
        res,
        agent,
        prefetchRepositoryInstructions,
        signal,
        requestBody,
        tool_resources,
        codeExecutionContext,
        attachedEnvironmentOptOut,
        agentResourceType: ResourceType.REMOTE_AGENT,
        definitionsOnly,
        accessibleMcpServerNames,
        streamId: null, // No resumable stream for OpenAI compat
        unattended,
      });
    } catch (error) {
      if (isFatalAgentInitializationError(error, { signal }) || isContentFilterError(error)) {
        throw error;
      }
      logger.error('Error loading tools for agent ' + agentId, getSafeErrorMetadata(error));
    }
  };
}

/**
 * Send an error response in OpenAI format
 */
function sendErrorResponse(
  res,
  statusCode,
  message,
  type = 'invalid_request_error',
  code = null,
  cause = undefined,
) {
  res.status(statusCode).json(withRefusedMCP(createErrorResponse(message, type, code), cause));
}

/**
 * OpenAI-compatible chat completions ingress adapter for agents.
 * Authentication and remote-agent authorization have already run in route middleware.
 *
 * POST /v1/chat/completions
 */
const handleOpenAIChatCompletion = async (req, res) => {
  const receivedAt = Date.now();
  const validation = validateRequest(req.body, {
    admitsWorkspaceDecisions: true,
    agent: req.agent,
  });
  if (isChatCompletionValidationFailure(validation)) {
    return sendErrorResponse(res, 400, validation.error);
  }

  let envelope;
  try {
    envelope = createAgentRunEnvelope({
      protocol: 'chat.completions',
      requestId: req.requestId ?? req.id ?? `agent-run-${nanoid()}`,
      receivedAt,
      principal: req.tenantId == null ? req.user : { ...req.user, tenantId: req.tenantId },
      payload: validation.request,
    });
  } catch (error) {
    if (error instanceof AgentRunEnvelopeError) {
      return sendErrorResponse(res, 400, error.message, 'invalid_request_error');
    }
    throw error;
  }

  return executor.chat(envelope, remoteAgentPorts.chat(envelope, { req, res }));
};

/** GET /v1/models and GET /v1/models/:model */
const models = createAgentModelHandlers({
  getAgent,
  findAccessibleResources,
  getAgentModelSummaries: db.getAgentModelSummaries,
});

module.exports = {
  OpenAIChatCompletionController: withChatCompletionOutputAdmission(handleOpenAIChatCompletion),
  ListModelsController: models.listChatModels,
  GetModelController: models.getChatModel,
};
