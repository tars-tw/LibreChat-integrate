import type { TTarsScenarioTest } from 'librechat-data-provider';
import type { DesignerRun } from './types';
import { checkDesignerRun, normalizeAnswer } from './verify';

const test = (overrides: Partial<TTarsScenarioTest>): TTarsScenarioTest => ({
  question: 'q',
  must_contain: [],
  must_not_contain: [],
  must_cite: [],
  must_call: [],
  ...overrides,
});

const run = (overrides: Partial<DesignerRun>): DesignerRun => ({
  ok: true,
  text: '',
  toolCalls: [],
  sources: [],
  ...overrides,
});

const failed = (checks: ReturnType<typeof checkDesignerRun>) =>
  checks.filter((check) => !check.ok).map((check) => check.label);

describe('checkDesignerRun', () => {
  it('reads a figure through digit grouping, spacing and markdown emphasis', () => {
    const checks = checkDesignerRun(
      test({ must_contain: ['87280000', '7個工作日'] }),
      run({ text: '逾期總金額 **87,280,000** 元，須於 7 個工作日內完成。' }),
      false,
    );
    expect(failed(checks)).toEqual([]);
  });

  it('fails a case whose answer leaves a required figure out', () => {
    const checks = checkDesignerRun(
      test({ must_contain: ['54000'] }),
      run({ text: '約五萬多' }),
      false,
    );
    expect(failed(checks)).toEqual(['答案包含「54000」']);
  });

  it('compares a figure by value, so it is not found inside a longer number', () => {
    const expects19 = test({ must_contain: ['19'] });
    const answers = (text: string) => failed(checkDesignerRun(expects19, run({ text }), false));

    expect(answers('目前共有 **19 筆** 逾期訂單')).toEqual([]);
    expect(answers('共 19.0 筆')).toEqual([]);
    expect(answers('2019 年起共有 119 筆，佔 19.5%')).toEqual(['答案包含「19」']);
    expect(answers('第 1, 9 兩筆')).toEqual(['答案包含「19」']);
    expect(answers('沒有逾期訂單')).toEqual(['答案包含「19」']);
  });

  it('reads a grouped figure and a plain one as the same number, in either direction', () => {
    const text = '逾期總金額 87,280,000 元，共 1234 筆';
    expect(
      failed(checkDesignerRun(test({ must_contain: ['87280000', '1,234'] }), run({ text }), false)),
    ).toEqual([]);
    expect(
      failed(checkDesignerRun(test({ must_contain: ['7280000'] }), run({ text }), false)),
    ).toEqual(['答案包含「7280000」']);
  });

  it('says which numbers the answer gave when the expected one is missing', () => {
    const [check] = checkDesignerRun(
      test({ must_contain: ['19'] }),
      run({ text: '共有 18 筆，金額 2,150,000 元' }),
      false,
    );
    expect(check).toEqual({
      label: '答案包含「19」',
      ok: false,
      detail: '答案中的數值：18、2150000',
    });
  });

  it('holds a figure the answer must not give to the same comparison', () => {
    const forbids = test({ must_not_contain: ['0'] });
    expect(failed(checkDesignerRun(forbids, run({ text: '共有 10 筆' }), false))).toEqual([]);
    expect(failed(checkDesignerRun(forbids, run({ text: '共有 0 筆' }), false))).toEqual([
      '答案不含「0」',
    ]);
  });

  it('still looks for a figure with a unit as text', () => {
    const checks = checkDesignerRun(
      test({ must_contain: ['7個工作日', '81%'] }),
      run({ text: '須於 7 個工作日內完成，進度 81%' }),
      false,
    );
    expect(failed(checks)).toEqual([]);
  });

  it('knows a tool by its own name as well as by the key its server gives it', () => {
    const calls = [{ name: 'list_files_flow_mcp_workflow_4b3a7669', args: '{}', output: '' }];
    const named = (name: string) =>
      failed(checkDesignerRun(test({ must_call: [name] }), run({ toolCalls: calls }), true));

    expect(named('list_files_flow')).toEqual([]);
    expect(named('list_files_flow_mcp_workflow_4b3a7669')).toEqual([]);
    expect(named('list_files')).toEqual(['呼叫 list_files']);
  });

  it('fails a case that retrieved another file than the one it must cite', () => {
    const checks = checkDesignerRun(
      test({ must_cite: ['招募核薪管理辦法'] }),
      run({ sources: ['星辰科技（中国厂区）招聘办法.docx'] }),
      false,
    );
    expect(failed(checks)).toEqual(['檢索到「招募核薪管理辦法」']);
    expect(checks[0].detail).toContain('星辰科技');
  });

  it('expects a tool call of an agent that has tools, unless the case names its own', () => {
    expect(failed(checkDesignerRun(test({}), run({ text: 'a' }), true))).toEqual(['有呼叫工具']);
    expect(failed(checkDesignerRun(test({}), run({ text: 'a' }), false))).toEqual([]);
    const named = checkDesignerRun(
      test({ must_call: ['tars_sql_query'] }),
      run({ toolCalls: [{ name: 'tars_sql_schema', args: '{}', output: '' }] }),
      true,
    );
    expect(failed(named)).toEqual(['呼叫 tars_sql_query']);
  });

  it('fails a case whose answer says what it must not', () => {
    const checks = checkDesignerRun(
      test({ must_not_contain: ['未收錄'] }),
      run({ text: '臺灣廠區的規定目前知識庫中未收錄。' }),
      false,
    );
    expect(failed(checks)).toEqual(['答案不含「未收錄」']);
  });
});

describe('normalizeAnswer', () => {
  it('keeps what an answer says and drops how it is laid out', () => {
    expect(normalizeAnswer('**289,810,000** 元\n`SUM`')).toBe('289810000元SUM');
  });
});
