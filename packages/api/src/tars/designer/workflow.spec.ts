import jwt from 'jsonwebtoken';
import { WorkflowBuildError, createWorkflowBuilder } from './workflow';

const SECRET = ['workflow', 'builder', 'test', 'secret', '0123456789abcdef'].join('-');

const answering = (status: number, body: object) =>
  jest.fn(
    async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status }),
  );

const BUILT = {
  flow_id: 'flow-1',
  name: '查訂單',
  project_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  published: true,
  tool_name: 'lookup_order',
  node_count: 2,
  edge_count: 1,
  triggers: [{ id: 't1', name: 'Schedule every day', kind: 'schedule', state: 'pending' }],
};

const builder = (fetch: ReturnType<typeof answering>, origin: string | null = 'http://langflow') =>
  createWorkflowBuilder({ origin, secret: SECRET, fetch });

describe('Workflow builder client', () => {
  it('asks Langflow to build for the named user, with a token only this backend could sign', async () => {
    const fetch = answering(201, BUILT);

    const built = await builder(fetch).build(
      'tars-alice',
      { spec: 'name: 查訂單', toolName: 'lookup_order', toolDescription: '查訂單狀態' },
      5000,
    );

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://langflow/api/v1/tars/builder/flows');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      tars_id: 'tars-alice',
      spec: 'name: 查訂單',
      tool_name: 'lookup_order',
      tool_description: '查訂單狀態',
    });
    const bearer = String(new Headers(init.headers).get('authorization')).replace('Bearer ', '');
    expect(
      jwt.verify(bearer, SECRET, { audience: 'langflow-service', issuer: 'librechat' }),
    ).toBeTruthy();
    expect(built).toEqual({
      flowId: 'flow-1',
      name: '查訂單',
      projectId: BUILT.project_id,
      toolName: 'lookup_order',
      triggers: [{ name: 'Schedule every day', kind: 'schedule', state: 'pending' }],
    });
  });

  it('replaces a flow it built before, and reports an unpublished one as having no tool', async () => {
    const fetch = answering(200, { ...BUILT, published: false, tool_name: 'stale' });

    const built = await builder(fetch).build('tars-alice', { spec: 's', flowId: 'flow 1' }, 5000);

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://langflow/api/v1/tars/builder/flows/flow%201');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ tars_id: 'tars-alice', spec: 's' });
    expect(built.toolName).toBeNull();
  });

  it("hands back Langflow's own reason for a build it turned down", async () => {
    const refused = answering(400, {
      detail: { code: 'build_failed', message: 'Unknown component: OutlookSendMail' },
    });

    const error = await builder(refused)
      .build('tars-alice', { spec: 's' }, 5000)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(WorkflowBuildError);
    expect(error).toMatchObject({
      status: 400,
      code: 'build_failed',
      message: 'Unknown component: OutlookSendMail',
    });
  });

  it('tells a Langflow without the builder routes from one that refused', async () => {
    const missing = await builder(answering(404, { detail: 'Not Found' }))
      .build('tars-alice', { spec: 's' }, 5000)
      .catch((caught: unknown) => caught);
    const noAccount = await builder(
      answering(409, { detail: { code: 'account_missing', message: 'no account' } }),
    )
      .build('tars-alice', { spec: 's' }, 5000)
      .catch((caught: unknown) => caught);

    expect(missing).toMatchObject({ code: 'builder_unavailable', status: 404 });
    expect(noAccount).toMatchObject({ code: 'account_missing', status: 409 });
  });

  it('fails without a request where Workflow is not set up, and when Langflow cannot be reached', async () => {
    const fetch = answering(201, BUILT);
    const unconfigured = await builder(fetch, null)
      .build('tars-alice', { spec: 's' }, 5000)
      .catch((caught: unknown) => caught);
    const down = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const unreachable = await createWorkflowBuilder({
      origin: 'http://langflow',
      secret: SECRET,
      fetch: down,
    })
      .describe('tars-alice', ['ChatInput'], 5000)
      .catch((caught: unknown) => caught);

    expect(fetch).not.toHaveBeenCalled();
    expect(unconfigured).toMatchObject({ code: 'unconfigured', status: 503 });
    expect(unreachable).toMatchObject({ code: 'unreachable', status: 503 });
  });

  it('asks how components are wired for the named user', async () => {
    const fetch = answering(200, { ChatInput: { outputs: [{ name: 'message' }] } });

    const described = await builder(fetch).describe('tars-alice', ['ChatInput'], 5000);

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://langflow/api/v1/tars/builder/components/describe');
    expect(JSON.parse(String(init.body))).toEqual({
      tars_id: 'tars-alice',
      component_types: ['ChatInput'],
    });
    expect(described.ChatInput.outputs).toEqual([{ name: 'message' }]);
  });
});
