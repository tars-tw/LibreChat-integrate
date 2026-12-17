import { TAILWIND_CDN, TAILWIND_ORDER, staticResources } from '~/utils/artifacts';
import { buildStaticDocument, cdnAddress } from '../document';
import { STORAGE_SHIM } from '../storage';

const TAILWIND_TEXT = 'window.tailwindShipped = true;';
const scripts = new Map([
  ['cdn.tailwindcss.com/3.4.17', TAILWIND_TEXT],
  ['cdn.tailwindcss.com/', TAILWIND_TEXT],
]);

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('cdnAddress', () => {
  it.each([
    [TAILWIND_CDN, 'cdn.tailwindcss.com/3.4.17'],
    ['https://cdn.tailwindcss.com', 'cdn.tailwindcss.com/'],
    ['http://cdn.tailwindcss.com/', 'cdn.tailwindcss.com/'],
    ['//cdn.tailwindcss.com', 'cdn.tailwindcss.com/'],
    ['  https://cdn.tailwindcss.com/  ', 'cdn.tailwindcss.com/'],
  ])('reads %s as %s', (src, address) => {
    expect(cdnAddress(src)).toBe(address);
  });

  it('gives a URL with a query no address, since the query picks another build', () => {
    expect(cdnAddress('https://cdn.tailwindcss.com?plugins=forms')).toBeNull();
  });

  it('gives an unparsable URL no address', () => {
    expect(cdnAddress('https://[bad')).toBeNull();
  });
});

describe('buildStaticDocument', () => {
  it('gives a fragment a full document with a default language', () => {
    const html = buildStaticDocument('<h1>Hi</h1>', []);
    expect(html.startsWith('<!DOCTYPE html>\n<html lang="en">')).toBe(true);
    const doc = parse(html);
    expect(doc.body.querySelector('h1')?.textContent).toBe('Hi');
  });

  it('keeps the language the page declares', () => {
    const html = buildStaticDocument('<html lang="zh-Hant"><body></body></html>', []);
    expect(parse(html).documentElement.getAttribute('lang')).toBe('zh-Hant');
  });

  it('runs the storage shim ahead of the resources and the page', () => {
    const doc = parse(
      buildStaticDocument('<head><script>window.page = 1;</script></head>', staticResources),
    );
    const [shim, tailwind, order, page] = Array.from(doc.head.children);
    expect(shim.textContent).toBe(STORAGE_SHIM);
    expect(tailwind.getAttribute('src')).toBe(TAILWIND_CDN);
    expect(order.getAttribute('src')).toBe(TAILWIND_ORDER);
    expect(page.textContent).toBe('window.page = 1;');
  });

  it('maps resources the way the Sandpack static template did', () => {
    const doc = parse(
      buildStaticDocument('', [
        'https://example.com/site.css',
        'https://fonts.googleapis.com/css2?family=Inter',
        'https://example.com/app.js',
        'https://example.com/image.png',
      ]),
    );
    const links = Array.from(doc.head.querySelectorAll('link'), (link) => link.href);
    const sources = Array.from(doc.head.querySelectorAll('script[src]'), (script) =>
      script.getAttribute('src'),
    );
    expect(links).toEqual([
      'https://example.com/site.css',
      'https://fonts.googleapis.com/css2?family=Inter',
    ]);
    expect(sources).toEqual(['https://example.com/app.js']);
  });

  it('writes a shipped resource inline and keeps its CDN address', () => {
    const doc = parse(buildStaticDocument('', staticResources, scripts));
    const tailwind = doc.head.children[1] as HTMLScriptElement;
    expect(tailwind.hasAttribute('src')).toBe(false);
    expect(tailwind.dataset.inlinedFrom).toBe(TAILWIND_CDN);
    expect(tailwind.textContent).toBe(TAILWIND_TEXT);
    expect(doc.head.children[2].getAttribute('src')).toBe(TAILWIND_ORDER);
  });

  it("runs the shipped copy for the page's own CDN script, in its place", () => {
    const doc = parse(
      buildStaticDocument(
        '<body><p>a</p><script src="https://cdn.tailwindcss.com" integrity="sha384-x" crossorigin="anonymous"></script><p>b</p></body>',
        [],
        scripts,
      ),
    );
    const script = doc.body.querySelector('script') as HTMLScriptElement;
    expect(script.previousElementSibling?.textContent).toBe('a');
    expect(script.nextElementSibling?.textContent).toBe('b');
    expect(script.dataset.inlinedFrom).toBe('https://cdn.tailwindcss.com');
    expect(script.textContent).toBe(TAILWIND_TEXT);
    expect(script.hasAttribute('src')).toBe(false);
    expect(script.hasAttribute('integrity')).toBe(false);
    expect(script.hasAttribute('crossorigin')).toBe(false);
  });

  it('leaves a script with a query, or one nothing was shipped for, to the network', () => {
    const doc = parse(
      buildStaticDocument(
        '<script src="https://cdn.tailwindcss.com?plugins=forms"></script><script src="https://unpkg.com/x.js"></script>',
        [],
        scripts,
      ),
    );
    const sources = Array.from(doc.querySelectorAll('script'), (script) =>
      script.getAttribute('src'),
    );
    expect(sources).toContain('https://cdn.tailwindcss.com?plugins=forms');
    expect(sources).toContain('https://unpkg.com/x.js');
  });

  it('never writes text that would close its own script element', () => {
    const unsafe = new Map([['cdn.tailwindcss.com/3.4.17', 'a("</SCRIPT>")']]);
    const doc = parse(buildStaticDocument('', [TAILWIND_CDN], unsafe));
    const tailwind = doc.head.children[1] as HTMLScriptElement;
    expect(tailwind.getAttribute('src')).toBe(TAILWIND_CDN);
    expect(tailwind.textContent).toBe('');
  });
});
