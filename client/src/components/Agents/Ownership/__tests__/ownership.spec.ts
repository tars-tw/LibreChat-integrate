import { compareAgentNames, sortByOwnership } from '../ownership';

describe('compareAgentNames', () => {
  it('lists non-Han names first, then Han names by stroke count', () => {
    const names = [
      '費用報支',
      'MKT01 全區助手',
      '外包加工審核',
      'discard費用報支',
      '會計審核（測試）',
      '財務附件調閱',
      'MCP TEST',
      '詢問使用者功能測試',
      '外包加工',
    ];

    expect([...names].sort(compareAgentNames)).toEqual([
      'discard費用報支',
      'MCP TEST',
      'MKT01 全區助手',
      '外包加工',
      '外包加工審核',
      '財務附件調閱',
      '費用報支',
      '會計審核（測試）',
      '詢問使用者功能測試',
    ]);
  });

  it('orders by stroke count where the browser locale would not', () => {
    const names = ['簡報幕僚', '新簡報幕僚', '測試用', '庫存驗證'];

    expect([...names].sort(compareAgentNames)).toEqual([
      '庫存驗證',
      '測試用',
      '新簡報幕僚',
      '簡報幕僚',
    ]);
  });
});

describe('sortByOwnership', () => {
  it('keeps the kinds in order and sorts each by name', () => {
    const agents = [
      { name: '測試用', kind: 'shared' as const },
      { name: '簡報幕僚', kind: 'mine' as const },
      { name: 'RAG 助手', kind: 'shared' as const },
      { name: '庫存驗證', kind: 'mine' as const },
    ];

    const sorted = sortByOwnership(
      agents,
      (agent) => agent.kind,
      (agent) => agent.name,
    );

    expect(sorted.map((agent) => agent.name)).toEqual([
      '庫存驗證',
      '簡報幕僚',
      'RAG 助手',
      '測試用',
    ]);
  });
});
