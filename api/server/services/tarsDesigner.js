const { nanoid } = require('nanoid');
const { PermissionTypes, Permissions } = require('librechat-data-provider');
const {
  checkAccess,
  captureJson,
  standardCache,
  authorizeAgent,
  toDesignerModels,
  toUpdatableAgent,
  runTarsBuiltinTool,
  resolveLangflowOrigin,
  createWorkflowBuilder,
  configureTarsDesigner,
  WORKFLOW_TICKET_SECRET_ENV,
  checkRemoteAgentAccess,
  createRemoteAgentExecutor,
  createDesignerAgentRunner,
  createDesignerAgentWriter,
  createDesignerToolLister,
  fetchTarsChatKnowledgeBases,
  createDesignerProposalStore,
  createWorkflowComponentReader,
} = require('@librechat/api');

let deps;

/**
 * What 情境設計師 uses of this app. Required when first asked for: the agent controllers and
 * the remote agent ports load the tool service, which loads the module that asks.
 */
const getTarsDesignerDeps = () => {
  if (deps) {
    return deps;
  }
  const db = require('~/models');
  const { getMCPTools } = require('~/server/controllers/mcp');
  const { resolveAllMcpConfigs } = require('~/server/services/MCP');
  const remoteAgentPorts = require('~/server/controllers/agents/remote');
  const agentsController = require('~/server/controllers/agents/v1');
  const { getModelsConfig } = require('~/server/controllers/ModelController');
  const { getEndpointsConfig } = require('~/server/services/Config');
  const { hasCapability } = require('~/server/middleware/roles/capabilities');
  const {
    checkPermission,
    getEffectivePermissions,
  } = require('~/server/services/PermissionService');

  const writer = createDesignerAgentWriter({
    createAgent: (req, input) => agentsController.createAgentForRequest(req, input),
    updateAgent: (req, authorized, input) =>
      agentsController.updateAgentForRequest(req, authorized, input),
    authorizeEdit: (req, agentId) =>
      authorizeAgent(
        { user: req.user, agentId, required: 'EDIT' },
        {
          getAgent: (id) => db.getAgent({ id }).then(toUpdatableAgent),
          hasCapability,
          checkPermission,
        },
      ),
  });

  const workflowBuilder = createWorkflowBuilder({
    origin: resolveLangflowOrigin(),
    secret: process.env[WORKFLOW_TICKET_SECRET_ENV],
  });

  deps = {
    buildFlow: workflowBuilder.build,
    describeComponents: workflowBuilder.describe,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    listKnowledgeBases: (tarsId) => fetchTarsChatKnowledgeBases(tarsId),
    runBuiltin: runTarsBuiltinTool,
    listModels: (req) =>
      Promise.all([getModelsConfig(req), getEndpointsConfig(req)]).then(([models, endpoints]) =>
        toDesignerModels(models, endpoints),
      ),
    listTools: createDesignerToolLister({
      listMcpTools: (req) => {
        const { res, sent } = captureJson();
        getMCPTools(req, res);
        return sent;
      },
      listServerTitles: (req) =>
        resolveAllMcpConfigs(req.user.id, req.user).then((servers) =>
          Object.fromEntries(Object.entries(servers).map(([name, config]) => [name, config.title])),
        ),
    }),
    listWorkflowComponents: createWorkflowComponentReader({
      origin: resolveLangflowOrigin(),
      apiKey: process.env.LANGFLOW_API_KEY,
    }),
    canCreateAgent: (req) =>
      checkAccess({
        req,
        user: req.user,
        permissionType: PermissionTypes.AGENTS,
        permissions: [Permissions.USE, Permissions.CREATE],
        getRoleByName: db.getRoleByName,
      }),
    createAgent: writer.createAgent,
    updateAgent: writer.updateAgent,
    runAgent: createDesignerAgentRunner({
      ports: remoteAgentPorts,
      executor: createRemoteAgentExecutor(remoteAgentPorts.deps),
      canRunAgent: (req, agentId) =>
        checkRemoteAgentAccess({
          userId: req.user.id,
          role: req.user.role,
          idOnTheSource: req.user.idOnTheSource,
          agentId,
          getAgent: db.getAgent,
          getEffectivePermissions,
        }).then((access) => access.hasAccess),
    }),
    proposals: createDesignerProposalStore(standardCache('tars_designer_proposals')),
  };
  return deps;
};

configureTarsDesigner(() => ({ deps: getTarsDesignerDeps(), mintId: () => nanoid() }));

module.exports = { getTarsDesignerDeps };
