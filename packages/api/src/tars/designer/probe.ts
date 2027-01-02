import type { TTarsDesignerProbeResult, TTarsDesignerProbeKind } from 'librechat-data-provider';
import type { DesignerComponent, DesignerComponentDescription, DesignerContext } from './types';
import type { TarsBuiltinToolResult } from '~/tars/tools/client';
import type { DesignerCatalog } from './catalog';
import { TarsRequestError } from '~/tars/client';
import { WorkflowBuildError } from './workflow';

export interface DesignerProbe {
  kind: TTarsDesignerProbeKind;
  /** The knowledge base of every kind but `workflow_component`. */
  knowledge_base_id?: string;
  /** A Workflow component, by the name the catalog lists or by its type, for `workflow_component`. */
  component?: string;
  /** The search question of a `knowledge_search`. */
  query?: string;
  /** The single SELECT of a `sql_query`. */
  sql?: string;
}

export interface DesignerProbeOutcome extends TTarsDesignerProbeResult {
  /** The tool's own output, clipped; the model reads it, the card does not carry it. */
  excerpt: string;
}

const EXCERPT_CHARS = 1500;

const inputsOf = (probe: DesignerProbe): Record<string, string> | undefined => {
  if (probe.kind === 'knowledge_search') {
    return probe.query ? { query: probe.query } : undefined;
  }
  if (probe.kind === 'sql_query') {
    return probe.sql ? { sql: probe.sql } : undefined;
  }
  return {};
};

const contextOf = (kind: TTarsDesignerProbeKind, baseId: string): Record<string, string> =>
  kind === 'knowledge_search' ? { knowledge_base_ids: baseId } : { knowledge_base_id: baseId };

const sourcesOf = (result: TarsBuiltinToolResult): string[] => [
  ...new Set(
    (result.sources ?? []).flatMap((source) => (source.filename ? [source.filename] : [])),
  ),
];

const refusal = (error: unknown): string =>
  error instanceof TarsRequestError
    ? `pwc_tars 拒絕（${error.status}）：${error.serverMessage ?? error.message}`
    : `探測失敗：${error instanceof Error ? error.message : String(error)}`;

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The component a probe names: by its type exactly, else by the name the catalog shows. */
const findComponent = (
  wanted: string,
  components: DesignerComponent[] | undefined,
): DesignerComponent | undefined =>
  components?.find((entry) => entry.type === wanted.trim()) ??
  components?.find((entry) => sameName(entry.name, wanted));

const ports = (entries: { name: string; types?: string[] }[] | undefined): string =>
  (entries ?? [])
    .map((entry) => `${entry.name}（${(entry.types ?? []).join(' | ')}）`)
    .join('、') || '（無）';

const fields = (description: DesignerComponentDescription): string =>
  (description.fields ?? [])
    .map((field) => {
      const options = field.options?.length ? `：${field.options.slice(0, 12).join(' / ')}` : '';
      return `${field.name}${field.type ? `（${field.type}）` : ''}${options}`;
    })
    .join('、') || '（無）';

/** A component as a flow spec has to write it. */
const describeComponent = (description: DesignerComponentDescription, type: string): string =>
  [
    `規格中的型別（nodes 要寫這個）：${type}`,
    description.description ? `說明：${description.description}` : '',
    `輸出（edges 左邊）：${ports(description.outputs)}`,
    `可接線的輸入（edges 右邊）：${ports(description.inputs)}`,
    `可設定的欄位（config）：${fields(description)}`,
    description.advanced_fields?.length
      ? `進階欄位：${description.advanced_fields.join('、')}`
      : '',
    '有些欄位在設定另一個欄位後才會出現（例如 TARS Tool 選了 tool_name 才有 arg__ 開頭的參數欄位）。',
  ]
    .filter(Boolean)
    .join('\n');

async function runComponentProbe<Req>(
  probe: DesignerProbe,
  catalog: DesignerCatalog,
  context: DesignerContext<Req>,
): Promise<DesignerProbeOutcome> {
  const wanted = probe.component ?? '';
  const shared = { kind: probe.kind, target: wanted || 'Workflow 元件' };
  if (!context.config.flows.enabled) {
    return { ...shared, ok: false, summary: '這個部署沒有開啟流程建立', excerpt: '' };
  }
  const component = findComponent(wanted, catalog.components);
  if (!component) {
    return {
      ...shared,
      ok: false,
      summary: '目錄的 Workflow 元件清單沒有這個元件，請用清單上的名稱',
      excerpt: '',
    };
  }
  try {
    const described = await context.deps.describeComponents(
      context.user.tarsId,
      [component.type],
      context.config.flows.requestTimeoutMs,
    );
    const description = described[component.type];
    if (!description || description.error) {
      return {
        ...shared,
        ok: false,
        summary: description?.error ?? 'Langflow 沒有回傳這個元件',
        excerpt: '',
      };
    }
    return {
      ...shared,
      target: component.name,
      ok: true,
      summary: component.type,
      excerpt: describeComponent(description, component.type).slice(0, EXCERPT_CHARS),
    };
  } catch (error) {
    const reason = error instanceof WorkflowBuildError ? error.message : refusal(error);
    return { ...shared, ok: false, summary: reason, excerpt: '' };
  }
}

async function runProbe<Req>(
  probe: DesignerProbe,
  catalog: DesignerCatalog,
  context: DesignerContext<Req>,
): Promise<DesignerProbeOutcome> {
  if (probe.kind === 'workflow_component') {
    return runComponentProbe(probe, catalog, context);
  }
  const baseId = probe.knowledge_base_id ?? '';
  const base = catalog.knowledgeBases.find((entry) => entry.id === baseId);
  const shared = {
    kind: probe.kind,
    target: base?.name ?? (baseId || '（未指定知識庫）'),
    query: probe.query ?? probe.sql,
  };
  if (!base) {
    return {
      ...shared,
      ok: false,
      summary: '這個知識庫不在使用者的聊天名單上（permission 前提）',
      excerpt: '',
    };
  }
  const inputs = inputsOf(probe);
  if (!inputs) {
    return { ...shared, ok: false, summary: '缺少 query 或 sql', excerpt: '' };
  }
  try {
    const result = await context.deps.runBuiltin(probe.kind, {
      inputs,
      context: contextOf(probe.kind, baseId),
      tarsUserId: context.user.tarsId,
      librechatUserId: context.user.id,
    });
    return {
      ...shared,
      ok: result.is_error !== true,
      summary: result.summary || (result.is_error ? '工具回報錯誤' : '完成'),
      sources: sourcesOf(result),
      excerpt: (result.content ?? '').slice(0, EXCERPT_CHARS),
    };
  } catch (error) {
    return { ...shared, ok: false, summary: refusal(error), excerpt: '' };
  }
}

/** Runs the probes one after another, so a slow knowledge base cannot starve the rest. */
export async function runDesignerProbes<Req>(
  probes: DesignerProbe[],
  catalog: DesignerCatalog,
  context: DesignerContext<Req>,
): Promise<DesignerProbeOutcome[]> {
  const outcomes: DesignerProbeOutcome[] = [];
  for (const probe of probes.slice(0, context.config.maxProbes)) {
    outcomes.push(await runProbe(probe, catalog, context));
  }
  return outcomes;
}

export function formatDesignerProbes(outcomes: DesignerProbeOutcome[]): string {
  return outcomes
    .map((outcome, index) =>
      [
        `## 探測 ${index + 1}：${outcome.kind} @ ${outcome.target}`,
        outcome.query ? `查詢：${outcome.query}` : '',
        `結果：${outcome.ok ? '成功' : '失敗'} — ${outcome.summary}`,
        outcome.sources?.length ? `來源：${outcome.sources.join('、')}` : '',
        outcome.excerpt,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n');
}
