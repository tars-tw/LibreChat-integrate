import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import { tool } from '@librechat/agents/langchain/tools';
import {
  DEFAULT_LONG_FILES_PAGE_CHARS,
  DEFAULT_LONG_FILES_SEARCH_TIMEOUT_MS,
} from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { FileConfig, FiltersConfig } from 'librechat-data-provider';
import type { TarsAttachmentText } from '~/tars/files/turn';
import type { ServerRequest } from '~/types';
import {
  isPagedReadEnabled,
  isUsableContextWindow,
  splitsCharacter,
  wholeCharacters,
} from './budget';
import { assertModelBoundContent } from '~/middleware/modelBoundContent';
import { chineseVariants, maxMatchChars, toTermSource } from './chinese';
import { getSafeErrorMetadata } from '~/utils/errors';
import { getTarsTurnFiles } from '~/tars/files/turn';

export const READ_ATTACHMENT_TEXT_TOOL_NAME = 'read_attachment_text';

const DESCRIPTION: string =
  "Read or search an attached file's extracted text. Use it when an attachment in the " +
  'conversation ends with a "[Truncated: ...]" notice: that notice names the file_id and the ' +
  'offset where the omitted text begins. To find something whose position you do not know, pass ' +
  'query: it returns each match with its position and the text around it, as wide as context ' +
  'asks; you can also read on by calling again with an offset near that position. Without query, ' +
  'each call returns at most one page from offset and ends with the next offset. Read only the ' +
  'parts the question requires.';

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    file_id: {
      type: 'string',
      description: 'The file_id named in the attachment\'s "[Truncated: ...]" notice.',
    },
    offset: {
      type: 'integer',
      minimum: 0,
      description:
        'Character position to start reading or searching from. Defaults to 0, the start of the file.',
    },
    query: {
      type: 'string',
      description:
        'Keywords to search for, matched literally, ignoring case and whether Chinese is written in Traditional or Simplified characters. Separate alternatives with "|" and include likely synonyms, e.g. "expiry date | end date". Use short terms, not a sentence; at most 500 characters.',
    },
    context: {
      type: 'integer',
      minimum: 0,
      description:
        'With query: characters to return on each side of a match. Defaults to 200. Ask for more when the answer needs the surrounding paragraph or section, less to see more matches at once; all matches together share one page.',
    },
    length: {
      type: 'integer',
      minimum: 1,
      description: 'Characters to return. Defaults to, and is capped at, one page.',
    },
  },
  required: ['file_id'],
} as const;

/** Longest `query` accepted; keywords, not a passage. */
const MAX_QUERY_CHARS = 500;

const inputSchema = z.object({
  file_id: z.string().min(1),
  offset: z.number().int().min(0).optional().default(0),
  query: z.string().max(MAX_QUERY_CHARS).optional(),
  context: z.number().int().min(0).optional(),
  length: z.number().int().min(1).optional(),
});

interface ReadAttachmentTextDefinitionShape {
  name: string;
  description: string;
  schema: typeof JSON_SCHEMA;
}

/** Registry entry so the tool survives the definition-only (event-driven) load path. */
export const ReadAttachmentTextToolDefinition: ReadAttachmentTextDefinitionShape = {
  name: READ_ATTACHMENT_TEXT_TOOL_NAME,
  description: DESCRIPTION,
  schema: JSON_SCHEMA,
};

/**
 * Share of the reading agent's context window one page may take. A CJK character can cost a
 * whole token, so pages are sized as if every character did; 0.25 also keeps a page under the
 * SDK's tool-result cap (30% of the window), which would otherwise cut out a page's middle while
 * its footer still claimed the whole range.
 */
const PAGE_WINDOW_SHARE = 0.25;
/** Smallest page a window cap leaves, matching the `pageChars` schema minimum. */
const MIN_PAGE_CHARS = 1000;
/** Share of a configured `maxToolResultChars` one page may take. That cap replaces the SDK's own
 *  and covers the whole reply, so the rest is left for file names, positions and notes. */
const PAGE_RESULT_SHARE = 0.5;

/** The configured page size (or the default), narrowed to what the agent's window and any
 *  configured `maxToolResultChars` can take. */
export function resolvePageChars(
  fileConfig?: Pick<FileConfig, 'longFiles'> | null,
  contextTokens?: number | null,
  maxToolResultChars?: number | null,
): number {
  const configured = fileConfig?.longFiles?.pageChars;
  const resultCap =
    maxToolResultChars != null && maxToolResultChars > 0
      ? Math.max(1, Math.floor(maxToolResultChars * PAGE_RESULT_SHARE))
      : Infinity;
  const pageChars = Math.min(
    resultCap,
    configured != null && Number.isInteger(configured) && configured > 0
      ? configured
      : DEFAULT_LONG_FILES_PAGE_CHARS,
  );
  if (!isUsableContextWindow(contextTokens)) {
    return pageChars;
  }
  return Math.min(
    pageChars,
    Math.max(MIN_PAGE_CHARS, Math.floor(contextTokens * PAGE_WINDOW_SHARE)),
  );
}

/**
 * The files a cut may point at `read_attachment_text` for in this request: the turn's readable
 * attachments, or none when paging is off or the turn's files are not resolved (no TARS, an API
 * path with no thread), so a notice never names a tool that cannot read its file.
 */
export function pageableFileIdsOf(
  req: object | null | undefined,
  fileConfig?: Pick<FileConfig, 'longFiles'> | null,
): ReadonlySet<string> | undefined {
  if (req == null || !isPagedReadEnabled(fileConfig)) {
    return undefined;
  }
  const readable = getTarsTurnFiles(req)?.readableFileIds;
  return readable != null && readable.size > 0 ? readable : undefined;
}

/** Adds the tool when paging is on and the turn has an attachment whose text it could read. */
export function withReadAttachmentTextTool(
  tools: readonly string[],
  fileConfig: Pick<FileConfig, 'longFiles'> | null | undefined,
  readableCount: number,
): string[] {
  if (!isPagedReadEnabled(fileConfig) || readableCount <= 0) {
    return [...tools];
  }
  return [...new Set([...tools, READ_ATTACHMENT_TEXT_TOOL_NAME])];
}

/** How long one search may take: the configured limit, or the default. */
function resolveSearchTimeoutMs(fileConfig?: Pick<FileConfig, 'longFiles'> | null): number {
  const configured = fileConfig?.longFiles?.searchTimeoutMs;
  return configured != null && configured > 0 ? configured : DEFAULT_LONG_FILES_SEARCH_TIMEOUT_MS;
}

/** What bounds one agent's pages: its context window and any configured tool result cap. */
interface PagedReadLimits {
  contextTokens?: number | null;
  maxToolResultChars?: number | null;
}

const limitsByRequest = new WeakMap<object, Map<string, PagedReadLimits>>();

/** Records an initialized agent's window, and the `maxToolResultChars` configured for it, so its
 *  `read_attachment_text` pages fit both. */
export function notePagedReadWindow(
  req: object | null | undefined,
  agentId: string | null | undefined,
  contextTokens: number | null | undefined,
  maxToolResultChars?: number | null,
): void {
  if (req == null || !agentId) {
    return;
  }
  const limits = limitsByRequest.get(req) ?? new Map<string, PagedReadLimits>();
  limits.set(agentId, { contextTokens, maxToolResultChars });
  limitsByRequest.set(req, limits);
}

/** The range one page covers, never splitting a character. It always advances, so following the
 *  next offset reaches the end of the file. */
function resolvePageRange(text: string, offset: number, length: number): [number, number] {
  const start = wholeCharacters(text, offset);
  const end = wholeCharacters(text, Math.min(text.length, start + length));
  return [start, end > start ? end : Math.min(text.length, start + 2)];
}

/** One page of `text` from `offset`, ending with where the next page starts. */
export function pageAttachmentText(
  attachment: TarsAttachmentText,
  offset: number,
  length: number,
): string {
  const total = attachment.text.length;
  if (offset >= total) {
    return `"${attachment.filename}" has ${total} characters; offset ${offset} is past its end.`;
  }
  const [start, end] = resolvePageRange(attachment.text, offset, length);
  const footer =
    end < total
      ? `[chars ${start}-${end} of ${total}; next offset = ${end}]`
      : `[chars ${start}-${end} of ${total}; end of file]`;
  return `File: "${attachment.filename}"\n\n${attachment.text.slice(start, end)}\n\n${footer}`;
}

/** Characters shown on each side of a match when the call names no `context`. */
const MATCH_CONTEXT_CHARS = 200;
/** Most excerpts one search returns; the page size also bounds them together. */
const MAX_EXCERPTS = 10;

/** The keywords of a `query`: split on `|`, trimmed, blanks and repeats dropped. */
export function parseQueryTerms(query: string | null | undefined): string[] {
  const terms = (query ?? '').split('|').map((term) => term.trim());
  return [...new Set(terms.filter(Boolean))];
}

/** Matches any term literally, in either Chinese script, with whitespace as `toTermSource` allows
 *  it. The longest goes first, since an alternation takes the first that fits. */
function toTermsPattern(terms: readonly string[]): { pattern: RegExp; longest: number } {
  const variants = [...new Set(terms.flatMap(chineseVariants))].sort((a, b) => b.length - a.length);
  const sources = new Set(variants.map(toTermSource));
  return {
    pattern: new RegExp([...sources].join('|'), 'gi'),
    longest: Math.max(...variants.map(maxMatchChars)),
  };
}

/** Characters searched between two looks at the clock. One regular expression call cannot be
 *  interrupted, so this bounds how far a search can run past its time limit. */
const SEARCH_SLICE_CHARS = 16_384;

/**
 * Visits every match of `terms` from `offset` on, in order, for at most about `timeoutMs`, and
 * returns where it stopped: the end of the text, or the offset a later search goes on from without
 * missing or repeating a match. At least one slice is always searched, so it always advances.
 */
function visitMatches(
  text: string,
  terms: readonly string[],
  offset: number,
  timeoutMs: number,
  visit: (start: number, end: number) => void,
): number {
  const { pattern, longest } = toTermsPattern(terms);
  const deadline = performance.now() + timeoutMs;
  let position = offset;
  while (position < text.length) {
    const sliceStart = position;
    const sliceEnd = Math.min(text.length, sliceStart + SEARCH_SLICE_CHARS);
    /** Reaches past the slice, so a match that starts inside it is seen whole. */
    const slice = text.slice(sliceStart, sliceEnd + longest);
    position = sliceEnd;
    pattern.lastIndex = 0;
    for (let match = pattern.exec(slice); match != null; match = pattern.exec(slice)) {
      const start = sliceStart + match.index;
      if (start >= sliceEnd) {
        break;
      }
      const end = start + match[0].length;
      visit(start, end);
      position = Math.max(sliceEnd, end);
    }
    if (performance.now() >= deadline) {
      break;
    }
  }
  return Math.min(position, text.length);
}

interface Excerpt {
  start: number;
  end: number;
  positions: number[];
}

export interface AttachmentSearch {
  /** Matches from the offset to `searchedTo`. */
  total: number;
  /** Matches inside the excerpts. */
  shown: number;
  /** Where the search stopped: the end of the file, or earlier when it ran out of time. */
  searchedTo: number;
  /** Where to search on from, when anything is left: the first match left out, else `searchedTo`. */
  nextOffset?: number;
  excerpts: Excerpt[];
  /** Characters taken on each side of a match, after the size cap. */
  context: number;
}

/** Finds `terms` from `offset` on, as excerpts of at most `maxChars` characters together, with
 *  `context` characters on each side of a match as far as that cap allows. A match that starts
 *  inside the previous excerpt extends it instead of repeating the same text. Past `timeoutMs` it
 *  returns what it has found so far. */
export function searchAttachmentText(
  text: string,
  terms: readonly string[],
  offset: number,
  maxChars: number,
  context: number = MATCH_CONTEXT_CHARS,
  timeoutMs: number = DEFAULT_LONG_FILES_SEARCH_TIMEOUT_MS,
): AttachmentSearch {
  const result: AttachmentSearch = {
    total: 0,
    shown: 0,
    searchedTo: text.length,
    excerpts: [],
    context: Math.min(context, Math.floor(maxChars / 2)),
  };
  if (!terms.length) {
    return result;
  }
  let used = 0;
  const addMatch = (matchStart: number, matchEnd: number): void => {
    result.total += 1;
    if (result.nextOffset != null) {
      return;
    }
    const previous = result.excerpts[result.excerpts.length - 1];
    /** The most each side can take while the match itself still fits. */
    const side = Math.min(
      result.context,
      Math.max(0, Math.floor((maxChars - (matchEnd - matchStart)) / 2)),
    );
    const end = wholeCharacters(text, Math.min(text.length, matchEnd + side));
    if (previous != null && matchStart < previous.end) {
      const room = previous.end + Math.max(0, maxChars - used);
      if (matchEnd > Math.max(previous.end, room)) {
        result.nextOffset = matchStart;
        return;
      }
      const extended = wholeCharacters(text, Math.max(previous.end, Math.min(end, room)));
      used += extended - previous.end;
      previous.end = extended;
      previous.positions.push(matchStart);
      result.shown += 1;
      return;
    }
    const from = Math.max(previous?.end ?? 0, matchStart - side);
    const start = splitsCharacter(text, from) ? from + 1 : from;
    const fits = previous == null || used + end - start <= maxChars;
    if (!fits || result.excerpts.length >= MAX_EXCERPTS) {
      result.nextOffset = matchStart;
      return;
    }
    used += end - start;
    result.shown += 1;
    result.excerpts.push({ start, end, positions: [matchStart] });
  };
  result.searchedTo = visitMatches(text, terms, offset, timeoutMs, addMatch);
  if (result.searchedTo < text.length) {
    result.nextOffset ??= result.searchedTo;
  }
  return result;
}

/** Match positions named per excerpt; the rest are counted, as a one-letter term matches often. */
const MAX_LISTED_POSITIONS = 5;

function formatPositions(positions: readonly number[]): string {
  const listed = positions.slice(0, MAX_LISTED_POSITIONS).join(', ');
  const rest = positions.length - MAX_LISTED_POSITIONS;
  return rest > 0 ? `${listed} and ${rest} more` : listed;
}

/** Ends every search with matches: without it a model takes an excerpt for the whole passage. */
const EXCERPT_NOTE =
  '[Excerpts only: the text goes on before and after each one. For the full paragraph or section around a match, search again with a larger context.]';

/** A search as the model reads it: each excerpt under its match positions, then what is left. */
export function formatAttachmentSearch(
  attachment: TarsAttachmentText,
  terms: readonly string[],
  offset: number,
  search: AttachmentSearch,
): string {
  const { filename, text } = attachment;
  const quoted = terms.map((term) => `"${term}"`).join(', ');
  const outOfTime = search.searchedTo < text.length;
  if (!search.total && outOfTime) {
    return `No match for ${quoted} in "${filename}" from offset ${offset} to ${search.searchedTo} of ${text.length}, where the search ran out of time; search on with offset = ${search.nextOffset}. Fewer or shorter terms search faster.`;
  }
  if (!search.total) {
    return `No match for ${quoted} in "${filename}" from offset ${offset} to its end at ${text.length}. The search is literal and already covers both Traditional and Simplified Chinese: try synonyms, shorter terms or the document's own wording.`;
  }
  const excerpts = search.excerpts.map(
    ({ start, end, positions }) =>
      `[match at ${formatPositions(positions)}; chars ${start}-${end}]\n${text.slice(start, end)}`,
  );
  const reach = outOfTime ? `ran out of time at ${search.searchedTo} of ${text.length}; ` : '';
  const footer =
    search.nextOffset != null
      ? `[${search.shown} of ${search.total} matches shown; ${reach}search on with offset = ${search.nextOffset}]`
      : `[all ${search.total} matches shown]`;
  return `File: "${filename}"; matches for ${quoted}\n\n${excerpts.join('\n\n')}\n\n${footer}\n${EXCERPT_NOTE}`;
}

/** One search as a log reads it, without the keywords, which may quote what a user asked. */
export function formatSearchLog(
  attachment: TarsAttachmentText,
  offset: number,
  search: AttachmentSearch,
): string {
  const first = search.excerpts[0]?.positions[0];
  const found = first != null ? `, ${search.shown} shown from ${first}` : '';
  const timeout = search.searchedTo < attachment.text.length ? ' timeout' : '';
  return `file_id=${attachment.fileId} searched [${offset}, ${search.searchedTo})${timeout}: ${search.total} matches${found} ±${search.context}`;
}

/** One paged read as a log reads it. By file_id, never the name, which a file policy may cover. */
export function formatPageLog(
  attachment: TarsAttachmentText,
  offset: number,
  length: number,
): string {
  const total = attachment.text.length;
  if (offset >= total) {
    return `file_id=${attachment.fileId} offset ${offset} is past the end (${total} chars)`;
  }
  const [start, end] = resolvePageRange(attachment.text, offset, length);
  const next = end < total ? `next offset ${end}` : 'end of file';
  return `file_id=${attachment.fileId} read chars [${start}, ${end}) of ${total}; ${next}`;
}

/** With the reading agent's limits, which its pages shrink to fit. */
export interface ReadAttachmentTextToolOptions extends PagedReadLimits {
  /** The turn's own reader: owner-scoped, limited to this thread's attachments. */
  readAttachmentText?: (fileId: string) => Promise<TarsAttachmentText | null>;
  fileConfig?: Pick<FileConfig, 'longFiles'> | null;
  filters?: FiltersConfig;
}

export function createReadAttachmentTextTool(
  options: ReadAttachmentTextToolOptions,
): DynamicStructuredTool {
  const pageChars = resolvePageChars(
    options.fileConfig,
    options.contextTokens,
    options.maxToolResultChars,
  );
  const searchTimeoutMs = resolveSearchTimeoutMs(options.fileConfig);
  return tool(
    async (input: z.infer<typeof inputSchema>): Promise<string> => {
      let attachment: TarsAttachmentText | null | undefined;
      try {
        attachment = await options.readAttachmentText?.(input.file_id);
      } catch (error) {
        logger.warn(
          `[read_attachment_text] Could not read file_id=${JSON.stringify(input.file_id)} offset=${input.offset}`,
          getSafeErrorMetadata(error),
        );
        return `Could not read file_id "${input.file_id}" right now; answer from the part of the file already in the conversation.`;
      }
      if (!attachment) {
        logger.warn(
          `[read_attachment_text] No readable text for file_id=${JSON.stringify(input.file_id)} offset=${input.offset}`,
        );
        return `No readable text for file_id "${input.file_id}": it is not an attachment in this conversation, or it has no extracted text.`;
      }
      const length = Math.min(input.length ?? pageChars, pageChars);
      const terms = parseQueryTerms(input.query);
      const search = terms.length
        ? searchAttachmentText(
            attachment.text,
            terms,
            input.offset,
            length,
            input.context,
            searchTimeoutMs,
          )
        : undefined;
      const page = search
        ? formatAttachmentSearch(attachment, terms, input.offset, search)
        : pageAttachmentText(attachment, input.offset, length);
      if (options.filters != null) {
        assertModelBoundContent({
          filters: options.filters,
          files: [{ filename: attachment.filename, text: page }],
        });
      }
      const logged = search
        ? formatSearchLog(attachment, input.offset, search)
        : formatPageLog(attachment, input.offset, length);
      logger.info(`[read_attachment_text] ${logged}`);
      return page;
    },
    {
      name: READ_ATTACHMENT_TEXT_TOOL_NAME,
      description: DESCRIPTION,
      schema: inputSchema,
    },
  );
}

/** `read_attachment_text` for one agent of this request: the turn's reader, config and window. */
export function createRequestReadAttachmentTextTool(
  req: ServerRequest | null | undefined,
  agentId: string | null | undefined,
): DynamicStructuredTool {
  return createReadAttachmentTextTool({
    readAttachmentText: req != null ? getTarsTurnFiles(req)?.readAttachmentText : undefined,
    fileConfig: req?.config?.fileConfig,
    filters: req?.config?.filters,
    ...(req != null && agentId ? limitsByRequest.get(req)?.get(agentId) : undefined),
  });
}
