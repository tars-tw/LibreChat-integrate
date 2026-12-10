import path from 'node:path';
import { logger } from '@librechat/data-schemas';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';

/** pdf.js's `Util.transform`: composes two affine matrices. */
type Compose = (m1: number[], m2: number[]) => number[];

interface PlacedText {
  str: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

/** Fraction of a glyph's height two baselines may differ by and still share a line. */
const SAME_LINE_RATIO = 0.5;
/** Fraction of a glyph's height a horizontal gap must reach before it reads as a space. */
const WORD_GAP_RATIO = 0.25;

interface AssetOptions {
  cMapUrl: string;
  standardFontDataUrl: string;
}

let assetOptions: AssetOptions | undefined;

/**
 * pdf.js ships the Adobe CMaps and standard-font data that a non-embedded font needs, such as
 * the CJK fonts Taiwanese e-invoices name without embedding (`MSung-Light`, `UniCNS-UTF16-H`).
 * Without them every glyph of such a font fails to translate and the page extracts as nothing.
 */
function getAssetOptions(): AssetOptions {
  if (!assetOptions) {
    const root = path.dirname(require.resolve('pdfjs-dist/package.json'));
    const dir = (name: string) => path.join(root, name) + path.sep;
    assetOptions = {
      cMapUrl: dir('cmaps'),
      standardFontDataUrl: dir('standard_fonts'),
    };
  }
  return assetOptions;
}

/**
 * Some fonts map CJK ideographs to their Kangxi radical look-alikes (U+2F47 ⽇ for 日), which a
 * model reads but no search or comparison matches; NFKC maps them back. Only those blocks are
 * normalized, so full-width punctuation and letters stay as written.
 */
const RADICALS = /[\u2E80-\u2FDF]/g;
const normalizeRadicals = (text: string): string =>
  text.replace(RADICALS, (radical) => radical.normalize('NFKC'));

function placeItems(compose: Compose, items: TextItem[], viewport: number[]): PlacedText[] {
  const placed: PlacedText[] = [];
  for (const item of items) {
    const str = normalizeRadicals(item.str).trim();
    if (!str) {
      continue;
    }
    const [, , c, d, x, y] = compose(viewport, item.transform);
    const size = Math.hypot(c, d) || 1;
    placed.push({ str, x, y, width: item.width, size });
  }
  return placed;
}

/** One string per visual line, top to bottom and left to right in viewport space (rotation
 *  and crop box applied), instead of the content stream's drawing order. */
function toLines(placed: PlacedText[]): string[] {
  const byTop = placed.sort((a, b) => a.y - b.y);
  const lines: PlacedText[][] = [];
  let current: PlacedText[] = [];
  let baseline = Number.NaN;
  for (const item of byTop) {
    if (current.length && Math.abs(item.y - baseline) > item.size * SAME_LINE_RATIO) {
      lines.push(current);
      current = [];
    }
    if (!current.length) {
      baseline = item.y;
    }
    current.push(item);
  }
  if (current.length) {
    lines.push(current);
  }
  return lines.map(joinLine);
}

function joinLine(line: PlacedText[]): string {
  const byLeft = line.sort((a, b) => a.x - b.x);
  let text = byLeft[0].str;
  for (let i = 1; i < byLeft.length; i++) {
    const previous = byLeft[i - 1];
    const gap = byLeft[i].x - (previous.x + previous.width);
    text += (gap > previous.size * WORD_GAP_RATIO ? ' ' : '') + byLeft[i].str;
  }
  return text;
}

/** Extracts a PDF's text, one line per visual line and a newline after every page. */
export async function pdfBufferToText(buffer: Buffer): Promise<string> {
  // Imported inline so that Jest can test other routes without failing due to loading ESM
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), ...getAssetOptions() });
  try {
    const pdf = await loadingTask.promise;

    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const items = textContent.items.filter((item): item is TextItem => !('type' in item));
      const viewport = page.getViewport({ scale: 1 }).transform;
      fullText += toLines(placeItems(pdfjs.Util.transform, items, viewport)).join('\n') + '\n';
    }

    return fullText;
  } finally {
    /* Frees the document and its in-process worker, loaded or not, which a turn's text
     * fallback would otherwise leave behind on every request; teardown never masks the result. */
    await loadingTask.destroy().catch((error: unknown) => {
      logger.debug('[parseDocument] PDF teardown failed', error);
    });
  }
}
