import {
  detectVariables,
  fillPromptFields,
  parsePromptVariable,
  extractPromptFields,
  getPromptMutationErrorKey,
} from '../prompts';

const axiosError = (status: number, code?: string) => ({
  isAxiosError: true,
  response: { status, data: code ? { code } : {} },
});

describe('getPromptMutationErrorKey', () => {
  it('maps a read_only response code to the externally-managed message', () => {
    expect(
      getPromptMutationErrorKey(axiosError(403, 'read_only'), 'com_ui_prompt_update_error'),
    ).toBe('com_ui_prompt_read_only_error');
  });

  it('falls back to the caller message when the response carries a different code', () => {
    expect(
      getPromptMutationErrorKey(axiosError(400, 'invalid_request'), 'com_ui_prompt_update_error'),
    ).toBe('com_ui_prompt_update_error');
  });

  it('falls back to the caller message when the response carries no code', () => {
    expect(getPromptMutationErrorKey(axiosError(500), 'com_ui_prompt_delete_error')).toBe(
      'com_ui_prompt_delete_error',
    );
  });

  it('falls back to the caller message for a non-axios error', () => {
    expect(getPromptMutationErrorKey(new Error('network down'), 'com_ui_prompt_update_error')).toBe(
      'com_ui_prompt_update_error',
    );
  });
});

describe('prompt variables', () => {
  const text =
    '收件人：{{收件對象}} 語氣：{{語氣:正式| 輕鬆 }} 日期：{{current_date}} 使用者：{{ Current_User }} 再次：{{收件對象}}';

  it('leaves special variables out of the fields, whatever their case or spacing', () => {
    expect(extractPromptFields(text).map(({ name, kind }) => [name, kind])).toEqual([
      ['收件對象', 'text'],
      ['語氣', 'select'],
    ]);
  });

  it('parses options, trimmed, and keeps the written token for replacement', () => {
    expect(parsePromptVariable('語氣:正式| 輕鬆 ')).toEqual({
      token: '{{語氣:正式| 輕鬆 }}',
      name: '語氣',
      kind: 'select',
      options: ['正式', '輕鬆'],
    });
    expect(parsePromptVariable('時間:10:30').kind).toBe('text');
    expect(parsePromptVariable(' iso_datetime ')).toMatchObject({
      name: 'iso_datetime',
      kind: 'special',
    });
  });

  it('does not take an Object prototype key for a special variable', () => {
    expect(parsePromptVariable('constructor').kind).toBe('text');
    expect(detectVariables('{{constructor}}')).toBe(true);
  });

  it('fills every occurrence literally and removes a field left empty', () => {
    const fields = extractPromptFields(text);
    expect(
      fillPromptFields(text, [
        { token: fields[0].token, value: '$& 王小明' },
        { token: fields[1].token, value: '' },
      ]),
    ).toBe(
      '收件人：$& 王小明 語氣： 日期：{{current_date}} 使用者：{{ Current_User }} 再次：$& 王小明',
    );
  });

  it('detects only variables the user fills in', () => {
    expect(detectVariables('日期：{{current_date}} {{ CURRENT_DATETIME }}')).toBe(false);
    expect(detectVariables('{{ }} {{}}')).toBe(false);
    expect(detectVariables(text)).toBe(true);
  });
});
