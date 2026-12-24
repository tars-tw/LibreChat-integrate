import { generateRunTitle } from './run';

const profile = 'gemini-3.5-flash(enterprise)';

jest.mock('~/endpoints/config/providers', () => ({
  resolveTitleConfig: () => ({}),
  getProviderConfig: () => ({
    overrideProvider: 'vertexai',
    getOptions: async () => ({
      provider: 'vertexai',
      llmConfig: { model: 'gemini-3.5-flash', metadata: { tars_model: profile } },
    }),
  }),
}));

type Dependencies = Parameters<typeof generateRunTitle>[0];
type Input = Parameters<typeof generateRunTitle>[1];

/** TARS: the client sends the bare model id, but pwc_tars meters by the profile name. */
it('charges a pwc_tars Vertex title under its profile name', async () => {
  const recordUsage = jest.fn(async () => undefined);
  const generateTitle = jest.fn(async () => ({ title: 'Quarterly report' }));

  const title = await generateRunTitle({ db: {} as Dependencies['db'], recordUsage }, {
    req: { user: { id: 'user-1' }, config: {} },
    agent: { id: 'agent-1', endpoint: 'google', provider: 'google', model: profile },
    run: { generateTitle },
    text: 'Hi',
    contentParts: [],
    signal: new AbortController().signal,
    ids: { messageId: 'message-1', conversationId: 'conversation-1' },
  } as unknown as Input);

  expect(title).toBe('Quarterly report');
  expect(recordUsage).toHaveBeenCalledWith(
    expect.objectContaining({ context: 'title', model: profile }),
  );
});
