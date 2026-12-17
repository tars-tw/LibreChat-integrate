import type { InlineScripts } from './document';
import tailwindUrl from '../../../../../vendor/artifacts/tailwindcss-3.4.17.js?url';
import markedUrl from '../../../../../vendor/artifacts/marked-15.0.12.min.js?url';
import { TAILWIND_CDN } from '~/utils/artifacts';
import { MARKED_CDN } from '~/utils/markdown';
import { cdnAddress } from './document';

interface ShippedScript {
  url: string;
  addresses: string[];
}

/** `https://cdn.tailwindcss.com` redirects to `/3.4.17`, the last v3 build, byte for byte. */
const SHIPPED: readonly ShippedScript[] = [
  { url: tailwindUrl, addresses: [TAILWIND_CDN, 'https://cdn.tailwindcss.com/'] },
  { url: markedUrl, addresses: [MARKED_CDN] },
];

let ready: InlineScripts | null = null;
let pending: Promise<InlineScripts> | null = null;

async function fetchShipped({ url, addresses }: ShippedScript): Promise<[string, string][]> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }
    const text = await response.text();
    return addresses.flatMap((address): [string, string][] => {
      const key = cdnAddress(address);
      return key == null ? [] : [[key, text]];
    });
  } catch {
    return [];
  }
}

/** The shipped copies once all have loaded; until then `null`. */
export function readyInlineScripts(): InlineScripts | null {
  return ready;
}

/**
 * Fetches the shipped copies from this app's origin, once per page. A copy that fails to load is
 * left out, so its CDN address stays a network load, and the next preview tries again.
 */
export function loadInlineScripts(): Promise<InlineScripts> {
  if (ready != null) {
    return Promise.resolve(ready);
  }
  pending ??= Promise.all(SHIPPED.map(fetchShipped)).then((loaded) => {
    const scripts: InlineScripts = new Map(loaded.flat());
    if (loaded.every((entries) => entries.length > 0)) {
      ready = scripts;
    }
    pending = null;
    return scripts;
  });
  return pending;
}
