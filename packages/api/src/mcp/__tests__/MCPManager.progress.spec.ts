/**
 * Seam guard for both `tools/call` requests in `MCPManager` (`callTool` and the MCP App proxy
 * `appToolCall`): each must go out through `toolCallRequestOptions`
 * (packages/api/src/mcp/progress.ts). Without its `onprogress` the SDK sends no progress token,
 * Langflow reports no progress, and a Workflow tool is cut off at the server's `timeout` again;
 * without `maxTotalTimeout` nothing bounds a flow that keeps reporting. Upstream rewrites these
 * calls' options and `MCPConnection`'s constructor regularly, so a rebase can drop any of them
 * silently.
 */
import type { IUser } from '@librechat/data-schemas';
import type * as t from '~/mcp/types';
import { MCP_APPS_CAPABILITY_PROFILE } from '~/mcp/capabilities';
import { getMCPAppOperationLimits } from '~/mcp/apps/budget';
import { toolCallRequestOptions } from '~/mcp/progress';
import { MCPConnection } from '~/mcp/connection';
import { MCPManager } from '~/mcp/MCPManager';
import * as graphUtils from '~/utils/graph';

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('~/utils/graph', () => ({
  ...jest.requireActual('~/utils/graph'),
  preProcessGraphTokens: jest.fn(),
}));

jest.mock('~/utils/env', () => ({
  ...jest.requireActual('~/utils/env'),
  processMCPEnv: jest.fn((params) => params.options),
}));

jest.mock('~/auth/domain', () => ({
  isMCPDomainAllowed: jest.fn().mockResolvedValue(true),
}));

jest.mock('~/mcp/registry/MCPServersRegistry', () => ({
  MCPServersRegistry: {
    getInstance: () => ({
      getServerConfig: jest.fn(),
      isAppServerConfig: jest.fn(),
      getAllServerConfigs: jest.fn(),
      getOAuthServers: jest.fn(),
      isHiddenFromPrincipal: jest.fn().mockResolvedValue(false),
      shouldEnableSSRFProtection: jest.fn().mockReturnValue(false),
      getAllowedDomains: jest.fn().mockReturnValue(null),
      getAllowedAddresses: jest.fn().mockReturnValue(null),
      resolveAllowlists: jest.fn(async () => ({
        allowedDomains: null,
        allowedAddresses: null,
        useSSRFProtection: false,
      })),
    }),
  },
}));

const user = { id: 'progress-seam-user' } as IUser;
const serverConfig: t.StreamableHTTPOptions = {
  type: 'streamable-http',
  url: 'https://langflow.example.com/api/v1/tars/mcp',
};

const callWith = async (timeouts: { timeout?: number; maxTotalTimeout?: number }) => {
  const request = jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'done' }] });
  const connection = {
    isConnected: jest.fn().mockResolvedValue(true),
    setRequestHeaders: jest.fn(),
    ...timeouts,
    client: { request },
  } as unknown as MCPConnection;
  const manager = new MCPManager();
  jest.spyOn(manager, 'getConnection').mockResolvedValue(connection);
  await manager.callTool({
    user,
    serverName: 'workflow_project',
    serverConfig,
    toolName: 'long_flow',
    provider: 'openai',
    flowManager: {} as Parameters<MCPManager['callTool']>[0]['flowManager'],
  });
  expect(request).toHaveBeenCalledTimes(1);
  return request.mock.calls[0][2];
};

describe('progress seam in MCPManager.callTool', () => {
  beforeEach(() => {
    (graphUtils.preProcessGraphTokens as jest.Mock).mockImplementation(async (options) => options);
  });

  it('asks for progress and restarts the timeout on it', async () => {
    const options = await callWith({ timeout: 60_000, maxTotalTimeout: 1_800_000 });
    expect(options).toMatchObject({
      timeout: 60_000,
      maxTotalTimeout: 1_800_000,
      resetTimeoutOnProgress: true,
    });
    expect(options.onprogress).toEqual(expect.any(Function));
  });

  it('leaves the whole call unbounded when the server sets no maxTotalTimeout', async () => {
    const options = await callWith({ timeout: 60_000 });
    expect(options.maxTotalTimeout).toBeUndefined();
    expect(options.onprogress).toEqual(expect.any(Function));
  });
});

describe('progress seam in MCPManager.appToolCall', () => {
  const appCall = async (connectionTimeout: number) => {
    const request = jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'done' }] });
    const connection = {
      capabilityProfile: MCP_APPS_CAPABILITY_PROFILE,
      createdAt: 1,
      toolListVersion: 1,
      isConnected: jest.fn().mockResolvedValue(true),
      getLastConnectionCheckError: jest.fn(),
      isOAuthAuthenticationError: jest.fn(() => false),
      usesOAuth: jest.fn().mockReturnValue(false),
      setRequestHeaders: jest.fn(),
      getMCPAppRuntimeTarget: jest.fn(() => serverConfig),
      fetchOrderedToolsSnapshot: jest
        .fn()
        .mockResolvedValue({ tools: [{ name: 'long_flow', _meta: {} }], complete: true }),
      timeout: connectionTimeout,
      maxTotalTimeout: 1_800_000,
      client: { request },
    } as unknown as MCPConnection;
    const manager = new MCPManager(undefined, undefined, {
      create: jest.fn(() => 'binding'),
      verify: jest.fn(() => true),
      identify: jest.fn(() => 'server'),
      readScope: jest.fn(() => undefined),
    });
    jest.spyOn(manager, 'getConnection').mockResolvedValue(connection);
    const config = { ...serverConfig, source: 'yaml' } as t.ParsedServerConfig;
    await manager.appToolCall({
      serverName: 'workflow_project',
      serverBinding: 'binding',
      user,
      connectionTarget: { serverConfig: config, connectionOwner: 'operator' },
      allowlists: { allowedDomains: null, allowedAddresses: null, useSSRFProtection: false },
      flowManager: {} as Parameters<MCPManager['appToolCall']>[0]['flowManager'],
      onOAuthCredentialsChanging: jest.fn(async () => async () => undefined),
      toolName: 'long_flow',
      toolArguments: {},
    });
    const call = request.mock.calls.find(([body]) => body.method === 'tools/call');
    expect(call).toBeDefined();
    return call![2];
  };

  it('asks for progress within the app operation budget, not the server maxTotalTimeout', async () => {
    const { timeoutMs } = getMCPAppOperationLimits();
    const options = await appCall(timeoutMs * 2);
    expect(options).toMatchObject({
      timeout: timeoutMs,
      maxTotalTimeout: timeoutMs,
      resetTimeoutOnProgress: true,
    });
    expect(options.onprogress).toEqual(expect.any(Function));
  });

  it('keeps a shorter server timeout as the silence bound', async () => {
    const { timeoutMs } = getMCPAppOperationLimits();
    const options = await appCall(Math.floor(timeoutMs / 2));
    expect(options).toMatchObject({
      timeout: Math.floor(timeoutMs / 2),
      maxTotalTimeout: timeoutMs,
    });
    expect(options.onprogress).toEqual(expect.any(Function));
  });
});

describe('server timeouts on MCPConnection', () => {
  it('carries timeout and maxTotalTimeout from the server config into tools/call', () => {
    const connection = new MCPConnection({
      serverName: 'workflow_project',
      serverConfig: { ...serverConfig, timeout: 60_000, maxTotalTimeout: 1_800_000 },
      useSSRFProtection: false,
    });
    expect(toolCallRequestOptions(connection)).toMatchObject({
      timeout: 60_000,
      maxTotalTimeout: 1_800_000,
      resetTimeoutOnProgress: true,
    });
  });
});
