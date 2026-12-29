import { logger } from '@librechat/data-schemas';
import { tarsConfigSchema } from 'librechat-data-provider';
import type { TTarsFailedUpload, TTarsFailedUploadsConfig } from 'librechat-data-provider';
import { wholeCharacters } from '~/files/budget';

const DEFAULTS: TTarsFailedUploadsConfig = tarsConfigSchema.parse({}).failedUploads;
const CONTEXT_KEY = 'tars_failed_uploads';
const MAX_NAME_CHARS = 200;
const MAX_REASON_CHARS = 500;

/** One line of plain text, so a file name cannot pass for a part of the prompt. */
function oneLine(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  /** `Cs` is half a character on its own, which some providers refuse the whole request for. */
  const line = value.replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029"]+/gu, ' ').trim();
  return line.slice(0, wholeCharacters(line, maxChars));
}

const sizeOf = (bytes: unknown): string =>
  typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0
    ? ` (${Number((bytes / (1024 * 1024)).toFixed(2))} MB)`
    : '';

/** The browser's list, one line per file. It is the user's own request, so it is only bounded. */
function listFailures(sent: unknown, maxFiles: number): string[] {
  if (!Array.isArray(sent) || maxFiles <= 0) {
    return [];
  }
  return sent.slice(-maxFiles).flatMap((failure: Partial<TTarsFailedUpload> | null) => {
    const name = oneLine(failure?.name, MAX_NAME_CHARS);
    const reason = oneLine(failure?.reason, MAX_REASON_CHARS);
    return name && reason ? [`- "${name}"${sizeOf(failure?.bytes)}: ${reason}`] : [];
  });
}

export interface TarsFailedUploadsInput {
  /** `tarsFailedUploads` off the request body, as the browser sent it. */
  sent: unknown;
  /** `tars.failedUploads` from librechat.yaml; the schema defaults when unset. */
  config?: Partial<TTarsFailedUploadsConfig>;
  /** Throws when the deployment's content policy refuses the text. */
  inspect: (context: string) => void;
}

/**
 * Tells the model which files the user could not attach to this message. An upload refused on the
 * way leaves nothing in the conversation, so without this the model answers as if the user had
 * never picked a file. A note the content policy refuses is dropped rather than failing the turn.
 */
export function addTarsFailedUploadsContext(
  agent: { dynamicToolContextMap?: Record<string, unknown> },
  { sent, config, inspect }: TarsFailedUploadsInput,
): void {
  const { enabled, maxFiles } = { ...DEFAULTS, ...config };
  const failures = enabled ? listFailures(sent, maxFiles) : [];
  if (failures.length === 0) {
    return;
  }
  const context =
    '# Failed uploads Runtime Context\n' +
    'The user tried to attach these files to this message, but the upload failed. They are not in ' +
    'the conversation: you cannot read them, and no tool can be sent them.\n' +
    `${failures.join('\n')}\n` +
    'If the message is about one of these files, or expects a file you do not have, tell the user ' +
    'which file did not arrive and why, and suggest what fits that reason: a smaller file, ' +
    'splitting it, or another format. A document refused only for being too large to read as ' +
    'text can still be uploaded inside a ZIP when a tool only needs the file itself and accepts ' +
    'one. Never guess at what such a file contains. If the message has nothing to do with these ' +
    'files, do not mention them.';
  try {
    inspect(context);
  } catch (error) {
    logger.warn(
      `[tars-files] The content policy refused the note on failed uploads (${
        error instanceof Error ? error.name : 'unknown'
      }); the turn goes on without it`,
    );
    return;
  }
  agent.dynamicToolContextMap ??= {};
  agent.dynamicToolContextMap[CONTEXT_KEY] = context;
}
