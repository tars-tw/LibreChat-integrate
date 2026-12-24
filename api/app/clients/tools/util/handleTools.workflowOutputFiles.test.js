/** TARS: guards the Workflow file downloader and the decryptor passed to `attachMCPFileOutputs` in
 *  `loadTools` across upstream rebases. Without the first every file Langflow returns as a link is
 *  dropped; without the second an encrypted file a tool returns is read and saved as ciphertext. */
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
          tars_mcp_files: [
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
    expect(fileArtifactBuffer(artifact.tars_mcp_files[0]).toString()).toBe('zip-bytes');
  });
  it('decrypts an encrypted file a tool returns before it is read or saved', async () => {
    process.env.TARS_AUTH_URL = 'http://tars.test:5000';
    const plain = Buffer.from('PK\u0003\u0004 workbook');
    const policy = {
      enabled: true,
      trigger_mode: 'magic_bytes',
      magic_headers: [{ offset: 0, format: 'ascii', value: 'IGEF' }],
      scopes: { librechat_chat: true },
    };
    const sysConfig = [{ key: 'KEY_LANGFLOW_API_KEY', value: 'svc-key', status: 'active' }];
    const json = (body) =>
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
    global.fetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.endsWith('/api/settings/list_sys_configs')) {
        return json(sysConfig);
      }
      if (target.endsWith('/api/langflow-service/files/decryption-policy')) {
        return json({ success: true, data: policy });
      }
      if (target.endsWith('/api/langflow-service/files/decrypt')) {
        return new Response(plain, { headers: { 'X-TARS-Decrypt-Status': 'decrypted' } });
      }
      throw new Error(`unexpected fetch ${target}`);
    });
    const encrypted = Buffer.concat([Buffer.from('IGEF'), plain]);
    mockCreateMCPTool.mockResolvedValue({
      name: TOOL,
      mcp: true,
      mcpRawServerName: SERVER,
      func: async () => [
        'Done',
        {
          tars_mcp_files: [
            {
              filename: 'report.zip',
              mimeType: 'application/zip',
              data: encrypted.toString('base64'),
              bytes: encrypted.byteLength,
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
      options: { req: { user: { id: 'user-1', tarsId: 'tars-9' }, body: {}, config: {} } },
    });
    const [, artifact] = await loadedTools[0].func({}, undefined, { toolCall: { id: 'call_2' } });

    expect(fileArtifactBuffer(artifact.tars_mcp_files[0])).toEqual(plain);
    const decryptCall = global.fetch.mock.calls.find(([url]) =>
      String(url).endsWith('/api/langflow-service/files/decrypt'),
    );
    expect(decryptCall[1].headers['X-TARS-Source-Channel']).toBe('librechat_mcp_output');
    expect(decryptCall[1].headers['X-TARS-User-Id']).toBe('tars-9');
  });
});
