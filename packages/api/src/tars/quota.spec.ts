jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { ErrorTypes } from 'librechat-data-provider';
import type { TarsMyTokenQuota } from './token';
import { getAgentErrorMetadata, isFatalAgentInitializationError } from '~/agents/errors';
import { createRemoteRunFailure } from '~/agents/failures/remote';
import { TarsTokenQuotaError, assertTarsTokenQuota, primeTarsTokenQuota } from './quota';
import { getUserFacingGenerationError } from '~/agents/failures/terminal';

const row = (provider: string, overrides: Partial<TarsMyTokenQuota> = {}): TarsMyTokenQuota => ({
  provider,
  limit: 1000,
  used: 1500,
  quota_exceeded: true,
  quota_warning: false,
  unlimited: false,
  ...overrides,
});

const answer = (data: TarsMyTokenQuota[]) =>
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(async () => new Response(JSON.stringify({ success: true, data })));

describe('assertTarsTokenQuota', () => {
  it.each([
    ['gpt-5.4-mini', 'openai'],
    ['gemini-3.6-flash (enterprise)', 'gemini'],
    ['claude-sonnet-4-6', 'anthropic'],
  ])('refuses %s once the %s quota is spent', (model, provider) => {
    const others = ['openai', 'gemini', 'anthropic'].filter((name) => name !== provider);
    expect(() => assertTarsTokenQuota([row(provider)], model)).toThrow(TarsTokenQuotaError);
    expect(() =>
      assertTarsTokenQuota(
        others.map((name) => row(name)),
        model,
      ),
    ).not.toThrow();
  });

  it('lets through a quota with room, an unlimited one, and a model pwc_tars keeps no quota for', () => {
    const left = row('openai', { used: 999, quota_exceeded: false, quota_warning: true });
    expect(() => assertTarsTokenQuota([left], 'gpt-5.4-mini')).not.toThrow();
    expect(() =>
      assertTarsTokenQuota([row('openai', { unlimited: true })], 'gpt-5.4-mini'),
    ).not.toThrow();
    expect(() => assertTarsTokenQuota([row('openai')], 'deepseek-v4-pro')).not.toThrow();
    expect(() => assertTarsTokenQuota([row('openai')], undefined)).not.toThrow();
  });
});

describe('primeTarsTokenQuota', () => {
  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
  });
  afterEach(() => {
    delete process.env.TARS_AUTH_URL;
    jest.restoreAllMocks();
  });

  it("reads the user's quotas once for every agent of a turn, and again on the next turn", async () => {
    const fetchMock = answer([row('openai')]);
    const turn = {};

    const [first, second] = await Promise.all([
      primeTarsTokenQuota(turn, { tarsId: 'u-1' }),
      primeTarsTokenQuota(turn, { tarsId: 'u-1' }),
    ]);

    expect(first).toEqual([row('openai')]);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/token/get_my_quotas?user_id=u-1');

    await primeTarsTokenQuota({}, { tarsId: 'u-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('leaves the turn unchecked when pwc_tars fails or does not answer in time', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }));
    await expect(primeTarsTokenQuota({}, { tarsId: 'u-1' })).resolves.toEqual([]);

    jest.spyOn(global, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    );
    await expect(
      primeTarsTokenQuota({}, { tarsId: 'u-1', config: { enabled: true, timeoutMs: 20 } }),
    ).resolves.toEqual([]);
  });

  it('asks nothing for an unlinked user, when turned off, or without pwc_tars', async () => {
    const fetchMock = answer([row('openai')]);

    await primeTarsTokenQuota({}, {});
    await primeTarsTokenQuota({}, { tarsId: 'u-1', config: { enabled: false, timeoutMs: 5000 } });
    delete process.env.TARS_AUTH_URL;
    await primeTarsTokenQuota({}, { tarsId: 'u-1' });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the refusal', () => {
  const error = new TarsTokenQuotaError('gemini');

  it('reaches the chat as the payload it localizes', () => {
    const shown = JSON.parse(getUserFacingGenerationError(error, {}, 'Generation failed'));
    expect(shown).toEqual({ type: ErrorTypes.TARS_TOKEN_QUOTA, info: 'gemini' });
  });

  it.each([true, false])(
    'reaches an API caller as a readable 429 (content policy %s)',
    (protectionEnabled) => {
      const failure = createRemoteRunFailure({
        logger: { error: jest.fn(), debug: jest.fn() },
        source: 'test',
        responseId: 'response-1',
        protectionEnabled,
      });
      expect(failure.describe(error, [])).toBe('The usage quota for Gemini has been reached.');
      expect(getAgentErrorMetadata(error, protectionEnabled)).toEqual({
        status: 429,
        code: ErrorTypes.TARS_TOKEN_QUOTA,
        type: 'insufficient_quota',
        info: 'gemini',
      });
    },
  );

  it('ends the turn rather than dropping the agent it refused', () => {
    expect(isFatalAgentInitializationError(error)).toBe(true);
  });
});
