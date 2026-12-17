/**
 * Runs first in every static preview. The preview's opaque origin makes `localStorage`,
 * `sessionStorage` and `document.cookie` throw `SecurityError`, where Sandpack's own domain let an
 * artifact use them, so a to-do list or a saved setting would stop the page's script. Each one that
 * throws is replaced by an in-memory store that lives as long as the document: a reload, the
 * panel's refresh or an edit starts it empty. Storage keeps its named-property access
 * (`localStorage.key = 'v'`, `Object.keys(localStorage)`) and still passes `instanceof Storage`.
 */
export const STORAGE_SHIM = `(() => {
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const createStorage = () => {
    const data = new Map();
    const api = {
      get length() { return data.size; },
      key: (index) => { const key = Array.from(data.keys())[index]; return key === undefined ? null : key; },
      getItem: (key) => { key = String(key); return data.has(key) ? data.get(key) : null; },
      setItem: (key, value) => { data.set(String(key), String(value)); },
      removeItem: (key) => { data.delete(String(key)); },
      clear: () => { data.clear(); },
    };
    const target = Object.create(typeof Storage === 'function' ? Storage.prototype : Object.prototype);
    return new Proxy(target, {
      get: (t, key) => {
        if (typeof key === 'string' && own(api, key)) return api[key];
        if (typeof key !== 'string' || key in t) return Reflect.get(t, key);
        return data.has(key) ? data.get(key) : undefined;
      },
      set: (t, key, value) => {
        if (typeof key !== 'string' || key in t || own(api, key)) return true;
        data.set(key, String(value));
        return true;
      },
      has: (t, key) => (typeof key === 'string' && data.has(key)) || key in t,
      deleteProperty: (t, key) => {
        if (typeof key === 'string') data.delete(key);
        return true;
      },
      ownKeys: () => Array.from(data.keys()),
      getOwnPropertyDescriptor: (t, key) =>
        typeof key === 'string' && data.has(key)
          ? { value: data.get(key), writable: true, enumerable: true, configurable: true }
          : undefined,
    });
  };
  const blocked = (read) => {
    try {
      read();
      return false;
    } catch (error) {
      return true;
    }
  };
  for (const name of ['localStorage', 'sessionStorage']) {
    if (!blocked(() => window[name])) continue;
    const storage = createStorage();
    try {
      Object.defineProperty(window, name, { configurable: true, enumerable: true, get: () => storage });
    } catch (error) {}
  }
  if (blocked(() => document.cookie)) {
    const cookies = new Map();
    try {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        enumerable: true,
        get: () => Array.from(cookies, ([key, value]) => key + '=' + value).join('; '),
        set: (input) => {
          const [pair, ...attributes] = String(input).split(';');
          const split = pair.indexOf('=');
          const key = (split < 0 ? '' : pair.slice(0, split)).trim();
          const value = (split < 0 ? pair : pair.slice(split + 1)).trim();
          const expired = attributes.some((attribute) => {
            const [rawName, ...rest] = attribute.split('=');
            const name = rawName.trim().toLowerCase();
            const setting = rest.join('=').trim();
            if (name === 'max-age') return Number(setting) <= 0;
            if (name === 'expires') return Date.parse(setting) <= Date.now();
            return false;
          });
          if (expired) cookies.delete(key);
          else cookies.set(key, value);
        },
      });
    } catch (error) {}
  }
})();`;
