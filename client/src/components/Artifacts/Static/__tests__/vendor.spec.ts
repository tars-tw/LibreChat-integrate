type Vendor = typeof import('../vendor');

/** Only `ok` and `text()` are read; jsdom has no `Response` to build one from. */
const reply = (text: string, ok = true) =>
  Promise.resolve({ ok, text: () => Promise.resolve(text) } as Response);
const failure = () => reply('', false);

const TAILWIND = 'cdn.tailwindcss.com/3.4.17';
const TAILWIND_LATEST = 'cdn.tailwindcss.com/';
const MARKED = 'cdn.jsdelivr.net/npm/marked@15.0.12/marked.min.js';

/** Each test gets a fresh module, so nothing loaded by one test is ready in the next. */
const loadVendor = (): Vendor => {
  let vendor: Vendor | undefined;
  jest.isolateModules(() => {
    vendor = jest.requireActual<Vendor>('../vendor');
  });
  return vendor as Vendor;
};

describe('shipped artifact scripts', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('reads every shipped copy once, under each CDN address it stands for', async () => {
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => reply('tailwind'))
      .mockImplementationOnce(() => reply('marked'));
    const vendor = loadVendor();
    expect(vendor.readyInlineScripts()).toBeNull();

    const scripts = await vendor.loadInlineScripts();
    expect(Object.fromEntries(scripts)).toEqual({
      [TAILWIND]: 'tailwind',
      [TAILWIND_LATEST]: 'tailwind',
      [MARKED]: 'marked',
    });
    expect(vendor.readyInlineScripts()).toBe(scripts);
    await expect(vendor.loadInlineScripts()).resolves.toBe(scripts);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('shares one read between previews opened together', async () => {
    global.fetch = jest.fn(() => reply('x'));
    const vendor = loadVendor();
    const [first, second] = await Promise.all([
      vendor.loadInlineScripts(),
      vendor.loadInlineScripts(),
    ]);
    expect(first).toBe(second);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('leaves a copy that failed to the network and tries again next time', async () => {
    global.fetch = jest
      .fn()
      .mockImplementationOnce(failure)
      .mockImplementationOnce(() => reply('marked'))
      .mockImplementationOnce(() => Promise.reject(new TypeError('offline')))
      .mockImplementationOnce(() => reply('marked'))
      .mockImplementationOnce(() => reply('tailwind'))
      .mockImplementationOnce(() => reply('marked'));
    const vendor = loadVendor();

    const partial = await vendor.loadInlineScripts();
    expect(Object.fromEntries(partial)).toEqual({ [MARKED]: 'marked' });
    expect(vendor.readyInlineScripts()).toBeNull();

    await vendor.loadInlineScripts();
    expect(vendor.readyInlineScripts()).toBeNull();

    const complete = await vendor.loadInlineScripts();
    expect(complete.get(TAILWIND)).toBe('tailwind');
    expect(vendor.readyInlineScripts()).toBe(complete);
    expect(global.fetch).toHaveBeenCalledTimes(6);
  });
});
