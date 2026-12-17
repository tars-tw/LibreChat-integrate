import { STORAGE_SHIM } from './storage';

/** Script text by CDN address (`host` + `pathname`, see {@link cdnAddress}). */
export type InlineScripts = ReadonlyMap<string, string>;

const NO_SCRIPTS: InlineScripts = new Map();

/**
 * The address a CDN script is known by: host and path, any scheme or fragment. A query selects
 * another build (`?plugins=forms`), so a URL with one has no address and is left to the network.
 */
export function cdnAddress(src: string): string | null {
  try {
    const url = new URL(src.trim(), 'https://relative.invalid/');
    return url.search ? null : `${url.host}${url.pathname}`;
  } catch {
    return null;
  }
}

/** Inline text that would close its own `<script>` element cannot be written into the page. */
function inlineTextFor(src: string, scripts: InlineScripts): string | undefined {
  const address = cdnAddress(src);
  const text = address == null ? undefined : scripts.get(address);
  return text == null || /<\/script/i.test(text) ? undefined : text;
}

function inlineScript(doc: Document, src: string, text: string): HTMLScriptElement {
  const script = doc.createElement('script');
  script.dataset.inlinedFrom = src;
  script.textContent = text;
  return script;
}

/** Same mapping as Sandpack's static template: the extension after the last dot picks the tag. */
function resourceElement(doc: Document, resource: string, scripts: InlineScripts): Element | null {
  const extension = resource.match(/\.([^.]*)$/)?.[1];
  if (extension === 'css' || resource.includes('fonts.googleapis')) {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = resource;
    return link;
  }
  if (extension !== 'js') {
    return null;
  }
  const text = inlineTextFor(resource, scripts);
  if (text != null) {
    return inlineScript(doc, resource, text);
  }
  const script = doc.createElement('script');
  script.src = resource;
  return script;
}

/** A page's own `<script src>` for a script shipped with the client runs the shipped copy. */
function inlineKnownScripts(doc: Document, scripts: InlineScripts): void {
  for (const script of Array.from(doc.querySelectorAll<HTMLScriptElement>('script[src]'))) {
    const src = script.getAttribute('src') ?? '';
    const text = inlineTextFor(src, scripts);
    if (text != null) {
      script.replaceWith(inlineScript(doc, src, text));
    }
  }
}

/**
 * Builds the `srcdoc` of a static artifact preview the way Sandpack's static template served its
 * `index.html`: normalized through `DOMParser` (so a fragment still gets a `<head>`), `lang`
 * defaulted, the external resources prepended to `<head>`. Sandpack served that page from a
 * Service Worker, which browsers only run in secure contexts, so plain-http deployments never
 * rendered it. Scripts in `scripts` are written inline rather than loaded: the frame's opaque
 * origin cannot load this app's files, and inlining also spares offline deployments the CDN.
 * {@link STORAGE_SHIM} runs ahead of everything, the page's own scripts included.
 */
export function buildStaticDocument(
  html: string,
  resources: readonly string[],
  scripts: InlineScripts = NO_SCRIPTS,
): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.documentElement.getAttribute('lang')) {
    doc.documentElement.setAttribute('lang', 'en');
  }
  inlineKnownScripts(doc, scripts);
  const elements = resources
    .map((resource) => resourceElement(doc, resource, scripts))
    .filter((element): element is Element => element != null);
  const shim = doc.createElement('script');
  shim.textContent = STORAGE_SHIM;
  doc.head.prepend(shim, ...elements);
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}
