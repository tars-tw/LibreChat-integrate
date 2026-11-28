jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { tarsEdaFeatures } from 'librechat-data-provider';
import type { Response } from 'express';
import { rewriteTarsAssetLinks } from './assets';
import { createTarsEdaHandlers, isTarsEdaEnabled, runTarsEdaRuleCommand } from './eda';

const SECRET = 'test-secret';

const reply = (status: number, body: unknown): Response =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as unknown as Response;

const functions = (block: Record<string, unknown>): string => JSON.stringify(block);

const EDA_BRAIN = functions({
  'plugin:eda_pdf_to_netlist': { enabled: true },
  'plugin:eda_rule_workshop': { enabled: true },
});

const domains = (domainFunctions: string) =>
  reply(200, { sys_domains: [{ id: 100, name: '通用腦', domain_functions: domainFunctions }] });

const respond = () => {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

const request = (overrides: Record<string, unknown>) =>
  ({
    user: { tarsId: '42' },
    params: {},
    query: { domain_id: '100' },
    body: {},
    ...overrides,
  }) as unknown as Parameters<ReturnType<typeof createTarsEdaHandlers>['listRecords']>[0];

describe('tars eda', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    process.env.TARS_JWT_SECRET = SECRET;
    process.env.JWT_SECRET = 'relay-secret';
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    delete process.env.TARS_AUTH_URL;
    delete process.env.TARS_JWT_SECRET;
    delete process.env.JWT_SECRET;
  });

  describe('tarsEdaFeatures', () => {
    it('shows nothing on a brain without the tools', () => {
      expect(tarsEdaFeatures(null)).toEqual({ records: false, rules: false, files: false });
      expect(tarsEdaFeatures('not json')).toEqual({ records: false, rules: false, files: false });
    });

    it('shows a screen when its tool is on and its tab is not switched off', () => {
      expect(tarsEdaFeatures(EDA_BRAIN)).toEqual({ records: true, rules: true, files: true });
      expect(
        tarsEdaFeatures(
          functions({
            'plugin:eda_pdf_to_netlist': { enabled: true },
            'chat_tab:domain_files': { enabled: false },
          }),
        ),
      ).toEqual({ records: true, rules: false, files: false });
    });
  });

  it('is off without pwc_tars and when the deployment switches it off', () => {
    expect(isTarsEdaEnabled()).toBe(true);
    expect(isTarsEdaEnabled({ eda: { enabled: false } })).toBe(false);
    delete process.env.TARS_AUTH_URL;
    expect(isTarsEdaEnabled()).toBe(false);
  });

  it('relays conversion and example picture links', () => {
    expect(rewriteTarsAssetLinks('http://h/static/eda/output/kb/run.zip')).toMatch(
      /^\/api\/tars\/static\/eda\/output\/kb\/run\.zip\?sig=[\w-]{22}$/,
    );
    expect(rewriteTarsAssetLinks('http://h/static/eda_output/kb/run.zip')).toMatch(
      /^\/api\/tars\/static\/eda_output\/kb\/run\.zip\?sig=[\w-]{22}$/,
    );
    expect(rewriteTarsAssetLinks('http://h/static/eda/output/kb/run.exe')).toBe(
      'http://h/static/eda/output/kb/run.exe',
    );
  });

  describe('runTarsEdaRuleCommand', () => {
    it('runs the command as the user and unwraps the result', async () => {
      fetchMock.mockResolvedValue(reply(200, { ok: true, result: { order: ['builtin:NFET'] } }));
      const result = await runTarsEdaRuleCommand(
        '42',
        { kind: 'brain', id: '100' },
        'rule.order',
        {},
      );
      expect(result).toEqual({ order: ['builtin:NFET'] });
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe('http://tars.test/api/eda_rules/rule.order?user_id=42');
      expect(init.method).toBe('POST');
    });

    it('names the brain for a command that reads a library file', async () => {
      fetchMock.mockResolvedValue(reply(200, { ok: true, result: { job: 'j1' } }));
      await runTarsEdaRuleCommand('42', { kind: 'brain', id: '100' }, 'corpus.add_file', {
        file_id: 7,
        domain_id: '9',
      });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ file_id: 7, domain_id: '100' });
    });

    it('names the agent, and nothing the client named, for an agent that owns the library', async () => {
      fetchMock.mockResolvedValue(reply(200, { ok: true, result: { job: 'j1' } }));
      await runTarsEdaRuleCommand('42', { kind: 'agent', id: 'agent_a' }, 'truth.add_file', {
        file_id: 7,
        domain_id: '9',
        agent_id: 'agent_other',
      });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        file_id: 7,
        agent_id: 'agent_a',
      });
    });

    it('signs each example picture of the catalog', async () => {
      fetchMock.mockResolvedValue(
        reply(200, {
          ok: true,
          result: {
            labels: {},
            items: [
              { rule: 'a', example_url: '/static/eda/previews/a.png' },
              { rule: 'b', example_url: null },
            ],
          },
        }),
      );
      const catalog = (await runTarsEdaRuleCommand(
        '42',
        { kind: 'brain', id: '100' },
        'rule.catalog',
        {},
      )) as {
        items: Array<{ example_link: string | null }>;
      };
      expect(catalog.items[0].example_link).toMatch(
        /^\/api\/tars\/static\/eda\/previews\/a\.png\?sig=/,
      );
      expect(catalog.items[1].example_link).toBeNull();
    });
  });

  describe('handlers', () => {
    let handlers: ReturnType<typeof createTarsEdaHandlers>;

    beforeEach(() => {
      handlers = createTarsEdaHandlers();
    });

    it('reads a brain once for the reads that follow a job', async () => {
      fetchMock
        .mockResolvedValueOnce(domains(EDA_BRAIN))
        .mockResolvedValue(reply(200, { ok: true, result: { state: 'running' } }));
      const poll = () =>
        handlers.runRuleCommand(
          request({ params: { command: 'job.result' }, body: { job: 'j1' } }),
          respond() as unknown as Response,
        );
      await poll();
      await poll();
      await poll();
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('refuses an account that is not linked to pwc_tars', async () => {
      const res = respond();
      await handlers.listRecords(request({ user: {} }), res as unknown as Response);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a screen the brain does not show', async () => {
      fetchMock.mockResolvedValue(domains(functions({})));
      const res = respond();
      await handlers.listRecords(request({}), res as unknown as Response);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('lists the conversions of a brain that shows them', async () => {
      fetchMock
        .mockResolvedValueOnce(domains(EDA_BRAIN))
        .mockResolvedValueOnce(reply(200, [{ id: 1 }]));
      const res = respond();
      await handlers.listRecords(request({}), res as unknown as Response);
      expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
      expect(String(fetchMock.mock.calls[1][0])).toBe(
        'http://tars.test/api/eda_conversion_records?user_id=42&domain_id=100',
      );
    });

    it('refuses a command name that is not a command', async () => {
      fetchMock.mockResolvedValue(domains(EDA_BRAIN));
      const res = respond();
      await handlers.runRuleCommand(
        request({ params: { command: '../message' } }),
        res as unknown as Response,
      );
      expect(res.status).toHaveBeenCalledWith(404);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("relays pwc_tars's reason for a refused command", async () => {
      fetchMock
        .mockResolvedValueOnce(domains(EDA_BRAIN))
        .mockResolvedValueOnce(reply(400, { ok: false, error: '順序裡有不認得的規則' }));
      const res = respond();
      await handlers.runRuleCommand(
        request({ params: { command: 'rule.order_set' }, body: { order: ['x'] } }),
        res as unknown as Response,
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: '順序裡有不認得的規則' });
    });

    describe('for a saved agent that owns the data', () => {
      const CONVERTER = ['tars_plugin_eda_pdf_to_netlist'];
      const agentRequest = (overrides: Record<string, unknown> = {}) =>
        request({ query: { agent_id: 'agent_a' }, ...overrides });
      const withAgent = (tools: readonly string[] | null) => {
        const findAgentTools = jest.fn().mockResolvedValue(tools);
        return { findAgentTools, handlers: createTarsEdaHandlers({ findAgentTools }) };
      };

      it('lists the conversions of an agent the user may use, without reading any brain', async () => {
        const { handlers: own, findAgentTools } = withAgent(CONVERTER);
        fetchMock.mockResolvedValueOnce(reply(200, [{ id: 1 }]));
        const res = respond();
        await own.listRecords(agentRequest(), res as unknown as Response);
        expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
        expect(findAgentTools).toHaveBeenCalledWith(expect.anything(), 'agent_a');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0][0])).toBe(
          'http://tars.test/api/eda_conversion_records?user_id=42&agent_id=agent_a',
        );
      });

      it('offers the agents that carry a schematic tool, with the screens of each', async () => {
        const listAgentsWithTools = jest.fn().mockResolvedValue([
          { id: 'agent_a', name: '電路圖', tools: CONVERTER },
          { id: 'agent_b', name: null, tools: ['tars_plugin_eda_rule_workshop', 'web_search'] },
          { id: 'agent_c', name: '別的', tools: ['web_search'] },
          { id: 'not an agent id', name: '壞資料', tools: CONVERTER },
        ]);
        const res = respond();
        await createTarsEdaHandlers({ listAgentsWithTools }).listAgentOwners(
          agentRequest({ query: {} }),
          res as unknown as Response,
        );
        expect(listAgentsWithTools).toHaveBeenCalledWith(expect.anything(), [
          'tars_plugin_eda_pdf_to_netlist',
          'tars_plugin_eda_rule_workshop',
        ]);
        expect(res.json).toHaveBeenCalledWith([
          { id: 'agent_a', name: '電路圖', features: { records: true, rules: false, files: true } },
          {
            id: 'agent_b',
            name: 'agent_b',
            features: { records: false, rules: true, files: false },
          },
        ]);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('offers no agent when the host gives no way to list them', async () => {
        const res = respond();
        await handlers.listAgentOwners(agentRequest({ query: {} }), res as unknown as Response);
        expect(res.json).toHaveBeenCalledWith([]);
      });

      it('refuses an agent the user may not use, and asks pwc_tars nothing', async () => {
        const { handlers: own } = withAgent(null);
        const res = respond();
        await own.listFiles(agentRequest(), res as unknown as Response);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('refuses every agent when the host gives no way to check one', async () => {
        const res = respond();
        await handlers.listFiles(agentRequest(), res as unknown as Response);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('refuses a screen whose tool the agent does not carry', async () => {
        const { handlers: own } = withAgent(CONVERTER);
        const res = respond();
        await own.runRuleCommand(
          agentRequest({ params: { command: 'rule.catalog' } }),
          res as unknown as Response,
        );
        expect(res.status).toHaveBeenCalledWith(403);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('refuses an owner that is not shaped like an agent id', async () => {
        const { handlers: own, findAgentTools } = withAgent(CONVERTER);
        const res = respond();
        await own.listRecords(
          agentRequest({ query: { agent_id: '../100' } }),
          res as unknown as Response,
        );
        expect(res.status).toHaveBeenCalledWith(400);
        expect(findAgentTools).not.toHaveBeenCalled();
      });

      it('names the agent when deleting a row it owns, once the user may use it', async () => {
        const { handlers: own } = withAgent(CONVERTER);
        fetchMock.mockResolvedValueOnce(reply(200, { status: 'deleted' }));
        const res = respond();
        await own.removeRecord(
          agentRequest({ params: { id: 'abc123' } }),
          res as unknown as Response,
        );
        expect(res.json).toHaveBeenCalledWith({ id: 'abc123' });
        expect(String(fetchMock.mock.calls[0][0])).toBe(
          'http://tars.test/api/eda_conversion_records/abc123?user_id=42&agent_id=agent_a',
        );
      });

      it('does not reach a row through an agent the user may not use', async () => {
        const { handlers: own } = withAgent(null);
        const res = respond();
        await own.removeFile(
          agentRequest({ params: { id: 'abc123' } }),
          res as unknown as Response,
        );
        expect(res.status).toHaveBeenCalledWith(403);
        expect(fetchMock).not.toHaveBeenCalled();
      });
    });

    it('rejects an id that is not a number', async () => {
      const res = respond();
      await handlers.removeRecord(
        request({ params: { id: '1/../2' } }),
        res as unknown as Response,
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
