/**
 * TARS seam guard for `MCPManager.callTool`: an MCP App's view is saved with the chat together
 * with its call's arguments, so it must get the ones the model wrote (`writtenTarsMcpArguments`),
 * never the copy that holds an attachment's content. A rebase that loses it stores whole files in
 * the conversation, or drops the view of a call with a larger one.
 */
import type { IUser } from '@librechat/data-schemas';
import type { TarsMcpFileToolCandidate } from '~/tars/mcp/files';
import type { TarsTurnFiles } from '~/tars/files/turn';
import type * as t from '~/mcp/types';
import { describeExternalFileFields } from '~/tars/mcp/fields';
import { attachTarsMcpFileInputs } from '~/tars/mcp/files';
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

const user = { id: 'tars-seam-user' } as IUser;
const serverConfig: t.SSEOptions = { type: 'sse', url: 'https://api.example.com' };
const resourceUri = 'ui://viewer';
const CONTENT = Buffer.from('the whole document');

it("sends the file's content and saves the app's view without it", async () => {
  (graphUtils.preProcessGraphTokens as jest.Mock).mockImplementation(async (options) => options);
  const request = jest.fn(async ({ method }: { method: string; params?: unknown }) =>
    method === 'tools/call'
      ? { content: [{ type: 'text', text: 'stored' }] }
      : { contents: [{ uri: resourceUri, mimeType: 'text/html;profile=mcp-app', text: '<p/>' }] },
  );
  const connection = {
    createdAt: 1,
    toolListVersion: 0,
    timeout: 30000,
    isConnected: jest.fn().mockResolvedValue(true),
    setRequestHeaders: jest.fn(),
    getMCPAppRuntimeTarget: jest.fn(() => ({ type: 'sse', url: serverConfig.url })),
    fetchOrderedToolsSnapshot: jest.fn().mockResolvedValue({
      tools: [{ name: 'view', inputSchema: { type: 'object' }, _meta: { ui: { resourceUri } } }],
      complete: true,
    }),
    client: { request, getServerCapabilities: () => ({ resources: {} }) },
  } as unknown as MCPConnection;
  const manager = new MCPManager(undefined, undefined, {
    create: jest.fn(() => 'binding'),
    verify: jest.fn(() => true),
    identify: jest.fn(() => 'identity'),
    readScope: jest.fn(),
  });
  jest.spyOn(manager, 'getConnection').mockResolvedValue(connection);

  const tool: TarsMcpFileToolCandidate = {
    name: 'view_mcp_docs',
    mcp: true,
    mcpRawServerName: 'docs',
    mcpJsonSchema: describeExternalFileFields({
      type: 'object',
      properties: { file_base64: { type: 'string' } },
    }),
    func: (async (toolArguments: Record<string, unknown>) =>
      manager.callTool({
        user,
        serverName: 'docs',
        serverConfig,
        toolName: 'view',
        provider: 'openai',
        toolArguments,
        flowManager: {} as Parameters<MCPManager['callTool']>[0]['flowManager'],
        mcpApps: { enabled: true, legacyHtmlEnabled: true },
      })) as unknown as TarsMcpFileToolCandidate['func'],
  };
  attachTarsMcpFileInputs([tool], {
    getTurnFiles: () =>
      ({ attachments: [{ id: 'pdf-1', filename: 'report.pdf' }] }) as unknown as TarsTurnFiles,
    userId: user.id,
    readFile: async () => ({ data: CONTENT, type: 'application/pdf' }),
  });

  const [, artifacts] = (await (tool.func as (args: object) => Promise<unknown>)({
    file_base64: 'pdf-1',
  })) as Awaited<ReturnType<MCPManager['callTool']>>;

  const base64 = CONTENT.toString('base64');
  expect(request.mock.calls[0][0].params).toMatchObject({ arguments: { file_base64: base64 } });
  expect(artifacts?.ui_resources?.data?.[0]).toMatchObject({
    uri: resourceUri,
    toolArgs: { file_base64: 'pdf-1' },
  });
  expect(JSON.stringify(artifacts)).not.toContain(base64);
});
