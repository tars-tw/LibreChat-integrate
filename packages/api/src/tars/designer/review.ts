import { TARS_SWITCH_TOOLS, TARS_DATABASE_SWITCHES } from 'librechat-data-provider';
import type {
  TTarsToolSwitch,
  TTarsScenarioGap,
  TTarsScenarioSpec,
  TTarsCapabilityNote,
  TTarsScenarioDesignerConfig,
} from 'librechat-data-provider';
import type { DesignerAgentInput } from './types';
import type { DesignerCatalog } from './catalog';
import { existingToolKeysOf } from './catalog';

/** Switches that cannot be saved without a knowledge base picked. */
const NEEDS_PICK: readonly TTarsToolSwitch[] = ['rag_agent', 'sql_agent'];

export interface DesignerSpecReview {
  /** What the model must fix before the user is asked anything. */
  issues: string[];
  /** The spec's gaps as they stand after review, with the ones the catalog proves. */
  gaps: TTarsScenarioGap[];
}

const UNPROVEN = '沒有能力說明證實平台做不到這件事，改列為待工程師確認';

/**
 * Holds a declared gap to what is established. Only a note that says the platform cannot do
 * something makes a gap a missing feature; the model's own belief that it cannot is a question
 * for an engineer, not a finding.
 */
export function settleScenarioGap(
  gap: TTarsScenarioGap,
  notes: readonly TTarsCapabilityNote[],
): TTarsScenarioGap {
  const { note: noteId, ...rest } = gap;
  const note = noteId ? notes.find((entry) => entry.id === noteId) : undefined;
  if (gap.kind === 'feature' && note?.kind !== 'unsupported') {
    return { ...rest, kind: 'unknown', evidence: `${gap.evidence}（${UNPROVEN}）` };
  }
  return note ? gap : rest;
}

const toolIssues = (spec: TTarsScenarioSpec, catalog: DesignerCatalog): string[] => {
  if (spec.agent.tools.length === 0) {
    return [];
  }
  if (!catalog.servers) {
    return ['讀不到既有工具清單，無法確認 agent.tools；拿掉它並把需要的工具列為 unknown 缺口'];
  }
  const known = existingToolKeysOf(catalog);
  return spec.agent.tools
    .filter((key) => !known.has(key))
    .map((key) => `agent.tools 的「${key}」不是目錄「既有工具」列出的工具鍵`);
};

const pickIssues = (
  name: TTarsToolSwitch,
  spec: TTarsScenarioSpec,
  catalog: DesignerCatalog,
): { issues: string[]; gaps: TTarsScenarioGap[] } => {
  const picks = spec.agent.knowledge_bases[name] ?? [];
  const on = spec.agent.switches.includes(name);
  if (!on) {
    return {
      issues:
        picks.length > 0 ? [`knowledge_bases.${name} 有選知識庫，但 switches 沒有開 ${name}`] : [],
      gaps: [],
    };
  }
  const issues: string[] = [];
  const gaps: TTarsScenarioGap[] = [];
  if (picks.length === 0 && NEEDS_PICK.includes(name)) {
    issues.push(`${name} 已開啟，knowledge_bases.${name} 至少要選一個知識庫`);
  }
  for (const id of picks) {
    const base = catalog.knowledgeBases.find((entry) => entry.id === id);
    if (!base) {
      gaps.push({
        kind: 'permission',
        summary: `使用者不能在聊天中使用知識庫 ${id}`,
        evidence: `${name} 選了 ${id}，但它不在這位使用者的聊天名單（km_permission）上`,
      });
      continue;
    }
    if (TARS_DATABASE_SWITCHES.includes(name) && base.has_sql_database !== true) {
      issues.push(`${name} 選的「${base.name}」沒有綁定資料庫`);
    }
  }
  return { issues, gaps };
};

/**
 * A test case that expects nothing passes whatever the agent answers, and a design verified
 * only by such cases would be called working without anything having been checked.
 */
const testIssues = (spec: TTarsScenarioSpec): string[] =>
  spec.tests.flatMap((test, index) =>
    test.must_contain.length + test.must_cite.length + test.must_call.length > 0
      ? []
      : [
          `tests[${index}]「${test.question}」沒有任何判定條件：至少填 must_contain、must_cite 或 must_call 其中一項。不知道正確答案就先用 probe 查出來`,
        ],
  );

const SECTION = /^(\w+):\s*$/;

const NODE = /^\s+(\w+):\s*(\S+)\s*$/;

const EDGE = /^\s+(\w+)\.\S+\s*->\s*(\w+)\.\S+\s*$/;

interface FlowShape {
  /** Node ids by component type. */
  nodes: Map<string, string[]>;
  sources: Set<string>;
  targets: Set<string>;
}

/** The nodes and edges a flow spec names, read only as far as its wiring. */
const flowShapeOf = (text: string): FlowShape => {
  const shape: FlowShape = { nodes: new Map(), sources: new Set(), targets: new Set() };
  let section = '';
  for (const line of text.split('\n')) {
    const header = SECTION.exec(line);
    if (header) {
      section = header[1];
      continue;
    }
    const node = section === 'nodes' ? NODE.exec(line) : null;
    if (node) {
      shape.nodes.set(node[2], [...(shape.nodes.get(node[2]) ?? []), node[1]]);
    }
    const edge = section === 'edges' ? EDGE.exec(line) : null;
    if (edge) {
      shape.sources.add(edge[1]);
      shape.targets.add(edge[2]);
    }
  }
  return shape;
};

/**
 * A flow called as a tool runs from its Chat Input: with none, or with one nothing is connected
 * to, the call runs no component and answers nothing. The same holds for its Chat Output.
 */
const toolFlowIssues = (flow: TTarsScenarioSpec['flows'][number], index: number): string[] => {
  if (!flow.tool_name) {
    return [];
  }
  const shape = flowShapeOf(flow.spec);
  const fed = (shape.nodes.get('ChatInput') ?? []).some((id) => shape.sources.has(id));
  const answered = (shape.nodes.get('ChatOutput') ?? []).some((id) => shape.targets.has(id));
  return [
    ...(fed
      ? []
      : [
          `flows[${index}]「${flow.tool_name}」要當工具呼叫，必須有 ChatInput 而且它的 message 要接到下一個元件；沒接上的話流程被呼叫時不會執行`,
        ]),
    ...(answered
      ? []
      : [`flows[${index}]「${flow.tool_name}」要當工具呼叫，必須有 ChatOutput 接在流程最後`]),
  ];
};

const flowIssues = (spec: TTarsScenarioSpec, config: TTarsScenarioDesignerConfig): string[] => {
  if (spec.flows.length === 0) {
    return [];
  }
  if (!config.flows.enabled) {
    return [
      '這個部署沒有開啟流程建立：拿掉 flows，把需要的流程列為 manual_setup 缺口（note: workflow-build）',
    ];
  }
  const names = spec.flows.flatMap((flow) => flow.tool_name ?? []);
  const repeated = [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
  return [
    ...(spec.flows.length > config.flows.max
      ? [`flows 最多 ${config.flows.max} 個，目前 ${spec.flows.length} 個`]
      : []),
    ...repeated.map((name) => `flows 的 tool_name「${name}」重複`),
    ...spec.flows.flatMap(toolFlowIssues),
  ];
};

/** Checks a spec against what the user can actually reach. */
export function reviewScenarioSpec(
  spec: TTarsScenarioSpec,
  catalog: DesignerCatalog,
  config: TTarsScenarioDesignerConfig,
): DesignerSpecReview {
  const issues: string[] = [
    ...toolIssues(spec, catalog),
    ...testIssues(spec),
    ...flowIssues(spec, config),
  ];
  const gaps: TTarsScenarioGap[] = spec.gaps.map((gap) => settleScenarioGap(gap, catalog.notes));
  const models = catalog.models[spec.agent.provider];
  if (!models) {
    issues.push(
      `provider「${spec.agent.provider}」不在可用清單：${Object.keys(catalog.models).join(', ')}`,
    );
  } else if (!models.includes(spec.agent.model)) {
    issues.push(`模型「${spec.agent.model}」不在 ${spec.agent.provider} 的可用清單`);
  }
  if (spec.tests.length > config.maxTestCases) {
    issues.push(`測試案例最多 ${config.maxTestCases} 個，目前 ${spec.tests.length} 個`);
  }
  for (const name of Object.keys(TARS_SWITCH_TOOLS) as TTarsToolSwitch[]) {
    const found = pickIssues(name, spec, catalog);
    issues.push(...found.issues);
    gaps.push(...found.gaps);
  }
  return { issues, gaps };
}

/** The agent a spec describes, with the flows built for it, in the shape the agent API saves. */
export function toDesignerAgentInput(
  spec: TTarsScenarioSpec,
  flowToolKeys: readonly string[] = [],
  modelParameters: TTarsScenarioDesignerConfig['agentModelParameters'] = {},
): DesignerAgentInput {
  const switches = [...new Set(spec.agent.switches)];
  return {
    name: spec.agent.name,
    description: spec.agent.description,
    instructions: spec.agent.instructions,
    provider: spec.agent.provider,
    model: spec.agent.model,
    tools: [
      ...new Set([
        ...switches.flatMap((name) => [...TARS_SWITCH_TOOLS[name]]),
        ...spec.agent.tools,
        ...flowToolKeys,
      ]),
    ],
    tars_knowledge_bases: Object.fromEntries(
      switches.flatMap((name) => {
        const picks = spec.agent.knowledge_bases[name] ?? [];
        return picks.length > 0 ? [[name, picks]] : [];
      }),
    ),
    conversation_starters: spec.agent.conversation_starters,
    ...(Object.keys(modelParameters).length > 0 && { model_parameters: modelParameters }),
  };
}
