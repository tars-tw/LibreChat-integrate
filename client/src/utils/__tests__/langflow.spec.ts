import { langflowSignInUrl, signOutOfLangflow } from '../langflow';

const replaceFetch = (impl: jest.Mock) =>
  Object.defineProperty(global, 'fetch', { value: impl, writable: true, configurable: true });

describe('Langflow addresses', () => {
  it('builds the sign-in address with the ticket encoded and the appearance in the fragment', () => {
    const appearance = { theme: 'dark', language: 'zh-Hant' } as const;
    expect(langflowSignInUrl('a.b+c/d', { appearance })).toBe(
      'http://localhost:7860/api/v1/tars/sso?ticket=a.b%2Bc%2Fd#tars_theme=dark&tars_lang=zh-Hant',
    );
  });

  it('brings Langflow back to a path inside it, and to nothing else', () => {
    expect(langflowSignInUrl('t', { next: '/flow/abc?x=1' })).toBe(
      'http://localhost:7860/api/v1/tars/sso?ticket=t&next=%2Fflow%2Fabc%3Fx%3D1',
    );
    for (const next of ['https://evil.test', '//evil.test', 'flows', '']) {
      expect(langflowSignInUrl('t', { next })).toBe(
        'http://localhost:7860/api/v1/tars/sso?ticket=t',
      );
    }
  });

  it('keeps the path ahead of the appearance when a sign-in carries both', () => {
    const appearance = { theme: 'light', language: 'en' } as const;
    expect(langflowSignInUrl('t', { appearance, next: '/flow/abc' })).toBe(
      'http://localhost:7860/api/v1/tars/sso?ticket=t&next=%2Fflow%2Fabc#tars_theme=light&tars_lang=en',
    );
  });

  describe('signOutOfLangflow', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      Object.defineProperty(global, 'fetch', {
        value: originalFetch,
        writable: true,
        configurable: true,
      });
    });

    it("posts to Langflow's TARS logout with its cookies, without reading the reply", () => {
      const fetchMock = jest.fn().mockResolvedValue({});
      replaceFetch(fetchMock);

      signOutOfLangflow();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe('http://localhost:7860/api/v1/tars/logout');
      expect(init).toMatchObject({ method: 'POST', mode: 'no-cors', credentials: 'include' });
    });

    it('never lets an unreachable Langflow break the LibreChat logout', async () => {
      replaceFetch(jest.fn().mockRejectedValue(new TypeError('Failed to fetch')));

      expect(() => signOutOfLangflow()).not.toThrow();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });
});
