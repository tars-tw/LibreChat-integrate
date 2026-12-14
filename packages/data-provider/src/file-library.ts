import { FileContext } from './types/files';

/** Where a file in the user's library came from: they uploaded it, or a tool made it in a chat. */
export type FileOrigin = 'uploaded' | 'generated';
export const FILE_ORIGINS: readonly FileOrigin[] = ['uploaded', 'generated'];

/** The coarse kinds the file library filters by, read from the file name and type. */
export type FileTypeGroup = 'image' | 'document' | 'spreadsheet' | 'presentation';
export const FILE_TYPE_GROUPS: readonly FileTypeGroup[] = [
  'image',
  'document',
  'spreadsheet',
  'presentation',
];

/** Contexts a tool writes while answering; every other context is something the user uploaded. */
export const GENERATED_FILE_CONTEXTS: readonly FileContext[] = [
  FileContext.execute_code,
  FileContext.execute_code_snapshot,
  FileContext.image_generation,
  FileContext.mcp_tool,
  FileContext.run_artifact,
  FileContext.assistants_output,
];

/** Extensions of generated files that are a run's working material (scripts, data dumps,
 *  logs) rather than something the user asked for. Uploaded files never count. */
export const DEFAULT_INTERMEDIATE_FILE_EXTENSIONS: readonly string[] = [
  'py',
  'js',
  'ts',
  'sh',
  'ipynb',
  'json',
  'txt',
  'log',
];

const typeGroups: Record<FileTypeGroup, { mime: string; extensions: readonly string[] }> = {
  image: {
    mime: '^image/',
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'heif', 'tif', 'tiff'],
  },
  document: {
    mime: '^application/pdf$|msword|wordprocessingml|opendocument\\.text|^application/rtf$|^text/(markdown|plain|html)$',
    extensions: ['pdf', 'doc', 'docx', 'odt', 'rtf', 'md', 'txt', 'html', 'htm'],
  },
  spreadsheet: {
    mime: 'spreadsheetml|ms-excel|opendocument\\.spreadsheet|^text/(csv|tab-separated-values)$',
    extensions: ['xlsx', 'xls', 'xlsm', 'csv', 'tsv', 'ods'],
  },
  presentation: {
    mime: 'presentationml|ms-powerpoint|opendocument\\.presentation',
    extensions: ['pptx', 'ppt', 'odp'],
  },
};

const generatedContexts = new Set<string>(GENERATED_FILE_CONTEXTS);
const typeGroupMimes = new Map(
  FILE_TYPE_GROUPS.map((group) => [group, new RegExp(typeGroups[group].mime, 'i')]),
);
const EXTENSION_TOKEN = /^[a-z0-9]{1,10}$/;

/** A stored agent's id, or undefined for an ephemeral or missing one; the same `agent_`
 *  prefix test as `isEphemeralAgentId`, which this module cannot import without a cycle. */
export const savedAgentIdOf = (agentId: unknown): string | undefined =>
  typeof agentId === 'string' && agentId.startsWith('agent_') ? agentId : undefined;

export const isFileOrigin = (value: unknown): value is FileOrigin =>
  value === 'uploaded' || value === 'generated';

export const isFileTypeGroup = (value: unknown): value is FileTypeGroup =>
  typeof value === 'string' && (FILE_TYPE_GROUPS as readonly string[]).includes(value);

export const fileOriginOf = (context?: string | null): FileOrigin =>
  context != null && generatedContexts.has(context) ? 'generated' : 'uploaded';

export function fileExtensionOf(filename?: string | null): string {
  const dot = filename?.lastIndexOf('.') ?? -1;
  return filename != null && dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

/** Lowercases, drops leading dots and keeps only plain extension tokens, so a configured
 *  list can be compiled into a pattern without escaping. */
export function normalizeFileExtensions(extensions?: readonly string[] | null): string[] {
  const list = extensions ?? DEFAULT_INTERMEDIATE_FILE_EXTENSIONS;
  const tokens = list.map((ext) => ext.trim().toLowerCase().replace(/^\.+/, ''));
  return [...new Set(tokens.filter((ext) => EXTENSION_TOKEN.test(ext)))];
}

/** A case-insensitive pattern source matching a file name ending in one of `extensions`,
 *  or null when the list is empty. */
export function fileExtensionPattern(extensions: readonly string[]): string | null {
  return extensions.length > 0 ? `\\.(${extensions.join('|')})$` : null;
}

export function isIntermediateFile(
  file: { context?: string | null; filename?: string | null },
  extensions: readonly string[] = DEFAULT_INTERMEDIATE_FILE_EXTENSIONS,
): boolean {
  if (fileOriginOf(file.context) !== 'generated') {
    return false;
  }
  const ext = fileExtensionOf(file.filename);
  return ext !== '' && extensions.includes(ext);
}

/** The mime pattern source and extensions one type group matches. */
export const fileTypeGroupRule = (group: FileTypeGroup) => typeGroups[group];

export function fileTypeGroupOf(file: {
  type?: string | null;
  filename?: string | null;
}): FileTypeGroup | null {
  const ext = fileExtensionOf(file.filename);
  const mime = file.type ?? '';
  for (const group of FILE_TYPE_GROUPS) {
    if (ext !== '' && typeGroups[group].extensions.includes(ext)) {
      return group;
    }
  }
  return (
    FILE_TYPE_GROUPS.find((group) => mime !== '' && typeGroupMimes.get(group)?.test(mime)) ?? null
  );
}

/** Filters a list the way the server filters a page, for callers that hold the whole list. */
export function matchesFileLibraryFilter(
  file: { context?: string | null; filename?: string | null; type?: string | null },
  {
    origin,
    type,
    hideIntermediate,
    intermediateExtensions,
  }: {
    origin?: FileOrigin;
    type?: FileTypeGroup;
    hideIntermediate?: boolean;
    intermediateExtensions?: readonly string[];
  },
): boolean {
  if (origin && fileOriginOf(file.context) !== origin) {
    return false;
  }
  if (type && fileTypeGroupOf(file) !== type) {
    return false;
  }
  return !(hideIntermediate && isIntermediateFile(file, intermediateExtensions));
}
