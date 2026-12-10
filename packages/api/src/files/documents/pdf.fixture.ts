/** A one-page PDF whose content stream shows `text` through a single `Tj` operator. */
export function buildMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/([()\\])/g, '\\$1');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}endstream\nendobj\n`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefOffset = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}

/** Lays `strings` left to right on one baseline, each run a gap apart, as pdf.js would report
 *  separate `Tj` runs of one line. */
export function mockPdfTextItems(strings: string[]) {
  let x = 0;
  return strings.map((str) => {
    const item = { str, width: str.length * 6, transform: [12, 0, 0, 12, x, 720] };
    x += item.width + 12;
    return item;
  });
}

/** A page whose viewport is the identity, so text-space coordinates are reading coordinates. */
export function mockPdfPage(items: unknown[]) {
  return {
    getViewport: () => ({ transform: [1, 0, 0, 1, 0, 0] }),
    getTextContent: async () => ({ items }),
  };
}

/** pdf.js's `Util.transform`: the affine product `m1 × m2`. */
function composeTransforms(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Module factory for `pdfjs-dist/legacy/build/pdf.mjs`, whose ESM `import.meta.url` Jest cannot
 * run in CJS mode: `getDocument` reads the literal `(...) Tj` operators of the buffer as one line
 * of one page. The `mock` prefix is what lets a hoisted `jest.mock` factory call it.
 */
export function mockPdfjs() {
  return {
    Util: { transform: composeTransforms },
    getDocument: jest.fn(({ data }: { data: Uint8Array }) => {
      const raw = Buffer.from(data).toString('latin1');
      const strings = [...raw.matchAll(/\(([^)]*)\)\s*Tj/g)].map(([, str]) =>
        str.replace(/\\([()\\])/g, '$1'),
      );
      const page = mockPdfPage(mockPdfTextItems(strings));
      return {
        promise: Promise.resolve({ numPages: 1, getPage: async () => page }),
        destroy: jest.fn(async () => undefined),
      };
    }),
  };
}
