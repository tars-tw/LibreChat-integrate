/** TARS: guards `outputFileLinks` in `loadBaseConfig` across upstream rebases. Without it Langflow
 *  silently falls back to inline base64, capped at 3.5MB. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const { Constants } = require('librechat-data-provider');

jest.mock('~/server/services/start/tools', () => ({ loadAndFormatTools: jest.fn(() => ({})) }));
jest.mock('~/models', () => ({
  initializeMessageBudget: jest.fn(),
  initializeChannelStorageConfig: jest.fn(),
  getApplicableConfigs: jest.fn().mockResolvedValue([]),
  getUserPrincipals: jest.fn().mockResolvedValue([]),
}));

const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'librechat-workflow-output-'));
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

process.env.CONFIG_PATH = path.join(configDir, 'librechat.yaml');
process.env.VITE_LANGFLOW_URL = 'http://langflow.test:7860';
delete process.env.TARS_AUTH_URL;
fs.writeFileSync(
  process.env.CONFIG_PATH,
  yaml.dump({
    version: Constants.CONFIG_VERSION,
    mcpServers: {
      workflow: {
        type: 'streamable-http',
        url: 'http://langflow.test:7860/api/v1/tars/mcp/streamable',
        headers: { 'x-api-key': 'sys-key' },
      },
    },
  }),
);

const { getAppConfig, invalidateConfigCaches } = require('../app');

const loadWorkflowHeaders = async () => {
  await invalidateConfigCaches();
  return (await getAppConfig({ baseOnly: true })).mcpConfig.workflow.headers;
};

describe('Workflow output-file links in the base config', () => {
  beforeEach(() => {
    global.fetch = jest.fn(async () => new Response('', { status: 404 }));
  });

  afterAll(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  it('asks Langflow for links once LibreChat can download from it', async () => {
    process.env.LANGFLOW_API_KEY = 'sys-key';
    expect(await loadWorkflowHeaders()).toEqual({
      'x-api-key': 'sys-key',
      'x-tars-output-file-ref': '1',
    });
  });

  it('keeps inline delivery without a Langflow key', async () => {
    delete process.env.LANGFLOW_API_KEY;
    expect(await loadWorkflowHeaders()).toEqual({ 'x-api-key': 'sys-key' });
  });
});
