import { tarsMcpFileFieldsSchema } from 'librechat-data-provider';
import type {
  TTarsMcpFileField,
  TTarsMcpFileFields,
  TTarsMcpFileFieldMode,
} from 'librechat-data-provider';
import { resolveJsonSchemaRefs } from '~/mcp/zod';
import { isTarsConfigured } from '~/tars/client';
import { tarsMcpFileSender } from './names';

/** pwc_tars's schema key for a field that takes a file (`file_inputs.py` `FILE_SCHEMA_KEY`). */
const FILE_SCHEMA_KEY = 'x-tars-file';
/** The draft MCP keyword for a string that takes a file as a data URI (SEP-2356). */
const MCP_FILE_KEY = 'x-mcp-file';

/** How a file travels inside the JSON arguments of an external MCP server. */
export type TarsFileEncoding = Exclude<TTarsMcpFileFieldMode, 'none'>;

/**
 * What the model reads on a file field. No marker gets that far: LibreChat drops every `x-` key
 * from a tool's schema, so it is turned into these words, which are also how a loaded tool's file
 * fields are recognized.
 */
export const FILE_ID_PHRASE = 'the file_id of a file attached to this conversation';
const NOTHING_ELSE = 'Never pass file content, a URL or an invented name.';

interface FileHint {
  words: string;
  /** The field takes nothing but a file. */
  fileOnly: boolean;
  encoding: TarsFileEncoding;
}

const FILE_ONLY: FileHint = {
  words: `Takes a file: pass ${FILE_ID_PHRASE}. ${NOTHING_ELSE}`,
  fileOnly: true,
  encoding: 'base64',
};
const DATA_URI: FileHint = {
  words: `Takes a file, sent as a data URI: pass ${FILE_ID_PHRASE}. ${NOTHING_ELSE}`,
  fileOnly: true,
  encoding: 'data_uri',
};
const FILE_OR_TEXT: FileHint = {
  words: `To send a file, pass ${FILE_ID_PHRASE} and its content is sent as base64; otherwise pass the value itself.`,
  fileOnly: false,
  encoding: 'base64',
};
const HINTS = [FILE_ONLY, DATA_URI, FILE_OR_TEXT];

type JsonSchema = Record<string, unknown>;

/** One tool's file fields as an admin set them: field path -> mode. */
export type TarsToolFileFields = Readonly<Record<string, TTarsMcpFileFieldMode>>;

/** `tool_config` key pwc_tars keeps an external server's file fields under. */
export const FILE_FIELDS_CONFIG_KEY = 'file_fields';

/** The file fields an admin set on a pwc_tars server; undefined when there are none it can use. */
export function readTarsFileFieldConfig(
  toolConfig: Record<string, unknown> | null | undefined,
): TTarsMcpFileFields | undefined {
  return tarsMcpFileFieldsSchema.safeParse(toolConfig?.[FILE_FIELDS_CONFIG_KEY]).data;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const hasOwn = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

const mapValues = (
  record: Record<string, unknown>,
  transform: (value: unknown, key: string) => unknown,
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, transform(value, key)]));

const UNION_KEYS = ['anyOf', 'oneOf', 'allOf'] as const;

const branchesOf = (schema: JsonSchema): JsonSchema[] =>
  UNION_KEYS.flatMap((key) => (Array.isArray(schema[key]) ? schema[key].filter(isRecord) : []));

const join = (path: string, key: string): string => (path ? `${path}.${key}` : key);

const hintOf = (schema: JsonSchema): FileHint | undefined => {
  const { description } = schema;
  return typeof description === 'string' && description.includes(FILE_ID_PHRASE)
    ? HINTS.find(({ words }) => description.includes(words))
    : undefined;
};

const descriptionOf = ({ description }: JsonSchema): string =>
  typeof description === 'string' ? description.trim() : '';

function withHint(
  schema: JsonSchema,
  { words }: FileHint,
  own = descriptionOf(schema),
): JsonSchema {
  return { ...schema, description: own ? `${words} ${own}` : words };
}

/** The schema with every field pwc_tars marked as a file described to the model as one. */
export function describeTarsFileFields(schema: JsonSchema): JsonSchema {
  const describe = (value: unknown): unknown =>
    isRecord(value) ? describeTarsFileFields(value) : value;
  const described: JsonSchema = { ...schema };
  if (isRecord(schema.properties)) {
    described.properties = mapValues(schema.properties, describe);
  }
  if (isRecord(schema.items)) {
    described.items = describe(schema.items);
  }
  const marker = schema[FILE_SCHEMA_KEY];
  if (!isRecord(marker)) {
    return described;
  }
  return withHint(described, marker.encoding === 'base64' ? FILE_OR_TEXT : FILE_ONLY);
}

/** A string the caller fills freely; one with fixed values cannot hold a file. */
function isOpenString({ type, enum: values, const: fixed }: JsonSchema): boolean {
  const isString = type === 'string' || (Array.isArray(type) && type.includes('string'));
  return isString && values === undefined && fixed === undefined;
}

/** The field itself, or its branches, that take text. */
const openStringsOf = (schema: JsonSchema): JsonSchema[] =>
  [schema, ...branchesOf(schema)].filter(isOpenString);

const BASE64_WORD = /(?:^|[^a-z0-9])(?:base64|b64)(?:$|[^a-z0-9])/;

const namesBase64 = (name: string): boolean =>
  BASE64_WORD.test(name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());

const BASE64_FORMATS: ReadonlySet<unknown> = new Set(['binary', 'byte', 'base64']);

/**
 * What a tool's own definition says of a text field. MCP has no settled way to declare a file, so
 * apart from the draft keyword these are signs that the field holds base64, which an ordinary
 * value can be too: it is still let through.
 */
function detectHint(schema: JsonSchema, name: string): FileHint | undefined {
  const candidates = [schema, ...branchesOf(schema)];
  if (candidates.some((candidate) => candidate[MCP_FILE_KEY] != null)) {
    return DATA_URI;
  }
  const isBase64 = candidates.some(
    ({ format, contentEncoding }) =>
      BASE64_FORMATS.has(format) || String(contentEncoding ?? '').toLowerCase() === 'base64',
  );
  return isBase64 || namesBase64(name) ? FILE_OR_TEXT : undefined;
}

/** Keywords a `file_id` would fail, or that ask the model for the content itself. */
const CONTENT_KEYWORDS: ReadonlySet<string> = new Set([
  'format',
  'pattern',
  'example',
  'examples',
  'minLength',
  'maxLength',
  'contentEncoding',
]);

const withoutContentKeywords = (schema: JsonSchema): JsonSchema =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => !CONTENT_KEYWORDS.has(key)));

const mapUnions = (schema: JsonSchema, transform: (branch: JsonSchema) => JsonSchema): JsonSchema =>
  UNION_KEYS.reduce<JsonSchema>((mapped, key) => {
    const branches = schema[key];
    if (Array.isArray(branches)) {
      mapped[key] = branches.map((branch: unknown) =>
        isRecord(branch) ? transform(branch) : branch,
      );
    }
    return mapped;
  }, {});

function describeExternalField(
  schema: JsonSchema,
  designated: TarsToolFileFields,
  path: string,
  name: string,
): JsonSchema {
  const nested = (branch: JsonSchema): JsonSchema =>
    describeExternalField(branch, designated, path, name);
  const described: JsonSchema = { ...schema };
  if (isRecord(schema.properties)) {
    described.properties = mapValues(schema.properties, (value, key) =>
      isRecord(value) ? describeExternalField(value, designated, join(path, key), key) : value,
    );
  }
  if (isRecord(schema.items)) {
    described.items = nested(schema.items);
  }
  const mode = hasOwn(designated, path) ? designated[path] : undefined;
  let hint: FileHint | undefined;
  if (path && mode !== 'none' && openStringsOf(schema).length > 0) {
    hint = mode ? HINTS.find(({ encoding }) => encoding === mode) : detectHint(schema, name);
  }
  if (!hint) {
    return { ...described, ...mapUnions(schema, nested) };
  }
  /**
   * One hint on the field covers its text branches, whose own description would replace it where a
   * provider's schema has no unions. The other branches may hold fields of their own.
   */
  const unions = mapUnions(schema, (branch) => {
    if (!isOpenString(branch)) {
      return nested(branch);
    }
    const { description: _moved, ...rest } = withoutContentKeywords(branch);
    return rest;
  });
  const own = [schema, ...openStringsOf(schema)].map(descriptionOf).find(Boolean) ?? '';
  return withHint({ ...withoutContentKeywords(described), ...unions }, hint, own);
}

/**
 * An external tool's schema with the fields that take a file described to the model as such: those
 * an admin set, and otherwise those the definition itself gives away. A schema without one comes
 * back as it was.
 */
export function describeExternalFileFields(
  schema: JsonSchema,
  designated: TarsToolFileFields = {},
): JsonSchema {
  const described = describeExternalField(resolveJsonSchemaRefs(schema), designated, '', '');
  return takesTarsFile(described) ? described : schema;
}

/**
 * A tool as a server LibreChat connects to itself lists it, with its file fields described. The
 * gateway describes pwc_tars's own tools, and a Workflow gets its files another way.
 */
export function describeDirectToolFiles<T extends { name: string; inputSchema: object }>(
  tool: T,
  serverName: string,
  fileFields: TTarsMcpFileFields | undefined,
): T {
  if (!isTarsConfigured() || tarsMcpFileSender(serverName) !== 'direct') {
    return tool;
  }
  const schema = tool.inputSchema as JsonSchema;
  const inputSchema = describeExternalFileFields(schema, fileFields?.[tool.name]);
  return inputSchema === schema ? tool : { ...tool, inputSchema };
}

/** Whether any field of a tool's parameters takes a file. */
export function takesTarsFile(schema: unknown): boolean {
  if (!isRecord(schema)) {
    return false;
  }
  return (
    hintOf(schema) != null ||
    takesTarsFile(schema.items) ||
    branchesOf(schema).some(takesTarsFile) ||
    (isRecord(schema.properties) && Object.values(schema.properties).some(takesTarsFile))
  );
}

/** What the model wrote in one file field. */
export interface TarsFileFieldValue {
  /** Property names down to the field; the lists in between are not part of it. */
  path: string[];
  value: string;
  fileOnly: boolean;
  encoding: TarsFileEncoding;
}

/**
 * `value` with every file field's text run through `visit`. A single file where a list is
 * expected, which models often write, becomes a list. A field two union branches describe is
 * visited again with what the first visit returned, unless that was blank.
 */
export function mapTarsFileFields(
  schema: unknown,
  value: unknown,
  visit: (field: TarsFileFieldValue) => string,
  path: string[] = [],
): unknown {
  if (!isRecord(schema) || value == null) {
    return value;
  }
  const hint = hintOf(schema);
  if (hint && typeof value === 'string') {
    return value.trim() ? visit({ path, value, ...hint }) : value;
  }
  if (isRecord(schema.items) && takesTarsFile(schema.items)) {
    const mapItem = (item: unknown) => mapTarsFileFields(schema.items, item, visit, path);
    if (Array.isArray(value)) {
      return value.map(mapItem);
    }
    if (typeof value === 'string' && value.trim() && hintOf(schema.items as JsonSchema)) {
      return [mapItem(value)];
    }
  }
  const { properties } = schema;
  const mapped =
    isRecord(properties) && isRecord(value)
      ? mapValues(value, (item, key) =>
          hasOwn(properties, key)
            ? mapTarsFileFields(properties[key], item, visit, [...path, key])
            : item,
        )
      : value;
  return branchesOf(schema)
    .filter((branch) => takesTarsFile(branch) && accepts(branch, value))
    .reduce<unknown>((current, branch) => mapTarsFileFields(branch, current, visit, path), mapped);
}

/** Whether a union branch is the one a value of this kind was written for. */
function accepts(schema: JsonSchema, value: unknown): boolean {
  if (Array.isArray(value)) {
    return isRecord(schema.items);
  }
  if (!isRecord(value)) {
    return hintOf(schema) != null || isRecord(schema.items);
  }
  const { properties } = schema;
  return isRecord(properties) && Object.keys(value).some((key) => hasOwn(properties, key));
}

/**
 * The file fields a call filled in, in the order they appear. Each one read is blanked in the
 * copy being mapped, so a field two union branches describe is listed once.
 */
export function readTarsFileFields(schema: unknown, args: unknown): TarsFileFieldValue[] {
  const fields: TarsFileFieldValue[] = [];
  mapTarsFileFields(schema, args, (field) => {
    fields.push(field);
    return '';
  });
  return fields;
}

/** A field's own description, without the words that were put in front of it. */
const ownDescription = (schema: JsonSchema): string =>
  descriptionOf(schema)
    .replace(hintOf(schema)?.words ?? '', '')
    .trim();

/**
 * The text fields of a described external tool, for an admin to say which take a file. `mode` is
 * what they set, `takes_file` what a call does as things stand.
 */
export function listTarsFileFields(
  described: JsonSchema | null | undefined,
  designated: TarsToolFileFields = {},
): TTarsMcpFileField[] {
  const fields = new Map<string, TTarsMcpFileField>();
  const visit = (schema: unknown, path: string, inherited = ''): void => {
    if (!isRecord(schema)) {
      return;
    }
    const held = fields.get(path);
    const description = held?.description || ownDescription(schema) || inherited;
    if (path && openStringsOf(schema).length > 0) {
      fields.set(path, {
        path,
        ...(description && { description }),
        mode: hasOwn(designated, path) ? designated[path] : 'auto',
        takes_file: held?.takes_file === true || hintOf(schema) != null,
      });
    }
    if (isRecord(schema.properties)) {
      Object.entries(schema.properties).forEach(([key, value]) => visit(value, join(path, key)));
    }
    visit(schema.items, path, description);
    branchesOf(schema).forEach((branch) => visit(branch, path, description));
  };
  visit(described && resolveJsonSchemaRefs(described), '');
  return [...fields.values()];
}
