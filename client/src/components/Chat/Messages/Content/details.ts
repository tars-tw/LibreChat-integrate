const HAS_TAG = /<\/?(?:details|summary)\b/i;
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/;
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
const DETAILS_OPEN = /^([ \t]*)<details\b[^>]*>[ \t]*/gim;
const DETAILS_CLOSE = /[ \t]*<\/details>[ \t]*$/gim;
const SUMMARY = /^([ \t]*)<summary\b[^>]*>([\s\S]*?)<\/summary>[ \t]*/gim;
const SUMMARY_UNCLOSED = /^([ \t]*)<summary\b[^>]*>(.*)$/gim;
const SUMMARY_CLOSE = /^[ \t]*<\/summary>[ \t]*$/gim;
const INNER_TAG = /<[^>]+>/g;
const BOLD = /^\*\*[\s\S]*\*\*$/;

/** A summary's text as a bold line of its own, set apart so it never joins the text around it. */
function toTitle(indent: string, inner: string): string {
  const title = inner.replace(INNER_TAG, '').replace(/\s+/g, ' ').trim();
  if (title === '') {
    return '';
  }
  return `\n${indent}${BOLD.test(title) ? title : `**${title}**`}\n\n`;
}

function flattenProse(text: string): string {
  return text
    .replace(DETAILS_OPEN, '$1')
    .replace(SUMMARY, (_match, indent: string, inner: string) => toTitle(indent, inner))
    .replace(SUMMARY_UNCLOSED, (_match, indent: string, inner: string) => toTitle(indent, inner))
    .replace(SUMMARY_CLOSE, '')
    .replace(DETAILS_CLOSE, '');
}

/**
 * TARS: models wrap what readers may skip (the SQL they ran, a long check list) in
 * `<details><summary>…</summary>…</details>`, but a reply's markdown never renders raw HTML, so the
 * tags showed as text. This drops `<details>` / `</details>` and turns the summary into a bold line;
 * the code blocks inside start collapsed anyway. Tags are only read at the start of a line (and
 * `</details>` at its end) and never inside fenced code, so a reply that explains the tags keeps its
 * examples. Without the tags removed, a `<details>` line with no blank line after it would also
 * swallow the fence below it as HTML.
 */
export function flattenDetails(content: string): string {
  if (!HAS_TAG.test(content)) {
    return content;
  }
  const out: string[] = [];
  let prose: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (prose.length > 0) {
      out.push(flattenProse(prose.join('\n')));
      prose = [];
    }
  };
  for (const line of content.split('\n')) {
    if (fence == null) {
      const open = FENCE_OPEN.exec(line);
      if (open == null) {
        prose.push(line);
        continue;
      }
      flush();
      fence = open[1];
      out.push(line);
      continue;
    }
    out.push(line);
    const close = FENCE_CLOSE.exec(line);
    if (close != null && close[1][0] === fence[0] && close[1].length >= fence.length) {
      fence = null;
    }
  }
  flush();
  return out.join('\n');
}
