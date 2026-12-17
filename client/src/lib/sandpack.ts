import type { Plugin } from 'vite';

const injection = String.raw`var scriptToInsert = "\n    <script>\n      const scope = ".concat(JSON.stringify(scope), ";\n      ").concat(script, "\n    </script>\n    ").trim();`;
const scopedInjection = String.raw`var scriptToInsert = "\n    <script>\n      (function () {\n      const scope = ".concat(JSON.stringify(scope), ";\n      ").concat(script, "\n      })();\n    </script>\n    ").trim();`;

/** Sandpack 2.19.8 leaks console-hook bindings into the artifact's global scope. */
export function sandpackConsoleIsolation() {
  return {
    name: 'sandpack-console-isolation',
    transform: {
      filter: {
        id: /[\\/]node_modules[\\/]@codesandbox[\\/]sandpack-client[\\/]dist[\\/]index-[^\\/]+\.(?:mjs|js)(?:\?|$)/,
      },
      handler(code: string) {
        if (!code.includes('SandpackStatic.prototype.injectScriptIntoHead')) {
          return null;
        }
        // Fail on dependency drift instead of silently restoring collisions.
        if (code.split(injection).length !== 2) {
          throw new Error('Sandpack static script injection changed; update console isolation.');
        }
        return { code: code.replace(injection, scopedInjection), map: null };
      },
    },
  } satisfies Plugin;
}

const digestCall = 'crypto.subtle.digest("SHA-256", data)';
const guardedDigestCall = `(globalThis.crypto && globalThis.crypto.subtle ? ${digestCall} : Promise.resolve(__tarsSandpackDigest(data)))`;
const digestFallback = `
function __tarsSandpackDigest(data) {
  var bytes = new Uint8Array(32);
  var hash = 2166136261;
  for (var i = 0; i < data.length; i++) {
    hash = Math.imul(hash ^ data[i], 16777619);
  }
  for (var j = 0; j < bytes.length; j++) {
    hash = Math.imul(hash ^ j, 16777619);
    bytes[j] = hash & 255;
  }
  return bytes.buffer;
}
`;

/**
 * Sandpack 2.19.10 hashes every preview's id with `crypto.subtle`, which browsers expose only in
 * secure contexts, so a deployment served over plain http (`http://<ip>`) never creates a client
 * and every artifact ends in TIME_OUT. The id only names the sandbox, so off a secure context any
 * stable digest serves; secure contexts keep the real SHA-256.
 */
export function sandpackInsecureDigest() {
  return {
    name: 'sandpack-insecure-digest',
    transform: {
      filter: {
        id: /[\\/]node_modules[\\/]@codesandbox[\\/]sandpack-react[\\/]dist[\\/](?:unstyled[\\/])?index\.(?:mjs|js)(?:\?|$)/,
      },
      handler: (code: string) => {
        if (!code.includes('function generateShortId(')) {
          return null;
        }
        if (code.split(digestCall).length !== 2) {
          throw new Error(
            'Sandpack preview id hashing changed; update the insecure digest fallback.',
          );
        }
        return { code: code.replace(digestCall, guardedDigestCall) + digestFallback, map: null };
      },
    },
  } satisfies Plugin;
}
