import type {
  TTarsDesignerCase,
  TTarsScenarioGap,
  TTarsScenarioSpec,
  TTarsCapabilityNote,
  TTarsDesignerReport,
  TTarsScenarioGapKind,
  TTarsScenarioVerdict,
} from 'librechat-data-provider';

const VERDICTS: Record<TTarsScenarioVerdict, string> = {
  ready: '做得出來（測試案例全數通過）',
  unverified: '未發現缺口，尚未驗證',
  failed: '驗證未通過',
  missing_prerequisite: '缺前提（由客戶端管理員補齊）',
  missing_feature: '缺功能（需要工程師）',
  needs_review: '需工程師確認（平台做不做得到尚未確定）',
};

const GAP_KINDS: Record<TTarsScenarioGapKind, string> = {
  data: '資料缺',
  permission: '權限缺',
  environment: '環境缺',
  manual_setup: '需人工設定',
  feature: '功能缺',
  unknown: '待確認',
};

const CUSTOMER = '客戶端管理員';

/** Who a gap of each kind goes to. */
const OWNERS: Record<TTarsScenarioGapKind, string> = {
  data: CUSTOMER,
  permission: CUSTOMER,
  environment: CUSTOMER,
  manual_setup: CUSTOMER,
  feature: '工程團隊（新增功能）',
  unknown: '工程師（確認平台做不做得到）',
};

const STATUSES: Record<TTarsDesignerCase['status'], string> = {
  passed: '通過',
  failed: '未通過',
  error: '執行錯誤',
  timeout: '逾時',
};

export const describeVerdict = (verdict: TTarsScenarioVerdict): string => VERDICTS[verdict];

const describeGap = (gap: TTarsScenarioGap): string =>
  `- 【${GAP_KINDS[gap.kind]}】${gap.summary}\n  證據：${gap.evidence}`;

/** A gap for whoever it is filed with: who owns it, and where its note was established. */
const fileGap =
  (notes: readonly TTarsCapabilityNote[]) =>
  (gap: TTarsScenarioGap): string => {
    const note = gap.note ? notes.find((entry) => entry.id === gap.note) : undefined;
    return [
      describeGap(gap),
      `  交給：${OWNERS[gap.kind]}`,
      note ? `  依據：能力說明 ${note.id}${note.source ? `（${note.source}）` : ''}` : '',
      note?.action ? `  做法：${note.action}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

const describeCase = (entry: TTarsDesignerCase, index: number): string => {
  const failed = entry.checks.filter((check) => !check.ok);
  return [
    `## 案例 ${index + 1}：${STATUSES[entry.status]}（${Math.round(entry.durationMs / 1000)} 秒）`,
    `問題：${entry.question}`,
    entry.error ? `錯誤：${entry.error}` : '',
    entry.tools.length > 0 ? `呼叫的工具：${entry.tools.join('、')}` : '沒有呼叫工具',
    entry.sources.length > 0 ? `檢索來源：${entry.sources.join('、')}` : '',
    ...failed.map((check) => `未通過：${check.label}${check.detail ? `（${check.detail}）` : ''}`),
    entry.answer ? `答案：${entry.answer}` : '',
  ]
    .filter(Boolean)
    .join('\n');
};

/** The verification as the model reads it: every case, with what failed and the answer given. */
export function formatDesignerReport(report: TTarsDesignerReport): string {
  const skipped = report.total - report.cases.length;
  return [
    `# 驗證結果：${report.passed} / ${report.total} 通過，判定「${describeVerdict(report.verdict)}」`,
    skipped > 0 ? `有 ${skipped} 個案例沒有執行（前一個案例遇到重試也無法解決的錯誤）。` : '',
    ...report.cases.map(describeCase),
    report.gaps.length > 0 ? `# 缺口\n${report.gaps.map(describeGap).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A gap report someone can file as it stands: the scenario, the evidence and what was delivered. */
export function formatGapReport(
  spec: TTarsScenarioSpec,
  notes: readonly TTarsCapabilityNote[],
  report?: TTarsDesignerReport,
): string {
  const gaps = report?.gaps ?? spec.gaps;
  const failed = (report?.cases ?? []).filter((entry) => entry.status !== 'passed');
  return [
    `# ${spec.title}`,
    `## 情境\n${spec.request}`,
    `## 設計師的理解\n${spec.understanding}`,
    `## 缺口\n${gaps.length > 0 ? gaps.map(fileGap(notes)).join('\n') : '（無）'}`,
    report
      ? `## 已驗證\n${report.passed} / ${report.total} 個測試案例通過（agent：${report.agentName}）`
      : '',
    failed.length > 0
      ? `## 未通過的案例\n${failed.map((entry) => `- ${entry.question}（${STATUSES[entry.status]}）`).join('\n')}`
      : '',
    `## 重現方式\n${spec.tests.map((test, index) => `${index + 1}. ${test.question}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
