import { createWorkflowComponentReader } from './components';

const index = {
  triggers: {
    ScheduleTrigger: { display_name: 'Schedule Trigger', legacy: false },
    OldTrigger: { display_name: 'Old Trigger', legacy: true },
  },
  microsoft: { SendMail: { display_name: 'Send Mail' } },
  component_display_names: { ScheduleTrigger: 'Schedule Trigger' },
};

const answering = (body: object, status = 200) =>
  jest.fn(async () => new Response(JSON.stringify(body), { status }));

describe('Workflow component reader', () => {
  it('reduces the listing to current components by category', async () => {
    const fetch = answering(index);
    const read = createWorkflowComponentReader({ origin: 'http://langflow', apiKey: 'key', fetch });

    expect(await read(1000)).toEqual([
      { category: 'triggers', name: 'Schedule Trigger', type: 'ScheduleTrigger' },
      { category: 'microsoft', name: 'Send Mail', type: 'SendMail' },
    ]);
    expect(fetch).toHaveBeenCalledWith(
      'http://langflow/api/v1/all',
      expect.objectContaining({ headers: { 'x-api-key': 'key' } }),
    );
  });

  it('reuses the list until it is older than asked for', async () => {
    const fetch = answering(index);
    let clock = 0;
    const read = createWorkflowComponentReader({
      origin: 'http://langflow',
      apiKey: 'key',
      fetch,
      now: () => clock,
    });
    await read(1000);
    clock = 999;
    await read(1000);
    expect(fetch).toHaveBeenCalledTimes(1);
    clock = 1000;
    await read(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('serves the last list when a later read fails, and nothing when none was ever read', async () => {
    const fetch = jest
      .fn<Promise<Response>, []>()
      .mockResolvedValueOnce(new Response(JSON.stringify(index)))
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(new Response('nope', { status: 503 }));
    const read = createWorkflowComponentReader({ origin: 'http://langflow', apiKey: 'key', fetch });
    const first = await read(0);
    expect(await read(0)).toEqual(first);
    expect(await read(0)).toEqual(first);

    const never = createWorkflowComponentReader({
      origin: 'http://langflow',
      apiKey: 'key',
      fetch: jest.fn(async () => {
        throw new Error('down');
      }),
    });
    expect(await never(0)).toBeUndefined();
  });

  it('asks nothing where Workflow is not deployed', async () => {
    const fetch = answering(index);
    expect(
      await createWorkflowComponentReader({ origin: null, apiKey: 'key', fetch })(0),
    ).toBeUndefined();
    expect(
      await createWorkflowComponentReader({ origin: 'http://langflow', apiKey: undefined, fetch })(
        0,
      ),
    ).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});
