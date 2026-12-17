# Artifact preview scripts

Pinned copies of the two CDN scripts LibreChat puts into static artifact previews
(HTML, Markdown, code, plain text, SVG and Office previews). The client fetches them
from its own origin and writes them inline into the preview document, so a preview
renders without reaching a CDN (offline deployments) and from a sandboxed frame whose
opaque origin the server's `Cross-Origin-Resource-Policy: same-origin` would refuse.
See `client/src/components/Artifacts/Static/vendor.ts`.

| File | Source | SHA-256 | License |
|---|---|---|---|
| `tailwindcss-3.4.17.js` | `https://cdn.tailwindcss.com/3.4.17` (the unversioned `https://cdn.tailwindcss.com` redirects here) | `176e894661aa9cdc9a5cba6c720044cbbf7b8bd80d1c9a142a7c24b1b6c50d15` | MIT, `LICENSE-tailwindcss` |
| `marked-15.0.12.min.js` | `https://cdn.jsdelivr.net/npm/marked@15.0.12/marked.min.js` (SRI `sha384-948ahk4ZmxYVYOc+rxN1H2gM1EJ2Duhp7uHtZ4WSLkV4Vtx5MUqnV+l7u9B+jFv+`, as `client/src/utils/markdown.ts` pins it) | `3e7e7d7feb3e5d58cb6c804f68ab5c24cc7e5eb6270fd6e5cbb9124739217d0c` | MIT, `LICENSE-marked.md` |

Replace a file only together with the URL that names it in `client/src/utils/artifacts.ts`
or `client/src/utils/markdown.ts`, and update the hashes above.
