import { logger } from '@librechat/data-schemas';
import type { TTarsCapabilityNote } from 'librechat-data-provider';
import type { DesignerComponent, DesignerContext, DesignerToolServer } from './types';
import type { TarsKnowledgeBase } from '~/tars/knowledge';
import { formatCapabilityNotes, resolveCapabilityNotes } from './notes';

export interface DesignerCatalog {
  knowledgeBases: TarsKnowledgeBase[];
  /** The models an agent may run on, by endpoint. */
  models: Record<string, string[]>;
  /** Existing tools the user can use; undefined when not read or when the read failed. */
  servers?: DesignerToolServer[];
  /** Workflow components of this deployment; undefined when not read or not knowable. */
  components?: DesignerComponent[];
  notes: TTarsCapabilityNote[];
  /** Whether the designer builds flows itself on this deployment. */
  flowsEnabled?: boolean;
}

export interface DesignerCatalogParts {
  /** The existing tools, which cost a round trip to every MCP server the user has. */
  tools?: boolean;
  components?: boolean;
}

const softly = async <T>(what: string, read: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await read();
  } catch (error) {
    logger.warn(
      `[tars-designer] ${what} could not be read: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
};

/**
 * What this user can build a scenario from, read fresh so a grant made a minute ago counts.
 * Knowledge bases and models decide what a spec may name, so a failure there fails the call;
 * tools and components only inform the design, so a failure there leaves them unknown.
 */
export async function loadDesignerCatalog<Req>(
  context: DesignerContext<Req>,
  parts: DesignerCatalogParts = {},
): Promise<DesignerCatalog> {
  const { deps, config } = context;
  const [knowledgeBases, models, servers, components] = await Promise.all([
    deps.listKnowledgeBases(context.user.tarsId),
    deps.listModels(context.req),
    parts.tools ? softly('existing tools', () => deps.listTools(context.req)) : undefined,
    parts.components
      ? softly('Workflow components', () => deps.listWorkflowComponents(config.componentsTtlMs))
      : undefined,
  ]);
  return {
    knowledgeBases,
    models,
    servers,
    components,
    notes: resolveCapabilityNotes(config),
    flowsEnabled: config.flows.enabled,
  };
}

export const databasesOf = (catalog: DesignerCatalog): TarsKnowledgeBase[] =>
  catalog.knowledgeBases.filter((base) => base.has_sql_database === true);

export const existingToolKeysOf = (catalog: DesignerCatalog): Set<string> =>
  new Set((catalog.servers ?? []).flatMap((server) => server.tools.map((entry) => entry.key)));

const MODELS_PER_ENDPOINT = 12;

const TOOLS_PER_SERVER = 30;

const TOOL_SERVERS = 25;

const TOOL_DESCRIPTION_CHARS = 140;

const COMPONENTS_PER_CATEGORY = 40;

const describeBase = (base: TarsKnowledgeBase): string => {
  const kinds = base.has_sql_database === true ? '文件檢索、資料庫查詢' : '文件檢索';
  const description = base.description ? ` — ${base.description}` : '';
  return `- ${base.name}（knowledge_base_id: ${base.id}；${kinds}）${description}`;
};

const describeModels = ([endpoint, names]: [string, string[]]): string => {
  const listed = names.slice(0, MODELS_PER_ENDPOINT).join(', ');
  const more = names.length > MODELS_PER_ENDPOINT ? ` …（共 ${names.length} 個）` : '';
  return `- ${endpoint}: ${listed}${more}`;
};

const clip = (text: string, chars: number): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > chars ? `${line.slice(0, chars)}…` : line;
};

const describeServer = (server: DesignerToolServer): string => {
  const kind = server.workflow ? 'Workflow 專案' : 'MCP 伺服器';
  const tools = server.tools.slice(0, TOOLS_PER_SERVER).map((entry) => {
    const description = entry.description
      ? ` — ${clip(entry.description, TOOL_DESCRIPTION_CHARS)}`
      : '';
    return `- ${entry.name}（工具鍵: ${entry.key}）${description}`;
  });
  const more =
    server.tools.length > TOOLS_PER_SERVER ? [`- …（共 ${server.tools.length} 個工具）`] : [];
  return [`## ${server.title}（${kind}）`, ...tools, ...more].join('\n');
};

const describeTools = (servers: DesignerToolServer[] | undefined): string => {
  if (!servers) {
    return '（這次讀不到。需要既有工具的設計先列為 unknown 缺口，不要假設有或沒有。）';
  }
  const usable = servers.filter((server) => server.tools.length > 0);
  if (usable.length === 0) {
    return '（沒有。這位使用者目前沒有可用的 MCP 工具或已發布的 Workflow 流程。）';
  }
  const more =
    usable.length > TOOL_SERVERS ? [`…（共 ${usable.length} 個伺服器與專案，只列前面的）`] : [];
  return [...usable.slice(0, TOOL_SERVERS).map(describeServer), ...more].join('\n\n');
};

const describeComponents = (components: DesignerComponent[] | undefined): string => {
  if (!components) {
    return '（讀不到 Workflow 的元件清單：這個部署沒有 Workflow，或它暫時無法回應。需要 Workflow 的設計列為 unknown 缺口。）';
  }
  const byCategory = new Map<string, string[]>();
  for (const component of components) {
    byCategory.set(component.category, [
      ...(byCategory.get(component.category) ?? []),
      component.name,
    ]);
  }
  return [...byCategory.entries()]
    .map(([category, names]) => {
      const more = names.length > COMPONENTS_PER_CATEGORY ? ` …（共 ${names.length} 個）` : '';
      return `- ${category}: ${names.slice(0, COMPONENTS_PER_CATEGORY).join('、')}${more}`;
    })
    .join('\n');
};

/** The catalog as the model reads it. */
export function formatDesignerCatalog(catalog: DesignerCatalog): string {
  const bases = catalog.knowledgeBases.map(describeBase);
  const models = Object.entries(catalog.models)
    .filter(([, names]) => names.length > 0)
    .map(describeModels);
  return [
    '# 這位使用者在聊天中可用的知識庫',
    bases.length > 0
      ? bases.join('\n')
      : '（沒有。任何需要知識庫或資料庫的情境都缺 permission 前提。）',
    '',
    '# 情境設計師可以開啟的能力（agent.switches）',
    '- rag_agent 知識庫檢索：至少選一個知識庫。',
    '- sql_agent 資料庫查詢：只能選一個有資料庫的知識庫。',
    '- chart_agent 產生圖表、file_agent 產生檔案：可不選，或選有資料庫的知識庫。',
    '- 使用者上傳的檔案不需要開關：試算表會自動掛上資料查詢工具，其他文件會轉成文字。',
    '',
    '# 既有工具（這位使用者現在就能用，可直接掛到 agent：agent.tools 填工具鍵）',
    describeTools(catalog.servers),
    '',
    '# agent 可用的模型（provider: model）',
    models.length > 0 ? models.join('\n') : '（讀不到模型清單）',
    '',
    catalog.flowsEnabled
      ? '# 這個部署的 Workflow 能用的元件（可以用它們建立流程：spec.flows；寫之前用 workflow_component 探測每個元件）'
      : '# 這個部署的 Workflow 能用的元件（用來判斷 Workflow 做不做得到；流程要有人手動建立）',
    describeComponents(catalog.components),
    '',
    formatCapabilityNotes(catalog.notes),
  ].join('\n');
}
