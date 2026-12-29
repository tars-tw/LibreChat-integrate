/** TARS: guards `attachTarsMcpFileInputs` in `loadTools` across upstream rebases. Without it a
 *  tool that takes a file gets the bare file_id: pwc_tars refuses the call, and a server LibreChat
 *  connects to itself stores the id as if it were the file. */
const { Readable } = require('stream');

const mockCreateMCPTool = jest.fn();
const mockGetFiles = jest.fn();
const mockGetDownloadStream = jest.fn();

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  getUserPluginAuthValue: jest.fn(),
  getFiles: (...args) => mockGetFiles(...args),
}));
jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: () => ({
    getDownloadStream: (...args) => mockGetDownloadStream(...args),
  }),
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
      url: 'http://127.0.0.1:3080/api/tars/mcp/srv-docs',
    }),
  })),
}));

const { Constants, TARS_MCP_FILES_ARGUMENT } = require('librechat-data-provider');
const { primeTarsTurnFiles, describeTarsFileFields } = require('@librechat/api');
const { loadTools } = require('./handleTools');

describe('loadTools — files for MCP tools', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const load = async (tars, server = 'tars_docs') => {
    const toolKey = `upload${Constants.mcp_delimiter}${server}`;
    process.env.TARS_AUTH_URL = 'http://tars.test:5000';
    process.env.JWT_SECRET = 'mcp-file-inputs-test-secret';
    const func = jest.fn(async () => ['Done', undefined]);
    mockCreateMCPTool.mockResolvedValue({
      name: toolKey,
      mcp: true,
      mcpRawServerName: server,
      mcpJsonSchema: describeTarsFileFields({
        type: 'object',
        properties: { file: { type: 'string', 'x-tars-file': { encoding: 'binary' } } },
      }),
      func,
    });
    const req = { user: { id: 'user-1' }, body: {}, config: { config: { tars } } };
    await primeTarsTurnFiles(req, {
      requestFileIds: ['pdf-1'],
      findOwnedFiles: async () => [{ file_id: 'pdf-1', filename: 'report.pdf' }],
    });
    const { loadedTools } = await loadTools({
      user: 'user-1',
      tools: [toolKey],
      functions: true,
      options: { req },
    });
    return { func, call: (args) => loadedTools[0].func(args, undefined, {}) };
  };

  it('hands the tool a grant for the attachment its file field names', async () => {
    const { func, call } = await load();

    await call({ file: 'pdf-1' });

    expect(func.mock.calls[0][0]).toEqual({
      file: 'pdf-1',
      [TARS_MCP_FILES_ARGUMENT]: [
        expect.objectContaining({ key: 'pdf-1', id: 'pdf-1', filename: 'report.pdf' }),
      ],
    });
  });

  it("puts the user's own stored file in a call to a server LibreChat connects to", async () => {
    const stored = { file_id: 'pdf-1', filename: 'report.pdf', source: 'local', filepath: '/f' };
    mockGetFiles.mockResolvedValue([stored]);
    mockGetDownloadStream.mockResolvedValue(Readable.from([Buffer.from('%PDF-1.4')]));
    const { func, call } = await load(undefined, 'docs');

    await call({ file: 'pdf-1' });

    expect(func.mock.calls[0][0]).toEqual({ file: Buffer.from('%PDF-1.4').toString('base64') });
    expect(mockGetFiles).toHaveBeenCalledWith({ file_id: 'pdf-1', user: 'user-1' });
    expect(mockGetDownloadStream).toHaveBeenCalledWith(
      expect.objectContaining({ user: { id: 'user-1' } }),
      '/f',
    );
  });

  it('follows tars.mcpFileInputs from librechat.yaml', async () => {
    const { func, call } = await load({ mcpFileInputs: { enabled: false } });

    await expect(call({ file: 'pdf-1' })).rejects.toThrow('turned off');
    expect(func).not.toHaveBeenCalled();
  });
});
