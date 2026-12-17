import { STORAGE_SHIM } from '../storage';

class FakeStorage {}

interface Page {
  window: { localStorage: Storage; sessionStorage: Storage };
  document: { cookie: string };
}

const denied = (): never => {
  throw new DOMException('The document is sandboxed', 'SecurityError');
};

/** A sandboxed document's globals: each read of storage and cookies throws, as in an opaque origin. */
function sandboxedPage(): Page {
  const window = {} as Page['window'];
  const document = {} as Page['document'];
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(window, name, { configurable: true, get: denied });
  }
  Object.defineProperty(document, 'cookie', { configurable: true, get: denied, set: denied });
  return { window, document };
}

const runShim = (page: Page) =>
  new Function('window', 'document', 'Storage', STORAGE_SHIM)(
    page.window,
    page.document,
    FakeStorage,
  );

describe('STORAGE_SHIM', () => {
  it('gives a sandboxed page working storage that round-trips JSON', () => {
    const page = sandboxedPage();
    runShim(page);
    const { localStorage } = page.window;
    localStorage.setItem('todos', JSON.stringify([{ text: 'milk', done: false }]));
    expect(JSON.parse(localStorage.getItem('todos') ?? '')).toEqual([
      { text: 'milk', done: false },
    ]);
    expect(localStorage.getItem('missing')).toBeNull();
  });

  it('behaves like Web Storage', () => {
    const page = sandboxedPage();
    runShim(page);
    const { localStorage } = page.window;
    Reflect.apply(localStorage.setItem, localStorage, ['count', 3]);
    expect(localStorage.getItem('count')).toBe('3');
    localStorage.theme = 'dark';
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(localStorage.length).toBe(2);
    expect(localStorage.key(0)).toBe('count');
    expect(localStorage.key(5)).toBeNull();
    expect(Object.keys(localStorage)).toEqual(['count', 'theme']);
    expect(JSON.stringify(localStorage)).toBe('{"count":"3","theme":"dark"}');
    expect('theme' in localStorage).toBe(true);
    expect(localStorage).toBeInstanceOf(FakeStorage);
    delete localStorage.theme;
    localStorage.removeItem('count');
    expect(localStorage.length).toBe(0);
  });

  it('keeps the storage methods from being overwritten by a named property', () => {
    const page = sandboxedPage();
    runShim(page);
    const { localStorage } = page.window;
    Reflect.set(localStorage, 'getItem', 'x');
    expect(typeof localStorage.getItem).toBe('function');
    expect(localStorage.length).toBe(0);
  });

  it('keeps localStorage and sessionStorage apart', () => {
    const page = sandboxedPage();
    runShim(page);
    page.window.localStorage.setItem('a', '1');
    expect(page.window.sessionStorage.getItem('a')).toBeNull();
    page.window.sessionStorage.setItem('b', '2');
    page.window.sessionStorage.clear();
    expect(page.window.sessionStorage.length).toBe(0);
    expect(page.window.localStorage.getItem('a')).toBe('1');
  });

  it('gives a sandboxed page in-memory cookies', () => {
    const page = sandboxedPage();
    runShim(page);
    page.document.cookie = 'a=1';
    page.document.cookie = 'b=2; path=/; SameSite=Lax';
    page.document.cookie = 'token=x=y';
    expect(page.document.cookie).toBe('a=1; b=2; token=x=y');
    page.document.cookie = 'a=; max-age=0';
    page.document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    expect(page.document.cookie).toBe('b=2');
  });

  it('leaves storage and cookies alone where the page can use them', () => {
    const localStorage = new FakeStorage() as Storage;
    const page: Page = {
      window: { localStorage, sessionStorage: localStorage },
      document: { cookie: 'real=1' },
    };
    runShim(page);
    expect(page.window.localStorage).toBe(localStorage);
    expect(page.document.cookie).toBe('real=1');
  });
});
