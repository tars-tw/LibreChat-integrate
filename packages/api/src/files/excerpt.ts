import type { TokenCountFn } from '~/utils/text';
import { processTextWithTokenLimit } from '~/utils/text';
import { presliceForTokens } from './budget';

/** An attachment as one turn delivers it; never a stored field. */
export interface PreviewableFile {
  filename?: string | null;
  text?: string | null;
  /** Set when this turn's code execution reads the file, so the model gets only its opening. */
  previewTokens?: number;
}

/** Characters of a file's stored text that can reach the prompt this turn. */
export function countTurnTextChars({ text, previewTokens }: PreviewableFile): number {
  if (typeof text !== 'string') {
    return 0;
  }
  return previewTokens == null ? text.length : presliceForTokens(text, previewTokens).length;
}

/** Ahead of the excerpt, so that a later cut to a smaller budget cannot drop it. */
function formatExcerptNotice(filename: string, keptChars: number, totalChars: number): string {
  return `[Excerpt: only the first ${keptChars} of ${totalChars} characters are shown. The complete file "${filename}" is available to code execution; read it there before analyzing its data, and never draw conclusions from this excerpt alone.]`;
}

/** Whole lines only: half a number reads as a different number. */
function trimToLine(text: string): string {
  const lineEnd = text.lastIndexOf('\n');
  return lineEnd > text.length / 2 ? text.slice(0, lineEnd) : text;
}

async function excerptFile<T extends PreviewableFile>(
  file: T,
  tokenCountFn: TokenCountFn,
): Promise<T> {
  const { text, previewTokens } = file;
  if (!text || previewTokens == null) {
    return file;
  }
  const { text: opening } = await processTextWithTokenLimit({
    text: presliceForTokens(text, previewTokens),
    tokenLimit: previewTokens,
    tokenCountFn,
  });
  if (opening.length === text.length) {
    return file;
  }
  const excerpt = trimToLine(opening);
  const notice = formatExcerptNotice(file.filename || 'document', excerpt.length, text.length);
  return { ...file, text: `${notice}\n\n${excerpt}` };
}

/** Swaps the text of every file this turn only previews for its opening excerpt. */
export async function excerptPreviewedFiles<T extends PreviewableFile>(
  files: readonly T[],
  tokenCountFn: TokenCountFn,
): Promise<readonly T[]> {
  if (!files.some((file) => file.previewTokens != null)) {
    return files;
  }
  return Promise.all(files.map((file) => excerptFile(file, tokenCountFn)));
}
