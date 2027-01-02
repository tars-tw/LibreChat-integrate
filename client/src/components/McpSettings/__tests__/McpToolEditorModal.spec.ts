import { toToolDraft, toolDraftToStored, validateToolDraft } from '../McpToolEditorModal';

const storedTool = {
  name: 'create_ticket',
  method: 'POST',
  path: '/tickets',
  parameters: [
    {
      name: 'X-Requester',
      in: 'header',
      required: true,
      schema: { type: 'string' },
      value: '{{TARS_CURRENT_LOGINID}}',
    },
    { name: 'priority', in: 'query', required: false, schema: { type: 'string' } },
  ],
  request_body: {
    content_type: 'application/json',
    properties: [
      { name: 'reporter', type: 'string', required: true, value: '{{TARS_CURRENT_USER_EMAIL}}' },
      { name: 'summary', type: 'string', required: true },
    ],
  },
};

describe('custom_api tool fixed values', () => {
  it('round-trips bound values and leaves unbound fields to the model', () => {
    expect(toolDraftToStored(toToolDraft(storedTool))).toEqual(storedTool);
  });

  it('drops a blank fixed value instead of storing an empty binding', () => {
    const draft = toToolDraft(storedTool);
    draft.parameters[0].value = '   ';
    draft.bodyProperties[0].value = ' {{TARS_CURRENT_USER_ID}} ';

    const stored = toolDraftToStored(draft) as typeof storedTool;
    expect(stored.parameters[0]).not.toHaveProperty('value');
    expect(stored.request_body.properties[0].value).toBe('{{TARS_CURRENT_USER_ID}}');
  });
});

describe('custom_api tool definitions', () => {
  const tool = (overrides: Record<string, unknown>) => toToolDraft({ ...storedTool, ...overrides });

  it('keeps schema details and unknown keys the editor does not show', () => {
    const stored = {
      ...storedTool,
      timeout_hint: 5,
      parameters: [
        {
          name: 'state',
          in: 'query',
          required: false,
          schema: { type: 'string', enum: ['open', 'closed'], default: 'open' },
          example: 'open',
        },
      ],
    };
    expect(toolDraftToStored(toToolDraft(stored))).toEqual(stored);
  });

  it('drops schema details once the type changes, since they described the old type', () => {
    const draft = toToolDraft({
      ...storedTool,
      parameters: [{ name: 'state', in: 'query', schema: { type: 'string', enum: ['a'] } }],
    });
    draft.parameters[0].type = 'integer';
    const stored = toolDraftToStored(draft) as { parameters: Array<{ schema: unknown }> };
    expect(stored.parameters[0].schema).toEqual({ type: 'integer' });
  });

  it('keeps schema details of a parameter stored without a type', () => {
    const draft = tool({
      parameters: [{ name: 'state', in: 'query', schema: { enum: ['open', 'closed'] } }],
    });
    const stored = toolDraftToStored(draft) as { parameters: Array<{ schema: unknown }> };
    expect(stored.parameters[0].schema).toEqual({ enum: ['open', 'closed'], type: 'string' });
  });

  it('stores a path parameter as required', () => {
    const draft = tool({
      path: '/tickets/{id}',
      parameters: [{ name: 'id', in: 'path', required: false, schema: { type: 'string' } }],
    });
    const stored = toolDraftToStored(draft) as { parameters: Array<{ required: boolean }> };
    expect(stored.parameters[0].required).toBe(true);
  });

  it.each([
    [
      'a parameter without a name',
      { parameters: [{ name: ' ', in: 'query' }] },
      { key: 'com_ui_tars_mcp_param_name_required' },
    ],
    [
      'a parameter repeated in one location',
      {
        parameters: [
          { name: 'q', in: 'query' },
          { name: 'q', in: 'query' },
        ],
      },
      { key: 'com_ui_tars_mcp_param_name_duplicate', name: 'q' },
    ],
    [
      'a path placeholder with no path parameter',
      { path: '/tickets/{id}', parameters: [{ name: 'id', in: 'query' }] },
      { key: 'com_ui_tars_mcp_tool_path_param_missing', name: 'id' },
    ],
    [
      'a body field without a name',
      { request_body: { properties: [{ name: '' }] } },
      { key: 'com_ui_tars_mcp_body_property_name_required' },
    ],
  ])('refuses %s, naming the field', (_label, overrides, expected) => {
    expect(validateToolDraft(tool(overrides), new Set())).toEqual(expected);
  });

  it('accepts the same name in different locations and a declared path parameter', () => {
    const draft = tool({
      path: '/tickets/{id}',
      parameters: [
        { name: 'id', in: 'path' },
        { name: 'id', in: 'query' },
      ],
    });
    expect(validateToolDraft(draft, new Set())).toBeNull();
  });
});

describe('custom_api file fields', () => {
  const upload = (property: Record<string, unknown> = {}, body: Record<string, unknown> = {}) =>
    toToolDraft({
      ...storedTool,
      request_body: {
        content_type: 'multipart/form-data',
        properties: [{ name: 'file', type: 'file', required: true, ...property }],
        ...body,
      },
    });

  it('stores a field of type file as pwc_tars reads it', () => {
    const draft = upload();

    expect(validateToolDraft(draft, new Set())).toBeNull();
    expect(toolDraftToStored(draft).request_body).toEqual({
      content_type: 'multipart/form-data',
      properties: [{ name: 'file', type: 'file', required: true }],
    });
  });

  it('refuses what pwc_tars would: a fixed value, or a wrap key around form files', () => {
    expect(validateToolDraft(upload({ value: 'x' }), new Set())).toEqual({
      key: 'com_ui_tars_mcp_body_property_file_value',
      name: 'file',
    });
    expect(validateToolDraft(upload({}, { wrap: 'issue' }), new Set())).toEqual({
      key: 'com_ui_tars_mcp_body_property_file_wrap',
      name: 'multipart/form-data',
    });
    expect(
      validateToolDraft(
        upload({}, { wrap: 'issue', content_type: 'application/x-www-form-urlencoded' }),
        new Set(),
      ),
    ).toEqual({
      key: 'com_ui_tars_mcp_body_property_file_wrap',
      name: 'application/x-www-form-urlencoded',
    });
    expect(
      validateToolDraft(upload({}, { wrap: 'issue', content_type: 'application/json' }), new Set()),
    ).toBeNull();
  });
});
