/** TARS: guards the Workflow file downloader passed to `attachMCPFileOutputs` in `loadTools` across
 *  upstream rebases. Without it every file Langflow returns as a link is dropped. */
const mockCreateMCPTool = jest.fn();

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  getUserPluginAuthValue: jest.fn(),
}));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn().mockResolvedValue({}),
  getCachedTools: jest.fn().mockResolvedValue({}),
  getMCPServerTools: jest.fn().mockResolvedValue({}),
}));
jest.mock('./fileSearch', () => ({ createFileSearchTool: jest.fn(), primeFiles: jest.fn() }));
jest.mock('~/server/services/Files/Code/process', () => ({ primeFiles: jest.fn() }));
jest.mock('~/server/services/MCP', () => ({
  createMCPTool: (...args) => mockCreateMCPTool(...args),
  createMCPTools: jest.fn(),
  createMCPPermissionContext: jest.fn(() => ({
    canUseServers: jest.fn().mockResolvedValue(true),
  })),
  resolveConfigServers: jest.fn().mockResolvedValue({}),
  resolveMcpServerContext: jest.fn(async () => ({ configServers: {}, serverNames: [] })),
  resolveCollisionAuditNames: jest.fn(async ({ rawServerNames }) => ({
    names: rawServerNames,
    complete: true,
  })),
}));
jest.mock('~/config', () => ({
  getMCPServersRegistry: jest.fn(() => ({
    getServerConfig: jest.fn().mockResolvedValue({
      type: 'streamable-http',
      url: 'http://langflow.test:7860/api/v1/tars/mcp/streamable',
    }),
  })),
}));

const { Constants } = require('librechat-data-provider');
const { fileArtifactBuffer } = require('@librechat/api');
const { loadTools } = require('./handleTools');

const SERVER = 'workflow_1a2b3c4d';
const TOOL = `report${Constants.mcp_delimiter}${SERVER}`;
const DOWNLOAD_PATH =
  '/api/v1/tars/output-files/11111111-2222-4333-8444-555555555555/report.zip?exp=1800000000&sig=abcdefghijklmnopqrstuvwxyz012345';

describe('loadTools — Workflow output files', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  it('downloads a linked file from the configured Langflow with the system key', async () => {
    process.env.VITE_LANGFLOW_URL = 'http://langflow.test:7860';
    process.env.LANGFLOW_API_KEY = 'sys-key';
    global.fetch = jest.fn(async () => new Response(Buffer.from('zip-bytes')));
    mockCreateMCPTool.mockResolvedValue({
      name: TOOL,
      mcp: true,
      mcpRawServerName: SERVER,
      func: async () => [
        'Done',
        {
          mcp_files: [
            {
              filename: 'report.zip',
              mimeType: 'application/zip',
              data: '',
              bytes: 9,
              downloadPath: DOWNLOAD_PATH,
              attachment: true,
            },
          ],
        },
      ],
    });

    const { loadedTools } = await loadTools({
      user: 'user-1',
      tools: [TOOL],
      functions: true,
      options: { req: { user: { id: 'user-1' }, body: {}, config: {} } },
    });
    const [, artifact] = await loadedTools[0].func({}, undefined, { toolCall: { id: 'call_1' } });

    expect(global.fetch).toHaveBeenCalledWith(
      `http://langflow.test:7860${DOWNLOAD_PATH}&c=call_1`,
      expect.objectContaining({ headers: { 'x-api-key': 'sys-key' } }),
    );
    expect(fileArtifactBuffer(artifact.mcp_files[0]).toString()).toBe('zip-bytes');
  });
});
