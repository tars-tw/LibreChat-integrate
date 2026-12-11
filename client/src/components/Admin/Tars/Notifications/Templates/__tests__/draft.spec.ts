import type {
  TTarsNotificationVariable,
  TTarsNotificationTemplateContent,
} from 'librechat-data-provider';
import {
  toDraft,
  moveFact,
  toContent,
  textVariables,
  insertVariable,
  listPlaceholders,
} from '../draft';

const system: TTarsNotificationTemplateContent = {
  subject: '[TARS] {{ status_label }}',
  title: 'AD 同步完成',
  summary: '{{ server_name }}',
  facts: [
    { label: '伺服器', value: '{{ server_name }}' },
    { label: '新增', value: '{{ created }}', hidden: true },
  ],
  message: { label: '訊息', value: '{{ error }}' },
  lists: [{ label: '略過的使用者', items: 'skipped_users' }],
  action: { label: '查看', url: '{{ link }}' },
  footer: '系統頁尾',
};

const variable = (key: string, sample: TTarsNotificationVariable['sample']) =>
  ({ key, label: key, sample }) as TTarsNotificationVariable;

describe('toDraft / toContent', () => {
  it('round-trips a template, keeping hidden flags', () => {
    const draft = toDraft(system);
    expect(draft.facts.map((fact) => fact.hidden)).toEqual([false, true]);
    expect(toContent(draft, system)).toEqual(system);
  });

  it('takes the link, list source and footer from the template, not the draft', () => {
    const draft = toDraft(system);
    draft.action = { label: '開啟', hidden: true };
    draft.lists[0] = { ...draft.lists[0], label: '未匯入', hidden: true };
    const content = toContent(draft, { ...system, footer: '新頁尾' });
    expect(content.action).toEqual({ label: '開啟', url: '{{ link }}', hidden: true });
    expect(content.lists).toEqual([{ label: '未匯入', items: 'skipped_users', hidden: true }]);
    expect(content.footer).toBe('新頁尾');
  });

  it('leaves out a button the template does not have', () => {
    const { action: _action, ...noAction } = system;
    expect(toContent(toDraft(noAction), noAction).action).toBeUndefined();
  });

  it('reads a single legacy list', () => {
    const { lists: _lists, ...rest } = system;
    const legacy = { ...rest, list: { label: '失敗', items: 'failed_files' } };
    expect(toDraft(legacy).lists).toEqual([
      { label: '失敗', items: 'failed_files', hidden: false },
    ]);
  });
});

describe('moveFact', () => {
  const facts = toDraft(system).facts;

  it('swaps a fact with its neighbour', () => {
    expect(moveFact(facts, 0, 1).map((fact) => fact.label)).toEqual(['新增', '伺服器']);
  });

  it('keeps the order when the move would leave the list', () => {
    expect(moveFact(facts, 0, -1)).toBe(facts);
    expect(moveFact(facts, 1, 1)).toBe(facts);
  });
});

describe('insertVariable', () => {
  it('inserts at the caret', () => {
    expect(insertVariable('ab', 'x', 1, 1)).toEqual({ text: 'a{{ x }}b', caret: 8 });
  });

  it('replaces a selection', () => {
    expect(insertVariable('abcd', 'x', 1, 3)).toEqual({ text: 'a{{ x }}d', caret: 8 });
  });

  it('appends when the field was never focused', () => {
    expect(insertVariable('ab', 'x', null, null)).toEqual({ text: 'ab{{ x }}', caret: 9 });
  });
});

describe('variables', () => {
  const variables = [
    variable('server_name', 'AD-01'),
    variable('created', '3'),
    variable('skipped_users', []),
    variable('failed_files', ['a.pdf']),
  ];

  it('offers only text variables for sentences', () => {
    expect(textVariables(variables).map((item) => item.key)).toEqual(['server_name', 'created']);
  });

  it('fills empty list samples so the preview shows the list', () => {
    expect(listPlaceholders(variables, (index) => `項目 ${index}`)).toEqual({
      skipped_users: ['項目 1', '項目 2'],
    });
  });
});
