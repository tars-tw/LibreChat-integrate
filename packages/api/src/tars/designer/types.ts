import type {
  TTarsScenarioSpec,
  TTarsDesignerReport,
  TTarsScenarioDesignerConfig,
} from 'librechat-data-provider';
import type { TarsBuiltinToolRunOptions, TarsBuiltinToolResult } from '~/tars/tools/client';
import type { TarsKnowledgeBase } from '~/tars/knowledge';

/** Who a designer tool call acts for. */
export interface DesignerUser {
  /** LibreChat user id. */
  id: string;
  /** The linked pwc_tars id; a designer tool refuses an account without one. */
  tarsId: string;
}

/** A tool that already exists and this user can use, as an agent would bind it. */
export interface DesignerExistingTool {
  /** What an agent's tool list holds for it. */
  key: string;
  name: string;
  description: string;
}

/** An MCP server or a Workflow project, with the tools of it the user can use. */
export interface DesignerToolServer {
  name: string;
  title: string;
  /** A Workflow project, whose tools are its published flows. */
  workflow: boolean;
  tools: DesignerExistingTool[];
}

/** One component a Workflow flow can be built from. */
export interface DesignerComponent {
  category: string;
  /** The name people know it by. */
  name: string;
  /** What a flow spec calls it. */
  type: string;
}

/** A flow to build, or to replace when it names the flow an earlier proposal built. */
export interface DesignerFlowInput {
  spec: string;
  toolName?: string;
  toolDescription?: string;
  flowId?: string;
}

/** A flow as Langflow saved it. */
export interface DesignerBuiltFlow {
  flowId: string;
  name: string;
  projectId: string | null;
  /** The name it is published under, or null for a flow left unpublished. */
  toolName: string | null;
  triggers: { name: string; kind: string; state: string }[];
}

/** What a flow spec needs to know of one component type, or why it cannot be used. */
export interface DesignerComponentDescription {
  type?: string;
  display_name?: string;
  description?: string;
  inputs?: { name: string; types?: string[] }[];
  outputs?: { name: string; types?: string[] }[];
  fields?: { name: string; type?: string; options?: string[] }[];
  advanced_fields?: string[];
  error?: string;
}

/** One tool call a verification run made. */
export interface DesignerToolCall {
  name: string;
  args: string;
  output: string;
}

/** What one headless run of an agent on one question came to. */
export interface DesignerRun {
  ok: boolean;
  text: string;
  toolCalls: DesignerToolCall[];
  /** File names the run's knowledge searches retrieved. */
  sources: string[];
  /** HTTP-like status of a refused or failed run, where one was reported. */
  status?: number;
  error?: string;
}

export interface DesignerRunInput {
  agentId: string;
  text: string;
  signal: AbortSignal;
}

/** The agent fields the designer writes, in the shape `POST /api/agents` takes. */
export interface DesignerAgentInput {
  name: string;
  description: string;
  instructions: string;
  provider: string;
  model: string;
  tools: string[];
  tars_knowledge_bases: Partial<Record<string, string[]>>;
  conversation_starters: string[];
  model_parameters?: Record<string, string | number | boolean>;
}

export type DesignerSaveResult =
  | { ok: true; agent: { id: string; name: string; tools: string[] } }
  | { ok: false; reason: string };

/** A proposed scenario waiting for the user's confirmation, then for its agent and report. */
export interface DesignerProposal {
  id: string;
  userId: string;
  /** The turn it was proposed in; it cannot be applied in that same turn. */
  turnKey: string;
  spec: TTarsScenarioSpec;
  /** The agent it was applied to; a revision of it updates that agent. */
  agentId?: string;
  /** The flows it built, by {@link scenarioFlowKey}; a revision replaces the ones it still names. */
  flowIds?: Record<string, string>;
  /** How many times the scenario was proposed again after its first proposal. */
  revision: number;
  report?: TTarsDesignerReport;
}

export interface DesignerProposalStore {
  get(id: string): Promise<DesignerProposal | undefined>;
  set(proposal: DesignerProposal, ttlMs: number): Promise<void>;
}

/** What the designer uses of the app. `Req` is the chat turn's request, opaque to the designer. */
export interface DesignerDeps<Req> {
  listKnowledgeBases(tarsId: string): Promise<TarsKnowledgeBase[]>;
  runBuiltin(toolName: string, options: TarsBuiltinToolRunOptions): Promise<TarsBuiltinToolResult>;
  /** The models an agent may run on, by endpoint. */
  listModels(req: Req): Promise<Record<string, string[]>>;
  /** The MCP tools and published flows the user could bind to an agent today. */
  listTools(req: Req): Promise<DesignerToolServer[]>;
  /** The Workflow components of this deployment; undefined where that cannot be known. */
  listWorkflowComponents(maxAgeMs: number): Promise<DesignerComponent[] | undefined>;
  /** Builds or replaces a flow in the user's Workflow account. Throws {@link WorkflowBuildError}. */
  buildFlow(tarsId: string, flow: DesignerFlowInput, timeoutMs: number): Promise<DesignerBuiltFlow>;
  describeComponents(
    tarsId: string,
    componentTypes: string[],
    timeoutMs: number,
  ): Promise<Record<string, DesignerComponentDescription>>;
  /** Waits, between looks for a newly published flow among the user's tools. */
  sleep(ms: number): Promise<void>;
  canCreateAgent(req: Req): Promise<boolean>;
  createAgent(req: Req, input: DesignerAgentInput): Promise<DesignerSaveResult>;
  updateAgent(req: Req, agentId: string, input: DesignerAgentInput): Promise<DesignerSaveResult>;
  runAgent(req: Req, input: DesignerRunInput): Promise<DesignerRun>;
  proposals: DesignerProposalStore;
}

export interface DesignerContext<Req> {
  req: Req;
  user: DesignerUser;
  config: TTarsScenarioDesignerConfig;
  deps: DesignerDeps<Req>;
  /** Identifies the chat turn, so a proposal cannot be confirmed by the model itself. */
  turnKey: string;
}
