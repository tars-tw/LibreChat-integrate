import { logger } from '@librechat/data-schemas';
import { tarsConfigSchema, TARS_MCP_FILES_ARGUMENT } from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TTarsMcpFileInputsConfig } from 'librechat-data-provider';
import type { TarsAttachmentContent, TarsAttachmentReader } from '~/tars/files/read';
import type { TarsAttachment, TarsTurnFiles } from '~/tars/files/turn';
import type { TarsDataFile, TarsDataFileRef } from '~/tars/files/sign';
import type { TarsFileEncoding, TarsFileFieldValue } from './fields';
import { signTarsFileGrant, signTarsFileRefs, verifyTarsFileGrant } from '~/tars/files/sign';
import { isRecord, mapTarsFileFields, readTarsFileFields, takesTarsFile } from './fields';
import { describeTarsFile, toolCallIdOf } from '~/tars/files/call';
import { noteTarsMcpWrittenArguments } from './written';
import { wholeCharacters } from '~/files/budget';
import { tarsMcpFileSender } from './names';

const DEFAULTS: TTarsMcpFileInputsConfig = tarsConfigSchema.parse({}).mcpFileInputs;

const LOG_TAG = '[tars-mcp-files]';

/** Attachments listed for the model; one further back can still be named by its file name. */
const MAX_LISTED_FILES = 50;
/** How much of a refused value the model is shown. */
const MAX_SHOWN_CHARS = 100;

const IMAGE_EXTENSIONS: Record<string, readonly string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
};

/** The name a file is sent under: a converted image's extension follows its stored format. */
function sentFilename({ filename, imageType }: TarsAttachment): string {
  const extensions = imageType ? IMAGE_EXTENSIONS[imageType] : undefined;
  if (!extensions) {
    return filename;
  }
  const dot = filename.lastIndexOf('.');
  if (dot > 0 && extensions.includes(filename.slice(dot + 1).toLowerCase())) {
    return filename;
  }
  return `${dot > 0 ? filename.slice(0, dot) : filename}.${extensions[0]}`;
}

/** Listed under the name they are sent with, which a tool may want in a field of its own. */
const listFiles = (files: readonly TarsAttachment[]): string =>
  files
    .slice(0, MAX_LISTED_FILES)
    .map((file) => `- ${file.id}: ${sentFilename(file).replace(/[\r\n]+/g, ' ')}`)
    .join('\n');

/** A field of an external server's arguments a file goes into, and in which form. */
interface TarsFileTarget {
  path: string[];
  encoding: TarsFileEncoding;
}

/** An attachment as it travels in the reserved argument, for the gateway to turn into a reference. */
interface TarsMcpFileGrant extends TarsDataFile {
  /** What the model wrote, which pwc_tars finds in the arguments. */
  key: string;
  fields: TarsFileTarget[];
  call: string;
  expires: number;
  signature: string;
}

/** A file reference as pwc_tars `POST /api/mcp/execute` takes it. */
export interface TarsMcpFileRef extends TarsDataFileRef {
  key: string;
  /** Where the file goes; pwc_tars reads it for `external` servers only. */
  fields?: TarsFileTarget[];
}

type McpToolFunc = DynamicStructuredTool['func'];
type McpToolInput = Parameters<McpToolFunc>[0];

/** The fields of a loaded tool this module reads; MCP tools carry `mcp` and their server's name. */
export interface TarsMcpFileToolCandidate {
  name?: string;
  mcp?: boolean;
  mcpRawServerName?: string;
  mcpJsonSchema?: unknown;
  func?: McpToolFunc;
}

export interface TarsMcpFileInputsSource {
  /** The turn's attachments, read when a tool is called; undefined while unresolved. */
  getTurnFiles: () => TarsTurnFiles | undefined;
  /** The requesting user, who owns every turn file. */
  userId: string | undefined;
  /** `tars.mcpFileInputs` from librechat.yaml; the schema defaults when unset. */
  config?: Partial<TTarsMcpFileInputsConfig>;
  /** Reads an attachment for a server LibreChat connects to itself. */
  readFile: TarsAttachmentReader;
}

const TURNED_OFF = 'Sending attachments to tools is turned off on this system.';

/** Why a file the user can see elsewhere is still not one a tool can be sent. */
const ONLY_ATTACHMENTS =
  'Only files the user attached to this conversation can be sent to a tool. A file from another ' +
  'conversation, or one you or a tool made, cannot: the user has to download it and attach it here.';

function notAttachedMessage(
  { path, value }: TarsFileFieldValue,
  attachments: readonly TarsAttachment[],
): string {
  const written = value.trim();
  const shown = written.slice(0, wholeCharacters(written, MAX_SHOWN_CHARS));
  const named = `"${shown}" in "${path.join('.')}" is not a file attached to this conversation, so nothing was sent. ${ONLY_ATTACHMENTS}`;
  return attachments.length > 0
    ? `${named} If one of these is the file the user means, pass its file_id; otherwise tell the user why it cannot be sent:\n${listFiles(attachments)}`
    : `${named} No file is attached; tell the user why, and ask the user to attach it.`;
}

const FILE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A short last part with a letter in it, which Base64 cannot hold: its alphabet has no dot. */
const FILE_NAME = /^[^\\/:\r\n]{1,200}\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,8}$/i;

/** Whether a value names a file instead of being one: a `file_id` or a file name. */
const namesFile = (value: string): boolean =>
  FILE_ID.test(value.trim()) || FILE_NAME.test(value.trim());

const findAttachment = (
  attachments: readonly TarsAttachment[],
  value: string,
): TarsAttachment | undefined => {
  const wanted = value.trim();
  return (
    attachments.find(({ id }) => id === wanted) ??
    attachments.find((file) => file.filename === wanted || sentFilename(file) === wanted)
  );
};

const inMegabytes = (bytes: number): string => `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;

/** What a call may send in all; one file may always be as large as `maxBytes` says. */
const totalLimitOf = ({ maxBytes, maxTotalBytes }: TTarsMcpFileInputsConfig): number =>
  Math.max(maxBytes, maxTotalBytes);

/**
 * Throws what the model should read when the files a call names are too many or too large. A file
 * named in two places is sent twice, so it counts twice towards the total.
 */
function assertWithinLimits(
  files: readonly TarsAttachment[],
  settings: TTarsMcpFileInputsConfig,
): void {
  const { maxFiles, maxBytes } = settings;
  const distinct = new Set(files).size;
  if (distinct > maxFiles) {
    throw new Error(`One call can send at most ${maxFiles} files; this one names ${distinct}.`);
  }
  const oversize = files.find(({ bytes }) => (bytes ?? 0) > maxBytes);
  if (oversize) {
    throw new Error(
      `"${oversize.filename}" is ${inMegabytes(oversize.bytes ?? 0)}; a tool can receive files of up to ${inMegabytes(maxBytes)}. Nothing was sent.`,
    );
  }
  const total = files.reduce((sum, { bytes }) => sum + (bytes ?? 0), 0);
  const limit = totalLimitOf(settings);
  if (total > limit) {
    throw new Error(
      `The files this call names are ${inMegabytes(total)} together; one call can send up to ${inMegabytes(limit)}. Nothing was sent; send them in separate calls.`,
    );
  }
}

/**
 * The attachments a call's file fields name, by `file_id` or exact file name (the newest file of
 * that name). Throws what the model should read when a field that takes only a file names
 * anything else, or one that also takes text names a file that is not attached, so a call never
 * goes out without its file.
 */
function selectFiles(
  fields: readonly TarsFileFieldValue[],
  attachments: readonly TarsAttachment[],
  settings: TTarsMcpFileInputsConfig,
): Map<string, TarsAttachment> {
  const selected = new Map<string, TarsAttachment>();
  const placed: TarsAttachment[] = [];
  for (const entry of fields) {
    const file = selected.get(entry.value) ?? findAttachment(attachments, entry.value);
    if (!settings.enabled && (file || entry.fileOnly)) {
      throw new Error(TURNED_OFF);
    }
    if (file) {
      selected.set(entry.value, file);
      placed.push(file);
    } else if (entry.fileOnly || (settings.enabled && namesFile(entry.value))) {
      throw new Error(notAttachedMessage(entry, attachments));
    }
  }
  assertWithinLimits(placed, settings);
  return selected;
}

/** The arguments without the reserved one: only LibreChat names the files a call may send. */
function withoutReservedArgument(input: McpToolInput): McpToolInput {
  if (!isRecord(input) || !(TARS_MCP_FILES_ARGUMENT in input)) {
    return input;
  }
  const { [TARS_MCP_FILES_ARGUMENT]: _ignored, ...rest } = input;
  return rest;
}

/** One call's files: what the model wrote -> the attachment it stands for. */
interface TarsCallFiles {
  schema: unknown;
  args: Record<string, unknown>;
  fields: readonly TarsFileFieldValue[];
  selected: ReadonlyMap<string, TarsAttachment>;
  userId: string;
  call: string;
}

/**
 * The arguments a pwc_tars server gets: as the model wrote them, with a signed grant for each file
 * beside them, so neither the chat nor pwc_tars's log holds a file's content.
 */
function withGrants({ schema, args, fields, selected, userId, call }: TarsCallFiles) {
  const grants = [...selected].map(([key, file]): TarsMcpFileGrant => {
    const grant = signTarsFileGrant(file.id, userId);
    if (!grant) {
      throw new Error('The attachments could not be prepared: JWT_SECRET is not set.');
    }
    return {
      key,
      id: file.id,
      filename: sentFilename(file),
      fields: fields.flatMap(({ value, path, encoding }) =>
        value === key ? [{ path, encoding }] : [],
      ),
      call,
      ...grant,
    };
  });
  const written = mapTarsFileFields(schema, args, ({ value }) => value) as Record<string, unknown>;
  return { ...written, [TARS_MCP_FILES_ARGUMENT]: grants };
}

/**
 * The arguments a server LibreChat connects to itself gets, with each file's content in the fields
 * that named it. Only this copy holds the content: the chat keeps the call the model wrote.
 */
async function withContents(
  { schema, args, fields, selected, userId }: TarsCallFiles,
  readFile: TarsAttachmentReader,
  settings: TTarsMcpFileInputsConfig,
) {
  /** A file named in several fields is embedded that many times, so each occurrence counts. */
  const counts = new Map<string, number>();
  for (const { value } of fields) {
    const file = selected.get(value);
    if (file) {
      counts.set(file.id, (counts.get(file.id) ?? 0) + 1);
    }
  }
  const contents = new Map<string, TarsAttachmentContent>();
  let remaining = totalLimitOf(settings);
  for (const file of new Set(selected.values())) {
    const count = counts.get(file.id) ?? 1;
    const named = { id: file.id, filename: sentFilename(file) };
    const limit = Math.min(settings.maxBytes, Math.floor(remaining / count));
    const content = await readFile(named, userId, limit);
    remaining -= content.data.length * count;
    contents.set(file.id, content);
  }
  return mapTarsFileFields(schema, args, ({ value, encoding }) => {
    const content = contents.get(selected.get(value)?.id ?? '');
    if (!content) {
      return value;
    }
    const base64 = content.data.toString('base64');
    return encoding === 'data_uri' ? `data:${content.type};base64,${base64}` : base64;
  }) as Record<string, unknown>;
}

/**
 * Lets the file fields of MCP tools take the conversation's attachments. The model writes a
 * `file_id`; this checks it against the turn's own attachments and has the file sent: by pwc_tars
 * for the servers it runs, by LibreChat for the ones it connects to itself (OIDC servers and
 * librechat.yaml's). Workflow tools get their files another way.
 */
export function attachTarsMcpFileInputs(
  tools: readonly TarsMcpFileToolCandidate[],
  { getTurnFiles, userId, config, readFile }: TarsMcpFileInputsSource,
): void {
  const settings = { ...DEFAULTS, ...config };
  for (const tool of tools) {
    const { func: invoke, mcpRawServerName, mcpJsonSchema: schema } = tool;
    if (!tool.mcp || typeof invoke !== 'function' || mcpRawServerName == null) {
      continue;
    }
    const sender = tarsMcpFileSender(mcpRawServerName);
    const takesFile = takesTarsFile(schema);
    /** A pwc_tars tool is wrapped either way: the gateway trusts nothing the model put there. */
    if (sender === 'none' || (sender === 'direct' && !takesFile)) {
      continue;
    }
    tool.func = async (input, runManager, runConfig) => {
      const args = withoutReservedArgument(input);
      if (!takesFile || !isRecord(args)) {
        return invoke(args, runManager, runConfig);
      }
      const attachments = (userId && getTurnFiles()?.attachments) || [];
      const fields = readTarsFileFields(schema, args);
      const selected = selectFiles(fields, attachments, settings);
      if (selected.size === 0 || !userId) {
        return invoke(args, runManager, runConfig);
      }
      const call = toolCallIdOf(runConfig);
      const files: TarsCallFiles = { schema, args, fields, selected, userId, call };
      const sent =
        sender === 'gateway' ? withGrants(files) : await withContents(files, readFile, settings);
      noteTarsMcpWrittenArguments(sent, args);
      logger.info(
        `${LOG_TAG} call=${call} tool=${tool.name} server=${mcpRawServerName} user=${userId} sending ${selected.size} attachment(s): ${[...selected.values()].map(describeTarsFile).join(', ')}`,
      );
      return invoke(sent, runManager, runConfig);
    };
  }
}

const isGrant = (value: unknown): value is TarsMcpFileGrant =>
  isRecord(value) &&
  [value.key, value.id, value.filename, value.call, value.signature].every(
    (part) => typeof part === 'string',
  ) &&
  typeof value.expires === 'number';

/**
 * Takes the reserved argument off a gateway call and turns its grants into download references
 * for pwc_tars. A grant that was not signed for this user is dropped, so the field it stood for
 * reaches pwc_tars without a file and is refused there.
 */
export function takeTarsMcpFileRefs(
  toolArguments: Record<string, unknown> | undefined,
  userId: string | null | undefined,
): { toolArguments: Record<string, unknown> | undefined; files: TarsMcpFileRef[] } {
  if (!toolArguments || !(TARS_MCP_FILES_ARGUMENT in toolArguments)) {
    return { toolArguments, files: [] };
  }
  const { [TARS_MCP_FILES_ARGUMENT]: raw, ...rest } = toolArguments;
  const files: TarsMcpFileRef[] = [];
  for (const grant of Array.isArray(raw) ? raw : []) {
    if (
      !userId ||
      !isGrant(grant) ||
      !verifyTarsFileGrant({
        fileId: grant.id,
        userId,
        expires: grant.expires,
        signature: grant.signature,
      })
    ) {
      logger.warn(`${LOG_TAG} user=${userId ?? '-'} dropped a file the call had no grant for`);
      continue;
    }
    const [ref] = signTarsFileRefs([{ id: grant.id, filename: grant.filename }], userId, 'mcp');
    if (ref) {
      files.push({
        ...ref,
        key: grant.key,
        fields: Array.isArray(grant.fields) ? grant.fields : [],
        path: `${ref.path}&c=${encodeURIComponent(grant.call)}`,
      });
    }
  }
  return { toolArguments: rest, files };
}

/** The tools an agent may call, as far as this module reads them. */
interface TarsMcpFileAgent {
  toolDefinitions?: ReadonlyArray<{ parameters?: unknown }>;
  toolRegistry?: ReadonlyMap<string, { parameters?: unknown }>;
  dynamicToolContextMap?: Record<string, unknown>;
}

/**
 * Lists the conversation's attachments with their ids for an agent that has a tool taking a file,
 * deferred ones included, since nothing else in the prompt gives the model a `file_id`.
 */
export function addTarsMcpFilesContext(
  agent: TarsMcpFileAgent,
  attachments: readonly TarsAttachment[] | undefined,
  config?: Partial<TTarsMcpFileInputsConfig>,
): void {
  const takesFile = ({ parameters }: { parameters?: unknown }) => takesTarsFile(parameters);
  const equipped =
    (agent.toolDefinitions ?? []).some(takesFile) ||
    [...(agent.toolRegistry?.values() ?? [])].some(takesFile);
  if (!equipped || !(config?.enabled ?? DEFAULTS.enabled)) {
    return;
  }
  const listed = attachments?.length
    ? `The files attached to this conversation, as file_id: name, newest first:\n${listFiles(attachments)}`
    : 'No file is attached to this conversation yet.';
  agent.dynamicToolContextMap ??= {};
  agent.dynamicToolContextMap.tars_mcp_files =
    '# Files for tools Runtime Context\n' +
    'Some tools have a field that takes a file. Pass the file_id of one of the files below; only ' +
    'these can be sent. If the file a tool needs is not listed, do not call the tool: tell the ' +
    `user why and ask for it. ${ONLY_ATTACHMENTS}\n${listed}`;
}
