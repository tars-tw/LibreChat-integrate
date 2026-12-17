const express = require('express');
const request = require('supertest');

const mockFindAgents = jest.fn();
const mockMcpConfig = { tars_crm: { title: 'Customer records' } };

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));
jest.mock('~/models', () => ({ getAgents: (...args) => mockFindAgents(...args) }));
jest.mock('~/server/services/Files/strategies', () => ({ getStrategyFunctions: jest.fn() }));
const mockListSkills = jest.fn(async () => ({ skills: [{ _id: 's1', name: 'tone' }] }));
jest.mock('~/server/services/Endpoints/agents/skillDeps', () => ({
  getSkillDbMethods: () => ({ listSkillsByAccess: mockListSkills }),
}));
jest.mock('~/server/utils/import/importBatchBuilder', () => ({
  createImportBatchBuilder: jest.fn(),
}));
jest.mock('./relay', () => ({ relayTarsError: jest.fn() }));
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = { id: 'u1', tarsId: '42' };
    next();
  },
  requireTarsMenuAccess: () => (_req, _res, next) => next(),
  configMiddleware: (req, _res, next) => {
    req.config = { mcpConfig: mockMcpConfig };
    next();
  },
}));
jest.mock('@librechat/api', () => ({
  fetchTarsAuditReport: jest.fn(),
  fetchTarsMessageTrace: jest.fn(),
  TARS_AGENT_HISTORY_FIELDS: 'id versions.model',
  nameTarsMessageTrace: jest.fn(),
  sendTarsAuditError: jest.fn((res) => res.status(502).json({ code: 'failed' })),
  fetchTarsAuditFilterOptions: jest.fn(),
  createTarsReplayHandlers: jest.fn(() => ({
    describe: (_req, res) => res.end(),
    create: (_req, res) => res.end(),
  })),
  createTarsAuditDocumentHandler: jest.fn(() => (_req, res) => res.end()),
}));

const { fetchTarsMessageTrace, nameTarsMessageTrace } = require('@librechat/api');

const app = express();
app.use(require('./audit'));

describe('GET /audit/messages/:messageId/trace', () => {
  /** Without the config and the agent store the panel falls back to ids and server codes. */
  it('names the trace from the agent store and the MCP servers in the app config', async () => {
    const trace = { trace: [] };
    fetchTarsMessageTrace.mockResolvedValue(trace);
    nameTarsMessageTrace.mockResolvedValue({ ...trace, names: { agent: 'Helper', servers: {} } });

    const response = await request(app).get('/audit/messages/m-1/trace');

    expect(response.status).toBe(200);
    expect(response.body.names).toEqual({ agent: 'Helper', servers: {} });
    expect(fetchTarsMessageTrace).toHaveBeenCalledWith('42', 'm-1');
    const [admin, named, sources] = nameTarsMessageTrace.mock.calls[0];
    expect(admin).toBe('42');
    expect(named).toBe(trace);
    expect(sources.mcpConfig).toBe(mockMcpConfig);
    await sources.directory.findAgents(['agent_abc']);
    expect(mockFindAgents).toHaveBeenCalledWith(
      { id: { $in: ['agent_abc'] } },
      expect.stringContaining('name'),
    );
    mockFindAgents.mockResolvedValueOnce([{ id: 'agent_abc' }]).mockResolvedValueOnce([]);
    expect(await sources.directory.findAgentHistory('agent_abc')).toEqual({ id: 'agent_abc' });
    expect(mockFindAgents).toHaveBeenLastCalledWith({ id: 'agent_abc' }, 'id versions.model');
    expect(await sources.directory.findAgentHistory('agent_gone')).toBeNull();
    expect(await sources.directory.findSkills(['s1'])).toEqual([{ _id: 's1', name: 'tone' }]);
    expect(mockListSkills).toHaveBeenCalledWith({ accessibleIds: ['s1'], limit: 100 });
  });

  it('classifies a failed read', async () => {
    fetchTarsMessageTrace.mockRejectedValue(new Error('down'));
    expect((await request(app).get('/audit/messages/m-1/trace')).status).toBe(502);
  });
});
