import { logger } from '@librechat/data-schemas';
import { FileSources, DEFAULT_LONG_FILES_CONTEXT_RATIO } from 'librechat-data-provider';
import type { FileConfig, FiltersConfig } from 'librechat-data-provider';
import type { TokenCountFn } from '~/utils/text';
import { processTextWithTokenLimit } from '~/utils/text';
import { getFileExtractionLogDetails } from './extract';

/**
 * Characters kept per allowed token before a file's text is tokenized. A token rarely spans
 * more than this, so a multi-MB extract is cut to what could ever fit instead of being counted
 * whole on every turn that replays it.
 */
const PRESLICE_CHARS_PER_TOKEN = 8;

/** How many tokens one message's attachment text may take, and any one file within it. */
export interface FileTextBudget {
  totalTokens: number;
  perFileTokens: number;
}

export interface BudgetedFileText {
  filename: string;
  text: string;
  truncated: boolean;
}

interface FileTextEntry {
  file_id?: string | null;
  filename?: string | null;
  text: string;
}

export interface FileTextCandidate {
  file_id?: string | null;
  filename?: string | null;
  text?: string | null;
  source?: string;
  llmDeliveryPath?: string;
}

/** Whether long attachments are fitted to the model instead of refusing the turn. */
export function isLongFilesEnabled(fileConfig?: Pick<FileConfig, 'longFiles'> | null): boolean {
  return fileConfig?.longFiles?.enabled === true;
}

/** A context window a budget can be taken from: finite and positive. */
export function isUsableContextWindow(window: number | null | undefined): window is number {
  return window != null && Number.isFinite(window) && window > 0;
}

/** The smallest usable window among `windows`, or undefined when none is known. */
export function smallestContextWindow(
  windows: Iterable<number | null | undefined>,
): number | undefined {
  let smallest: number | undefined;
  for (const window of windows) {
    if (isUsableContextWindow(window) && (smallest == null || window < smallest)) {
      smallest = window;
    }
  }
  return smallest;
}

/**
 * The budget one message's attachment text gets: `longFiles.contextRatio` of the agent's
 * context window, no file past `fileTokenLimit`. Undefined keeps the per-file limit alone,
 * which is the behavior with `longFiles` off or when the window is not known.
 */
export function resolveFileTextBudget({
  fileConfig,
  tokenLimit,
  contextTokens,
}: {
  fileConfig: Pick<FileConfig, 'longFiles'>;
  tokenLimit?: number | null;
  contextTokens?: number | null;
}): FileTextBudget | undefined {
  if (!isLongFilesEnabled(fileConfig) || !isUsableContextWindow(contextTokens)) {
    return undefined;
  }
  /* Direct callers bypass `fileConfigSchema`, so reject non-finite or out-of-range ratios here. */
  const rawRatio = fileConfig?.longFiles?.contextRatio;
  const ratio =
    rawRatio != null && Number.isFinite(rawRatio) && rawRatio > 0 && rawRatio <= 1
      ? rawRatio
      : DEFAULT_LONG_FILES_CONTEXT_RATIO;
  const totalTokens = Math.max(1, Math.floor(contextTokens * ratio));
  const perFileTokens =
    tokenLimit != null && Number.isFinite(tokenLimit) && tokenLimit > 0
      ? Math.min(tokenLimit, totalTokens)
      : totalTokens;
  return { totalTokens, perFileTokens };
}

function clampToCap(value: number, cap: number): number {
  if (value === Number.POSITIVE_INFINITY) {
    return cap;
  }
  return Number.isFinite(value) ? Math.min(Math.max(0, value), cap) : 0;
}

/**
 * Splits `total` across files by water-filling: smaller files keep all they need, and what
 * they leave goes to the larger ones in equal shares, none above `perFileMax`.
 */
export function allocateTokenBudget(
  sizes: readonly number[],
  total: number,
  perFileMax: number,
): number[] {
  /* Clamp non-finite or negative inputs so one bad entry cannot poison remaining shares with NaN. */
  const budget = Number.isFinite(total) ? Math.max(0, total) : 0;
  const cap = clampToCap(perFileMax, budget);
  const order = sizes
    .map((size, index) => ({ size: clampToCap(size, cap), index }))
    .sort((a, b) => a.size - b.size);
  const limits = new Array<number>(sizes.length).fill(0);
  order.reduce((remaining, { size, index }, position) => {
    const granted = Math.min(size, Math.floor(remaining / (order.length - position)));
    limits[index] = granted;
    return remaining - granted;
  }, budget);
  return limits;
}

/** Tells the model, in the text itself, that only the start of a file was included. */
export function formatTruncationNotice(
  filename: string,
  keptChars: number,
  totalChars: number,
): string {
  return `\n\n[Truncated: "${filename}" is too long for the model's context window; only the first ${keptChars} of ${totalChars} characters are included.]`;
}

/**
 * The cut as a log reads it: the half-open character range kept from the start of the text and
 * the range dropped after it, so an operator can tell exactly which part the model never saw.
 */
export function formatTruncationRange(keptChars: number, totalChars: number): string {
  const percent = totalChars > 0 ? ((keptChars / totalChars) * 100).toFixed(1) : '0.0';
  return `kept chars [0, ${keptChars}) of ${totalChars}, dropped [${keptChars}, ${totalChars}) (${totalChars - keptChars} chars; ${percent}% kept)`;
}

/** The start of `text` that could hold `tokens`, cut before it is tokenized. */
export function presliceForTokens(text: string, tokens: number): string {
  const count = Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
  return text.slice(0, count * PRESLICE_CHARS_PER_TOKEN);
}

/** Fits each file's text to its share of `budget`, marking any file that was cut. `filters`
 *  keeps filenames out of the log under a file content policy, as extraction logs do. */
export async function fitTextsToBudget(
  entries: readonly FileTextEntry[],
  budget: FileTextBudget,
  tokenCountFn: TokenCountFn,
  filters?: FiltersConfig,
): Promise<BudgetedFileText[]> {
  const sliced = entries.map(({ text }) => presliceForTokens(text, budget.perFileTokens));
  const counts = await Promise.all(sliced.map((text) => tokenCountFn(text)));
  const limits = allocateTokenBudget(counts, budget.totalTokens, budget.perFileTokens);

  return Promise.all(
    entries.map(async (entry, index) => {
      const filename = entry.filename || 'document';
      const fitted =
        counts[index] <= limits[index]
          ? sliced[index]
          : (
              await processTextWithTokenLimit({
                text: sliced[index],
                tokenLimit: limits[index],
                tokenCountFn,
              })
            ).text;
      const truncated = fitted.length < entry.text.length;
      if (truncated) {
        const { fileLabel } = getFileExtractionLogDetails({
          filters,
          filename,
          fileId: entry.file_id ?? '',
          error: undefined,
        });
        logger.info(
          `[fitTextsToBudget] Truncated ${fileLabel}: ${formatTruncationRange(fitted.length, entry.text.length)}; token share ${limits[index]} of ${budget.totalTokens}`,
        );
      }
      return {
        filename,
        truncated,
        text: truncated
          ? `${fitted}${formatTruncationNotice(filename, fitted.length, entry.text.length)}`
          : fitted,
      };
    }),
  );
}

/** Mirrors `extractFileContext`'s choice of files whose extracted text reaches the prompt;
 *  `budget.spec.ts` compares the two across every source and delivery path. */
export function hasFileTextContext(
  file: FileTextCandidate,
): file is FileTextCandidate & { text: string } {
  if (file.llmDeliveryPath === 'none' || !file.text) {
    return false;
  }
  return file.llmDeliveryPath === 'text' || (file.source ?? FileSources.local) === FileSources.text;
}

/** `extractFileContext`'s output when the message's files share a context-window budget. */
export async function buildBudgetedFileContext({
  attachments,
  budget,
  tokenCountFn,
  filters,
}: {
  attachments: readonly FileTextCandidate[];
  budget: FileTextBudget;
  tokenCountFn: TokenCountFn;
  filters?: FiltersConfig;
}): Promise<string | undefined> {
  const entries = attachments.filter(hasFileTextContext);
  if (!entries.length) {
    return undefined;
  }
  const fitted = await fitTextsToBudget(entries, budget, tokenCountFn, filters);
  const body = fitted.map(({ filename, text }) => `# "${filename}"\n${text}\n`).join('\n\n---\n\n');
  return `Attached document(s):\n\`\`\`md${body}\n\`\`\``;
}
