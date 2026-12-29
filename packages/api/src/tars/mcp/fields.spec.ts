import type { TarsToolFileFields } from './fields';
import {
  takesTarsFile,
  mapTarsFileFields,
  listTarsFileFields,
  readTarsFileFields,
  describeExternalFileFields,
} from './fields';
import { normalizeJsonSchema } from '~/mcp/zod';

type Schema = Record<string, unknown>;

const object = (properties: Schema, extra: Schema = {}): Schema => ({
  type: 'object',
  properties,
  ...extra,
});

/** The schema as a loaded tool carries it. */
const loaded = (schema: Schema, designated?: TarsToolFileFields): Schema =>
  normalizeJsonSchema(describeExternalFileFields(schema, designated));

/** How a call's fields read: path -> encoding, `!` where nothing but a file is taken. */
const fieldsOf = (schema: Schema, args: Schema, designated?: TarsToolFileFields): Schema =>
  Object.fromEntries(
    readTarsFileFields(loaded(schema, designated), args).map(({ path, encoding, fileOnly }) => [
      path.join('.'),
      `${encoding}${fileOnly ? '!' : ''}`,
    ]),
  );

describe('describeExternalFileFields', () => {
  it.each([
    ['format: binary', 'content', { type: 'string', format: 'binary' }],
    ['format: byte', 'content', { type: 'string', format: 'byte' }],
    ['contentEncoding', 'content', { type: 'string', contentEncoding: 'base64' }],
    ['a snake_case name', 'file_base64', { type: 'string' }],
    ['a camelCase name', 'imageBase64', { type: 'string' }],
    ['a short name', 'b64_data', { type: ['string', 'null'] }],
  ])('recognizes a base64 field by %s, and still lets text through', (_by, name, field) => {
    expect(fieldsOf(object({ [name]: field }), { [name]: 'pdf-1' })).toEqual({ [name]: 'base64' });
  });

  it('takes the draft MCP file keyword as a data URI and nothing else', () => {
    const schema = object({ file: { type: 'string', format: 'uri', 'x-mcp-file': {} } });

    expect(fieldsOf(schema, { file: 'pdf-1' })).toEqual({ file: 'data_uri!' });
    expect(loaded(schema).properties).toEqual({
      file: { type: 'string', description: expect.stringContaining('data URI') },
    });
  });

  it.each([
    ['plain text', 'content', { type: 'string', description: 'Base64 or text' }],
    ['a similar name', 'database64bit', { type: 'string' }],
    ['a fixed list of values', 'file_base64', { type: 'string', enum: ['yes', 'no'] }],
    ['a flag', 'is_base64', { type: 'boolean' }],
    ['a link', 'url', { type: 'string', format: 'uri' }],
  ])('leaves %s as it is', (_what, name, field) => {
    const schema = object({ [name]: field });

    expect(describeExternalFileFields(schema)).toBe(schema);
  });

  it('finds fields behind references, lists and unions', () => {
    const schema = object(
      {
        attachments: { type: 'array', items: { $ref: '#/$defs/Attachment' } },
        images_base64: { type: 'array', items: { type: 'string' } },
        logo: { anyOf: [{ type: 'string', format: 'byte' }, { type: 'null' }], default: null },
      },
      { $defs: { Attachment: object({ name: { type: 'string' }, data_b64: { type: 'string' } }) } },
    );

    expect(
      fieldsOf(schema, {
        attachments: [{ name: 'a', data_b64: 'pdf-1' }],
        images_base64: ['img-1'],
        logo: 'img-1',
      }),
    ).toEqual({ 'attachments.data_b64': 'base64', images_base64: 'base64', logo: 'base64' });
  });

  it("drops what a file_id would fail or that asks for content, and keeps the field's own words", () => {
    const { properties } = loaded(
      object({
        file: {
          anyOf: [
            {
              type: 'string',
              format: 'byte',
              minLength: 100,
              pattern: '^[A-Za-z0-9+/=]+$',
              description: 'The report',
            },
            { type: 'null' },
          ],
          default: null,
        },
      }),
    );

    expect(properties).toEqual({
      file: {
        anyOf: [{ type: 'string' }, { type: 'null' }],
        default: null,
        description: expect.stringMatching(/^To send a file, .*file_id.* The report$/),
      },
    });
  });

  it("goes by the admin's choice, through nesting and lists", () => {
    const schema = object({
      doc: object({ files: { type: 'array', items: object({ body: { type: 'string' } }) } }),
      photo: { type: 'string' },
      file_base64: { type: 'string' },
    });
    const args = { doc: { files: [{ body: 'pdf-1' }] }, photo: 'img-1', file_base64: 'pdf-1' };

    expect(
      fieldsOf(schema, args, {
        'doc.files.body': 'base64',
        photo: 'data_uri',
        file_base64: 'none',
      }),
    ).toEqual({ 'doc.files.body': 'base64!', photo: 'data_uri!' });
  });

  it('is not fooled by a field named like an object method', () => {
    expect(takesTarsFile(loaded(object({ constructor: { type: 'string' } })))).toBe(false);
  });
});

describe('mapTarsFileFields', () => {
  const place = (schema: Schema, args: Schema, designated?: TarsToolFileFields) =>
    mapTarsFileFields(loaded(schema, designated), args, ({ value }) => `<${value}>`);

  it('changes the file fields only, and leaves the original arguments alone', () => {
    const schema = object({
      items: {
        type: 'array',
        items: object({ b64: { type: 'string' }, name: { type: 'string' } }),
      },
      title: { type: 'string' },
    });
    const args = { items: [{ b64: 'a', name: 'a' }, { b64: ' ' }], title: 'a', extra: 'a' };
    const before = JSON.stringify(args);

    expect(place(schema, args)).toEqual({
      items: [{ b64: '<a>', name: 'a' }, { b64: ' ' }],
      title: 'a',
      extra: 'a',
    });
    expect(JSON.stringify(args)).toBe(before);
  });

  it('makes a list of a single file where one is expected', () => {
    const schema = object({ files_b64: { type: 'array', items: { type: 'string' } } });

    expect(place(schema, { files_b64: 'a' })).toEqual({ files_b64: ['<a>'] });
  });

  it('follows the union branch the value was written for', () => {
    const schema = object({
      source: {
        anyOf: [
          { type: 'string', format: 'byte' },
          object({ url: { type: 'string' } }),
          object({ data_b64: { type: 'string' } }),
        ],
      },
    });

    expect(place(schema, { source: 'a' })).toEqual({ source: '<a>' });
    expect(place(schema, { source: { url: 'a' } })).toEqual({ source: { url: 'a' } });
    expect(place(schema, { source: { data_b64: 'a' } })).toEqual({ source: { data_b64: '<a>' } });
  });

  it('counts a field that two union branches describe once', () => {
    const branch = object({ data_b64: { type: 'string' } });
    const schema = loaded(object({ source: { anyOf: [branch, branch] } }));

    expect(readTarsFileFields(schema, { source: { data_b64: 'pdf-1' } })).toEqual([
      expect.objectContaining({ path: ['source', 'data_b64'], value: 'pdf-1' }),
    ]);
  });
});

describe('listTarsFileFields', () => {
  it('lists the fields behind a reference even while none of them takes a file', () => {
    const schema = object(
      { document: { $ref: '#/$defs/Document' } },
      { $defs: { Document: object({ content: { type: 'string' } }) } },
    );

    expect(listTarsFileFields(describeExternalFileFields(schema))).toEqual([
      { path: 'document.content', mode: 'auto', takes_file: false },
    ]);
    expect(listTarsFileFields(undefined)).toEqual([]);
  });

  it('lists the text fields with their own description, what was set and what a call does', () => {
    const designated: TarsToolFileFields = { 'doc.content': 'base64', thumb_b64: 'none' };
    const schema = loaded(
      object({
        doc: object({
          content: { type: 'string', description: 'Body' },
          size: { type: 'integer' },
        }),
        file_base64: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        thumb_b64: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Labels' },
        kind: { type: 'string', enum: ['a', 'b'] },
      }),
      designated,
    );

    expect(listTarsFileFields(schema, designated)).toEqual([
      { path: 'doc.content', description: 'Body', mode: 'base64', takes_file: true },
      { path: 'file_base64', mode: 'auto', takes_file: true },
      { path: 'thumb_b64', mode: 'none', takes_file: false },
      { path: 'tags', description: 'Labels', mode: 'auto', takes_file: false },
    ]);
  });
});
