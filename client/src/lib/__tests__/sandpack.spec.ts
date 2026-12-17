import { readFileSync } from 'fs';
import { webcrypto } from 'crypto';
import { join, dirname } from 'path';
import { sandpackInsecureDigest } from '../sandpack';

const DIGEST = 'crypto.subtle.digest("SHA-256", data)';
const dist = dirname(require.resolve('@codesandbox/sandpack-react'));
const bundles = ['index.js', 'index.mjs', 'unstyled/index.js', 'unstyled/index.mjs'].map((file) =>
  join(dist, file),
);

const plugin = sandpackInsecureDigest();
const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const transform = (code: string) => plugin.transform.handler(code)?.code;

/** The shape of Sandpack's own hashing step: the id is derived from a SHA-256 of the input. */
const SHORT_ID = `async function generateShortId(data) {
  var digest = await ${DIGEST};
  return Array.from(new Uint8Array(digest));
}`;

/** Runs the patched step in a stand-in page, whose `crypto` is its global's, as in a browser. */
const runShortId = (page: { crypto?: object }, data: Uint8Array): Promise<number[]> =>
  new Function('globalThis', 'crypto', `${transform(SHORT_ID)}\nreturn generateShortId;`)(
    page,
    page.crypto,
  )(data);

describe('sandpackInsecureDigest', () => {
  it.each(bundles)('matches the installed bundle %s', (file) => {
    expect(plugin.transform.filter.id.test(file)).toBe(true);
    expect(plugin.transform.filter.id.test(`${file}?v=1a2b3c`)).toBe(true);
  });

  it('leaves other Sandpack files alone', () => {
    const other = join(dist, '..', '..', 'sandpack-client', 'dist', 'index.mjs');
    expect(plugin.transform.filter.id.test(other)).toBe(false);
    expect(plugin.transform.filter.id.test(join(dist, 'index.d.ts'))).toBe(false);
  });

  it.each(bundles)('guards the one hashing call in %s', (file) => {
    const patched = transform(readFileSync(file, 'utf8')) ?? '';
    expect(patched.split(DIGEST)).toHaveLength(2);
    expect(patched).toContain(`globalThis.crypto && globalThis.crypto.subtle ? ${DIGEST}`);
    expect(patched).toContain('function __tarsSandpackDigest(data)');
  });

  it('skips a module without the hashing step', () => {
    expect(plugin.transform.handler('export const x = 1;')).toBeNull();
  });

  it('fails the build when the hashing step changes', () => {
    expect(() => transform('function generateShortId(data) { return hash(data); }')).toThrow(
      /update the insecure digest fallback/,
    );
    expect(() => transform(`${SHORT_ID}\n${DIGEST};`)).toThrow(
      /update the insecure digest fallback/,
    );
  });

  it('hashes with crypto.subtle where the page has it', async () => {
    const data = bytes('preview');
    const expected = Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256', data)));
    await expect(runShortId({ crypto: webcrypto }, data)).resolves.toEqual(expected);
  });

  it('derives a stable 32-byte id without crypto.subtle', async () => {
    const data = bytes('preview');
    const first = await runShortId({}, data);
    expect(first).toHaveLength(32);
    await expect(runShortId({ crypto: {} }, data)).resolves.toEqual(first);
    await expect(runShortId({}, bytes('other'))).resolves.not.toEqual(first);
  });
});
