import type {
  TTarsCapabilityNote,
  TTarsCapabilityNoteKind,
  TTarsScenarioDesignerConfig,
} from 'librechat-data-provider';

/**
 * What the platform can and cannot do, as far as someone reading the code has established. The
 * chat model judges a scenario against these instead of against the code, which it never sees.
 *
 * Review this list with every release: a statement here is taken as fact, and an `unsupported`
 * one is the only thing that lets the designer tell a customer the platform lacks a feature.
 * Whatever the list does not cover is reported as `unknown` and goes to an engineer, so a
 * missing note costs a question while a wrong note costs a wrong answer. Leave out what was not
 * checked.
 */
export const TARS_CAPABILITY_NOTES: TTarsCapabilityNote[] = [
  {
    id: 'agent-knowledge-search',
    kind: 'supported',
    statement: 'agent 可以檢索指定的知識庫並回答，檢索結果帶來源檔名（switch rag_agent）。',
  },
  {
    id: 'agent-sql',
    kind: 'supported',
    statement:
      'agent 可以用自然語言查詢知識庫綁定的資料庫，只能執行唯讀的 SELECT（switch sql_agent）。',
  },
  {
    id: 'agent-chart-file',
    kind: 'supported',
    statement:
      'agent 可以產生圖表（PNG）與檔案（PDF、Word、Excel、PPT），資料可來自它選的資料庫（switch chart_agent、file_agent）。',
  },
  {
    id: 'agent-existing-tools',
    kind: 'supported',
    statement:
      'agent 可以掛上目錄「既有工具」列出的 MCP 工具與已發布的 Workflow 流程（agent.tools 填工具鍵）。',
  },
  {
    id: 'upload-spreadsheet',
    kind: 'supported',
    statement:
      '使用者在對話中上傳 csv、xlsx、xls 時，系統會自動掛上資料查詢工具，agent 不需要任何開關。',
  },
  {
    id: 'upload-document',
    kind: 'supported',
    statement:
      '使用者上傳的其他文件（PDF、Office 等）會轉成文字交給模型；超過模型可讀長度的檔案只會帶入一部分。',
  },
  {
    id: 'workflow-outlook',
    kind: 'manual',
    statement:
      '目錄的 Workflow 元件若列有 microsoft 類別，流程就能透過 Microsoft 365 寄送 Outlook 郵件。此路徑尚未在本平台實測寄送。',
    action: '先在 Workflow 建立 Microsoft 連線，再於流程中放入寄信元件。',
    source: 'langflow bundle lfx-microsoft；未實測',
  },
  {
    id: 'mcp-server',
    kind: 'manual',
    statement:
      '外部系統的 API 以 MCP 伺服器接入（匯入 OpenAPI、自訂 API、或外部 MCP 伺服器），指派後使用者要在「我的工具」開啟，才會出現在目錄的「既有工具」。',
    action: '由管理員在 MCP 設定頁建立伺服器並指派給使用者或群組。',
  },
  {
    id: 'kb-chat-permission',
    kind: 'manual',
    statement:
      '知識庫要列在使用者的「聊天使用」名單上才用得到，管理權限不等於聊天使用權限，管理員也不例外。',
    action: '由管理員或該知識庫的管理者，在知識庫設定的「聊天使用」分頁加入使用者或群組。',
  },
  {
    id: 'kb-content',
    kind: 'manual',
    statement: '知識庫缺少的文件或資料表，要先匯入或綁定才查得到。',
    action: '由該知識庫的管理者在知識庫清單匯入文件，或綁定資料庫。',
  },
  {
    id: 'sql-one-database',
    kind: 'limit',
    statement: '一個 agent 的資料庫查詢只能選一個資料庫，無法跨資料庫查詢。',
  },
  {
    id: 'retrieval-chunk',
    kind: 'limit',
    statement:
      '檢索以切塊為單位。埋在很長切塊中的條文，可能換任何問法都檢索不到，修改 agent 的指示無法解決。',
    action: '由該知識庫的管理者調整切塊設定後重新匯入文件。',
    source: '2026-12-28 人資情境：條文位於 927 字切塊的尾端，多種查詢皆未命中',
  },
  {
    id: 'verify-no-attachments',
    kind: 'limit',
    statement:
      '驗證執行帶不了對話中上傳的檔案，所以需要上傳檔案的測試案例無法自動驗證，要請使用者自己用一份檔案試。',
  },
  {
    id: 'agent-share',
    kind: 'limit',
    statement:
      'agent 分享給其他人時，對方也必須有它用到的知識庫的聊天使用權限與 MCP 工具指派，否則分享會被拒絕。',
    action: '分享前先由管理員補齊對方的知識庫聊天名單與工具指派。',
  },
];

/**
 * What holds where the designer builds flows itself (`flows.enabled`). That switch is only turned
 * on against a Langflow that has the builder routes, and the same Langflow runs a triggered flow
 * as its owner, so the two facts ship together.
 */
export const TARS_FLOW_BUILDING_NOTES: TTarsCapabilityNote[] = [
  {
    id: 'workflow-build',
    kind: 'supported',
    statement:
      '情境設計師可以用目錄列出的 Workflow 元件建立流程（spec.flows），有 tool_name 的流程會發布成工具並掛到 agent。固定步驟、分支、迴圈、呼叫多個系統的需求由流程承擔。寫流程前要先用 workflow_component 探測每個元件。',
  },
  {
    id: 'workflow-schedule',
    kind: 'manual',
    statement:
      '流程可以用排程觸發元件定時執行。情境設計師會建立含排程的流程，但不會替使用者啟用排程。',
    action: '由使用者本人在 Workflow 頁面開啟該流程的排程。',
    source: 'langflow lfx/components/triggers/schedule_trigger.py；2026-12-28 實測準時觸發',
  },
  {
    id: 'designer-scope',
    kind: 'limit',
    statement:
      '情境設計師會建立 agent 與 Workflow 流程，不會建立或修改 MCP 伺服器與知識庫，不會啟用排程，也不會替使用者登入外部連線。',
  },
  {
    id: 'flow-chat-input',
    kind: 'limit',
    statement:
      '要當成工具給 agent 呼叫的流程，Chat Input 的 message 必須接到下一個元件，流程最後要接到 Chat Output。Chat Input 沒有接到任何元件時，流程被呼叫不會執行，回傳空結果。',
    source: '2026-12-29 實測：未接線的流程回傳空的 outputs，接線後正常',
  },
  {
    id: 'flow-dynamic-fields',
    kind: 'limit',
    statement:
      '有些元件的欄位要先設定另一個欄位才會出現（例如 TARS Tool 選定 tool_name 後才有 arg__ 開頭的參數欄位），workflow_component 探測查不到這些欄位的名稱。',
    action: '需要接線或設定這類欄位時，向使用者確認欄位名稱；確認不了就列為 unknown 缺口。',
    source: 'pwc_tars infra/langflow/components/tars/langflow_tars_tool.py update_build_config',
  },
  {
    id: 'workflow-needs-account',
    kind: 'manual',
    statement: '使用者要開過一次 Workflow 頁面，才有可以建立流程的工作區。',
    action: '請使用者先打開一次 Workflow 頁面，再重新確認提案。',
  },
  {
    id: 'schedule-owner-identity',
    kind: 'limit',
    statement:
      '排程觸發的流程以流程擁有者的身分取用知識庫與資料庫，所以只查得到擁有者自己能用的資料，擁有者的帳號停用後就取不到。',
    source: 'langflow services/tars/identity.py apply_trigger_owner；2026-12-29 實測',
  },
  {
    id: 'schedule-shared-identity',
    kind: 'unsupported',
    statement:
      '由共用帳號擁有的共用專案流程，在排程執行時沒有使用者身分，取用知識庫或資料庫會被拒絕。所以「共用專案裡定時查資料」目前做不到。',
    source: 'langflow services/tars/identity.py：沒有連結 pwc_tars 使用者的帳號不會取得身分',
  },
];

/** What holds where every flow is built by hand, on a Langflow that predates the builder routes. */
export const TARS_MANUAL_FLOW_NOTES: TTarsCapabilityNote[] = [
  {
    id: 'workflow-build',
    kind: 'manual',
    statement:
      '固定步驟、分支、迴圈、呼叫多個系統的流程由 Workflow 承擔；發布後的流程會出現在目錄的「既有工具」，可掛到 agent。',
    action: '由會使用 Workflow 的人在 Workflow 頁面建立並發布流程。',
  },
  {
    id: 'workflow-schedule',
    kind: 'manual',
    statement: 'Workflow 可以用排程觸發元件（Schedule Trigger）定時執行流程。',
    action: '在 Workflow 頁面建立流程、放入排程觸發元件並啟用。',
    source: 'langflow lfx/components/triggers/schedule_trigger.py；2026-12-28 實測準時觸發',
  },
  {
    id: 'designer-scope',
    kind: 'limit',
    statement: '情境設計師只會建立與修改 agent，不會建立或修改 Workflow、MCP 伺服器與知識庫。',
  },
  {
    id: 'schedule-identity',
    kind: 'unsupported',
    statement:
      '排程觸發的 Workflow 執行沒有 TARS 使用者身分，流程中取用知識庫或資料庫的 TARS 元件會被拒絕。所以「定時查詢知識庫或資料庫再送出結果」目前做不到。',
    source:
      'langflow services/triggers/dispatcher.py build_submit_request 不帶身分；2026-12-29 實測：排程執行回「缺少使用者身分」',
  },
];

/**
 * The notes of this deployment: the shipped ones for what it can do, with the deployment's own
 * on top. A deployment's note replaces a shipped one by id.
 */
export function resolveCapabilityNotes(
  config: Pick<TTarsScenarioDesignerConfig, 'notes' | 'flows'>,
): TTarsCapabilityNote[] {
  const shipped = [
    ...TARS_CAPABILITY_NOTES,
    ...(config.flows.enabled ? TARS_FLOW_BUILDING_NOTES : TARS_MANUAL_FLOW_NOTES),
  ];
  const own = new Map(config.notes.map((note) => [note.id, note]));
  const shippedIds = new Set(shipped.map((note) => note.id));
  return [
    ...shipped.map((note) => own.get(note.id) ?? note),
    ...config.notes.filter((note) => !shippedIds.has(note.id)),
  ];
}

const SECTIONS: [TTarsCapabilityNoteKind, string][] = [
  ['supported', '平台做得到，情境設計師會直接建立'],
  ['manual', '平台做得到，但要有人手動設定（列為 manual_setup 缺口，寫明由誰做什麼）'],
  ['limit', '限制（設計時避開；避不開就據此列出缺口）'],
  ['unsupported', '平台目前做不到（列為 feature 缺口，note 填這裡的 id）'],
];

const describeNote = (note: TTarsCapabilityNote): string =>
  `- [${note.id}] ${note.statement}${note.action ? ` 做法：${note.action}` : ''}`;

/** The notes as the model reads them, grouped by what each lets it conclude. */
export function formatCapabilityNotes(notes: TTarsCapabilityNote[]): string {
  const sections = SECTIONS.flatMap(([kind, title]) => {
    const listed = notes.filter((note) => note.kind === kind);
    return listed.length > 0 ? [`## ${title}\n${listed.map(describeNote).join('\n')}`] : [];
  });
  return [
    '# 能力說明（隨版本出貨、經工程師確認過的事實）',
    ...sections,
    '## 以上都沒提到的需求',
    '目錄也查不到時，列為 unknown 缺口（需工程師確認），寫明你查過什麼。不要猜它做得到或做不到。',
  ].join('\n\n');
}
