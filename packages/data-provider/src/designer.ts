import { z } from 'zod';

/**
 * 情境設計師: the tools a chat model drives to turn a customer's scenario into a saved agent,
 * and the spec, proposal and verification report they pass between each other and the client.
 */
export const TARS_DESIGNER_TOOLS = {
  catalog: 'tars_designer_catalog',
  probe: 'tars_designer_probe',
  propose: 'tars_designer_propose',
  apply: 'tars_designer_apply',
  verify: 'tars_designer_verify',
} as const;

/** The chat switch that equips them, a field of the ephemeral agent. */
export const TARS_DESIGNER_TOGGLE = 'scenario_designer';

export type TTarsDesignerStep = keyof typeof TARS_DESIGNER_TOOLS;

export type TTarsDesignerToolName = (typeof TARS_DESIGNER_TOOLS)[TTarsDesignerStep];

export const TARS_DESIGNER_TOOL_NAMES = Object.values(
  TARS_DESIGNER_TOOLS,
) as readonly TTarsDesignerToolName[];

export const isTarsDesignerToolName = (
  toolName: string | undefined | null,
): toolName is TTarsDesignerToolName =>
  typeof toolName === 'string' &&
  (TARS_DESIGNER_TOOL_NAMES as readonly string[]).includes(toolName);

export const tarsDesignerStepOf = (
  toolName: string | undefined | null,
): TTarsDesignerStep | undefined =>
  (Object.keys(TARS_DESIGNER_TOOLS) as TTarsDesignerStep[]).find(
    (step) => TARS_DESIGNER_TOOLS[step] === toolName,
  );

/**
 * `supported`: the platform does it and the designer builds it. `manual`: the platform does it
 * once someone sets it up by hand. `limit`: a constraint to design around. `unsupported`: the
 * platform cannot do it today, which is the only ground for a `feature` gap.
 */
export const TARS_CAPABILITY_NOTE_KINDS = ['supported', 'manual', 'limit', 'unsupported'] as const;

export type TTarsCapabilityNoteKind = (typeof TARS_CAPABILITY_NOTE_KINDS)[number];

/**
 * One reviewed statement about what the platform can do. They ship with the release, written
 * from the code by someone who can read it, so the chat model never has to.
 */
export const tarsCapabilityNoteSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/),
  kind: z.enum(TARS_CAPABILITY_NOTE_KINDS),
  statement: z.string().min(1).max(600),
  /** Who does what about it, for a `manual` or `limit` note. */
  action: z.string().max(600).optional(),
  /** Where it was established, for the engineer a gap report reaches. Never shown to the model. */
  source: z.string().max(300).optional(),
});

export type TTarsCapabilityNote = z.infer<typeof tarsCapabilityNoteSchema>;

/** `tars.scenarioDesigner` in librechat.yaml. Off by default: the tools are never equipped. */
export const tarsScenarioDesignerConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    /**
     * Capability notes of this deployment, on top of the ones the release ships. One with the id
     * of a shipped note replaces it.
     */
    notes: z.array(tarsCapabilityNoteSchema).max(100).default([]),
    /** How long the Workflow component list read from Langflow is reused. `0` reads it each time. */
    componentsTtlMs: z.number().int().min(0).max(86_400_000).default(600_000),
    /**
     * Model parameters every agent the designer builds starts with, as the agent builder's
     * model panel would set them. Verification runs the built agent as it is saved, so this is
     * also what a verification costs: `{ thinkingLevel: 'minimal' }` keeps a Gemini agent from
     * spending output tokens on thinking. Empty leaves the provider's defaults.
     */
    agentModelParameters: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .default({}),
    /**
     * Building Workflow flows for the user, through Langflow's `/api/v1/tars/builder` routes. Off
     * by default: a scenario that needs a flow is then reported as something to set up by hand.
     */
    flows: z
      .object({
        enabled: z.boolean().default(false),
        /** Flows one scenario may carry. */
        max: z.number().int().min(1).max(5).default(2),
        /** How long one call to Langflow may take. */
        requestTimeoutMs: z.number().int().min(1_000).max(300_000).default(60_000),
        /**
         * How long a build waits for its published flows to show up as tools here. A project's
         * first published flow adds an MCP server, which is registered at most once a minute.
         */
        registerTimeoutMs: z.number().int().min(0).max(300_000).default(75_000),
      })
      .prefault({}),
    /** Test cases one scenario may carry, which is also how many agent runs a verification costs. */
    maxTestCases: z.number().int().min(1).max(20).default(6),
    /** Probes one `tars_designer_probe` call may run. */
    maxProbes: z.number().int().min(1).max(20).default(8),
    /** How long one test case may run before it is stopped and reported as a timeout. */
    caseTimeoutMs: z.number().int().min(10_000).max(600_000).default(120_000),
    /** Revisions of one scenario the designer may propose after a failed verification. */
    maxRevisions: z.number().int().min(0).max(10).default(3),
    /** How long a proposal waits for the user's confirmation. */
    proposalTtlMs: z.number().int().min(60_000).max(86_400_000).default(3_600_000),
  })
  .prefault({});

export type TTarsScenarioDesignerConfig = z.infer<typeof tarsScenarioDesignerConfigSchema>;

const SWITCHES = ['rag_agent', 'sql_agent', 'chart_agent', 'file_agent'] as const;

const idList = z.array(z.string().min(1).max(200)).max(50);

const phrases = z.array(z.string().min(1).max(300)).max(20).default([]);

export const tarsScenarioTestSchema = z.object({
  question: z.string().min(1).max(2000),
  /**
   * Phrases the answer must contain; spacing, commas and markdown emphasis are ignored. A phrase
   * that is only a number is compared by value against the numbers the answer gives.
   */
  must_contain: phrases,
  must_not_contain: phrases,
  /** Source file names the run must have retrieved. */
  must_cite: phrases,
  /** Tool names the run must have called. */
  must_call: phrases,
});

export type TTarsScenarioTest = z.infer<typeof tarsScenarioTestSchema>;

/**
 * What stands between a scenario and working. `manual_setup` is something the platform can do
 * but the designer does not build (a Workflow, an MCP server); `feature` is something a
 * capability note says it cannot; `unknown` is something nobody has established either way,
 * which an engineer has to answer.
 */
export const TARS_SCENARIO_GAP_KINDS = [
  'data',
  'permission',
  'environment',
  'manual_setup',
  'feature',
  'unknown',
] as const;

export type TTarsScenarioGapKind = (typeof TARS_SCENARIO_GAP_KINDS)[number];

export const tarsScenarioGapSchema = z.object({
  kind: z.enum(TARS_SCENARIO_GAP_KINDS),
  summary: z.string().min(1).max(500),
  /** What was probed or looked up, and what came back. A gap without it is a guess. */
  evidence: z.string().min(1).max(2000),
  /** The capability note it rests on. A `feature` gap without one is held to be `unknown`. */
  note: z.string().max(60).optional(),
});

export type TTarsScenarioGap = z.infer<typeof tarsScenarioGapSchema>;

/** A tool name Langflow publishes unchanged: ASCII, and within its 30-character cap. */
export const TARS_SCENARIO_FLOW_TOOL_NAME = /^[a-z][a-z0-9_]{2,29}$/;

/** One Workflow flow a scenario needs built, as the text spec Langflow's flow builder takes. */
export const tarsScenarioFlowSchema = z.object({
  spec: z.string().min(1).max(20_000),
  /** Publishes the flow as a tool the agent calls. Left out for a flow nothing calls, such as a scheduled one. */
  tool_name: z.string().regex(TARS_SCENARIO_FLOW_TOOL_NAME).optional(),
  tool_description: z.string().max(500).default(''),
  /** What the flow is for, shown to the user on the proposal. */
  purpose: z.string().max(300).default(''),
});

export type TTarsScenarioFlow = z.infer<typeof tarsScenarioFlowSchema>;

export const tarsScenarioSpecSchema = z.object({
  /** Shown on the proposal; the agent's name stands in for one left out. */
  title: z.string().max(80).default(''),
  /** The scenario in the customer's own words. */
  request: z.string().max(4000).default(''),
  /** How the designer read it, when that says more than the request does. */
  understanding: z.string().max(4000).default(''),
  agent: z.object({
    /** The scenario's title stands in for a name left out. */
    name: z.string().max(80).default(''),
    description: z.string().max(500).default(''),
    instructions: z.string().min(1).max(16000),
    provider: z.string().min(1).max(100),
    model: z.string().min(1).max(200),
    switches: z.array(z.enum(SWITCHES)).max(SWITCHES.length).default([]),
    /** Keys of tools that already exist and the user can use: MCP tools and published flows. */
    tools: z.array(z.string().min(1).max(300)).max(50).default([]),
    knowledge_bases: z
      .object({
        rag_agent: idList.optional(),
        sql_agent: idList.max(1).optional(),
        chart_agent: idList.optional(),
        file_agent: idList.optional(),
      })
      .strict()
      .default({}),
    conversation_starters: z.array(z.string().min(1).max(200)).max(4).default([]),
  }),
  /** Workflow flows to build with the agent; a flow with a `tool_name` is bound to it. */
  flows: z.array(tarsScenarioFlowSchema).max(5).default([]),
  /** Whether users are expected to attach files, and of what kind. */
  uploads: z.string().max(1000).default(''),
  tests: z.array(tarsScenarioTestSchema).min(1).max(20),
  gaps: z.array(tarsScenarioGapSchema).max(20).default([]),
});

export type TTarsScenarioSpec = z.infer<typeof tarsScenarioSpecSchema>;

/**
 * `ready` is only ever a verified result: every test case ran and passed, and nothing is
 * missing. `unverified`: no gap is known, and no test has run yet. `failed`: no gap is known,
 * yet a test case did not pass. `missing_prerequisite`: the platform can do it once data, a
 * permission or the environment is fixed, by the customer's admin. `missing_feature`: the
 * platform lacks a capability, which is engineering's. `needs_review`: whether the platform can
 * do part of it is not established, and an engineer has to say.
 */
export type TTarsScenarioVerdict =
  | 'ready'
  | 'unverified'
  | 'failed'
  | 'missing_prerequisite'
  | 'missing_feature'
  | 'needs_review';

export type TTarsScenarioOutcome = { passed: number; total: number };

export const tarsScenarioVerdictOf = (
  gaps: readonly Pick<TTarsScenarioGap, 'kind'>[],
  outcome?: TTarsScenarioOutcome,
): TTarsScenarioVerdict => {
  if (gaps.some((gap) => gap.kind === 'feature')) {
    return 'missing_feature';
  }
  if (gaps.some((gap) => gap.kind === 'unknown')) {
    return 'needs_review';
  }
  if (gaps.length > 0) {
    return 'missing_prerequisite';
  }
  if (!outcome) {
    return 'unverified';
  }
  return outcome.total > 0 && outcome.passed === outcome.total ? 'ready' : 'failed';
};

export type TTarsDesignerProbeKind =
  | 'knowledge_search'
  | 'sql_schema'
  | 'sql_query'
  | 'workflow_component';

export type TTarsDesignerProbeResult = {
  kind: TTarsDesignerProbeKind;
  /** The knowledge base probed, by name where the catalog knows it. */
  target: string;
  query?: string;
  ok: boolean;
  /** pwc_tars's own one-line summary, or why the probe was refused. */
  summary: string;
  sources?: string[];
};

export type TTarsDesignerCheck = { label: string; ok: boolean; detail?: string };

export type TTarsDesignerCaseStatus = 'passed' | 'failed' | 'error' | 'timeout';

export type TTarsDesignerCase = {
  question: string;
  status: TTarsDesignerCaseStatus;
  checks: TTarsDesignerCheck[];
  tools: string[];
  sources: string[];
  answer: string;
  durationMs: number;
  error?: string;
};

export type TTarsDesignerReport = {
  agentId: string;
  agentName: string;
  passed: number;
  total: number;
  verdict: TTarsScenarioVerdict;
  cases: TTarsDesignerCase[];
  gaps: TTarsScenarioGap[];
};

/** A flow a proposal built in the user's Workflow account. */
export type TTarsDesignerBuiltFlow = {
  flowId: string;
  name: string;
  /** The key the agent calls it by, for a published flow. */
  toolKey?: string;
  /** Triggers the flow registered that are not running yet. */
  pendingTriggers: string[];
};

/** What a designer tool call shows under itself, carried on its `tars_trace` attachment. */
export type TTarsDesignerCard =
  | {
      kind: 'catalog';
      knowledgeBases: number;
      databases: number;
      models: number;
      /** Existing MCP tools and published flows the user can bind to an agent. */
      tools?: number;
    }
  | { kind: 'probe'; probes: TTarsDesignerProbeResult[] }
  | {
      kind: 'proposal';
      proposalId: string;
      spec: TTarsScenarioSpec;
      issues: string[];
      verdict: TTarsScenarioVerdict;
    }
  | {
      kind: 'applied';
      agentId: string;
      name: string;
      droppedTools: string[];
      flows?: TTarsDesignerBuiltFlow[];
    }
  | { kind: 'verification'; report: TTarsDesignerReport };
