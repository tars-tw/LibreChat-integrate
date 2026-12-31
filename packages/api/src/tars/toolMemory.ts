import { createHash } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { Constants } from 'librechat-data-provider';
import type {
  AgentToolOptions,
  TTarsMatchedSop,
  TTarsToolMemoryAudit,
  TTarsToolMemoryConfig,
} from 'librechat-data-provider';
import type { LCTool, LCToolRegistry } from '@librechat/agents';
import type { TarsMemoryRequest, TarsTemporaryTurnFields } from './memory';
import type { ToolDispatchOptions } from '~/agents/turnContext/tools';
import type { PromptCacheConfig } from '~/agents/promptCache';
import type { TarsHistoryMessage } from './plugins/context';
import type { TarsReplayRequest } from './replay/source';
import { resolveTarsToolMemoryRuntimeConfig } from './toolMemorySettings';
import { isStableContextEnabled, sortNames } from '~/agents/promptCache';
import { getToolGroupKey } from '~/agents/turnContext/tools';
import { resolveLangflowModelName } from './langflow/client';
import { isDeferrableToolName } from '~/agents/deferral';
import { readMemoryReader } from '~/agents/chat/state';
import { isTarsConfigured, tarsFetch } from './client';
import { getSafeErrorMetadata } from '~/utils/errors';
import { tarsReplaySource } from './replay/source';
import { isTemporaryChat } from './memory';

const DOMAIN_HEADER = 'X-TARS-Domain-Id';
const SOP_CONTEXT_KEY = 'tars_tool_sop';
const CAPABILITY_MAP_CONTEXT_KEY = 'tars_deferred_tool_map';
const SOP_CONTEXT_HEADING = '# Tool SOP Runtime Context\n';
const CAPABILITY_MAP_CONTEXT_HEADING = '# Deferred Tools Capability Map\n';
const RUNTIME_ANCHOR_PREFIX = 'runtime:';
const TOOL_ANCHOR_PREFIX = 'tool:';
const DEFAULT_AGENT_STATE_KEY = '__primary__';
const LOAD_ALL_MAX_RESULTS = 60;
const MAX_RECOMMEND_QUERY_CHARS = 2000;
const SESSION_CACHE_MAX_ENTRIES = 500;
const SESSION_CACHE_TTL_MS = 30 * 60 * 1000;

interface TarsEnvelope<T> {
  data?: T;
}

export interface TarsToolCatalogItem {
  name: string;
  description: string;
  schema_tokens: number;
  namespace?: string;
  is_read_only?: boolean;
  is_core?: boolean;
}

export interface TarsToolCatalogSummary {
  catalogHash: string;
  toolCount: number;
  totalSchemaTokens: number;
  availableToolNames: string[];
  tools: TarsToolCatalogItem[];
}

export interface TarsToolRecommendation {
  enabled: boolean;
  needs_sync: boolean;
  is_substantive: boolean;
  mode: 'light' | 'filtered' | 'disabled';
  shadow_mode: boolean;
  recommended_tools: string[];
  matched_sops: TTarsMatchedSop[];
  sop_context: string;
  unloaded_capability_map: string;
  audit?: {
    retrieval_ms?: number | null;
    embedding_profile?: string | null;
    track_b_backend?: string;
    track_a_sops?: string[];
    track_b_hits?: string[];
    track_a_tools?: string[];
    track_b_tools?: string[];
    intersection_tools?: string[];
    sop_only_tools?: string[];
    search_only_tools?: string[];
    core_tools?: string[];
    recommended_tools?: string[];
    baseline_schema_tokens?: number;
    bound_schema_tokens?: number;
    injected_context_tokens_est?: number;
    saved_schema_tokens_est?: number;
  };
}

interface TarsToolMemoryTurnState {
  recommendation: TarsToolRecommendation | null;
  config: TTarsToolMemoryConfig;
  audit: TTarsToolMemoryAudit;
  catalogHash: string;
}

export interface TarsToolSearchCounter {
  searchSeq: number;
  consecutiveEmpty: number;
  expandedAll: boolean;
}

interface SessionToolMemoryEntry {
  catalogHash: string;
  recommendation: TarsToolRecommendation;
  updatedAt: number;
}

/**
 * Per-(req, agentId) state maps prevent handoff targets and subagents initialized on the
 * same Express `req` from overwriting the primary agent's audit, SOP IDs, or search counters.
 */
const stateByRequest = new WeakMap<object, Map<string, TarsToolMemoryTurnState>>();
const searchStateByRequest = new WeakMap<object, Map<string, TarsToolSearchCounter>>();
const primaryAgentByRequest = new WeakMap<object, string>();
/** Recommendations whose filtered deferral was skipped (empty or zero-overlap tool list). */
const deferralSkippedRecommendations = new WeakSet<TarsToolRecommendation>();
const inflightSyncs = new Set<string>();
/**
 * Bounded per-process Turn-1 recommendation cache for deployments where
 * `promptCache.stableContext` is disabled (no Mongo `contextAnchor`).
 * Keeps Turn 2..N tool bindings stable and retains tools discovered via `tool_search`.
 */
const sessionPlanCache = new Map<string, SessionToolMemoryEntry>();

function resolveAgentStateKey(req: object, agentId?: string | null): string {
  const trimmed = agentId?.trim();
  if (trimmed) {
    return trimmed;
  }
  return primaryAgentByRequest.get(req) ?? DEFAULT_AGENT_STATE_KEY;
}

function getTurnState(
  req: object | null | undefined,
  agentId?: string | null,
): TarsToolMemoryTurnState | undefined {
  if (!req) {
    return undefined;
  }
  const perAgent = stateByRequest.get(req);
  if (!perAgent) {
    return undefined;
  }
  const key = resolveAgentStateKey(req, agentId);
  return perAgent.get(key) ?? (!agentId ? perAgent.values().next().value : undefined);
}

function setTurnState(
  req: object,
  agentId: string | null | undefined,
  state: TarsToolMemoryTurnState,
  isPrimary = true,
): void {
  let perAgent = stateByRequest.get(req);
  if (!perAgent) {
    perAgent = new Map<string, TarsToolMemoryTurnState>();
    stateByRequest.set(req, perAgent);
  }
  const key = agentId?.trim() || DEFAULT_AGENT_STATE_KEY;
  perAgent.set(key, state);
  if (isPrimary) {
    primaryAgentByRequest.set(req, key);
  }
}

/**
 * Strips discovered tool names from the unloaded capability map bullet list.
 * Format contract: matches `pwc_tars/backend/apps/services/tool_memory/prompt_builder.py`
 * (`- #N <Group>: tool_a, tool_b`); greedy match before the last colon tolerates colons in group names.
 */
function removeToolsFromCapabilityMap(
  mapText: string | undefined,
  toolsToRemove: ReadonlySet<string>,
): string {
  if (!mapText || toolsToRemove.size === 0) {
    return mapText ?? '';
  }
  const lines = mapText.split('\n');
  const nextLines: string[] = [];
  let remainingBullets = 0;

  for (const line of lines) {
    const match = line.match(/^(\s*-\s+.+[:：]\s*)(.+)$/);
    if (!match) {
      nextLines.push(line);
      continue;
    }
    const [, prefix, listPart] = match;
    const kept = listPart
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && !toolsToRemove.has(item));
    if (kept.length > 0) {
      nextLines.push(`${prefix}${kept.join(', ')}`);
      remainingBullets += 1;
    }
  }

  return remainingBullets > 0 ? nextLines.join('\n') : '';
}

/**
 * Extracts available tool names listed in `unloaded_capability_map` bullets.
 * Format contract: matches `pwc_tars/backend/apps/services/tool_memory/prompt_builder.py`.
 */
function parseUnloadedCapabilityMapTools(
  mapText: string,
  availableSet: ReadonlySet<string>,
): Set<string> {
  const unloaded = new Set<string>();
  if (!mapText) {
    return unloaded;
  }
  for (const line of mapText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('-')) {
      continue;
    }
    const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf('：'));
    if (colonIdx < 0) {
      continue;
    }
    const listPart = trimmed.slice(colonIdx + 1);
    for (const token of listPart.split(/[,，\s]+/)) {
      const cleaned = token.trim();
      if (cleaned && availableSet.has(cleaned)) {
        unloaded.add(cleaned);
      }
    }
  }
  return unloaded;
}

function sessionCacheKey(tarsId: string, agentId: string, conversationId: string): string {
  return `${tarsId}:${agentId}:${conversationId}`;
}

function readSessionPlan(
  tarsId: string,
  agentId: string,
  conversationId: string | null | undefined,
  catalogHash: string,
): TarsToolRecommendation | null {
  if (!conversationId || conversationId === Constants.NEW_CONVO) {
    return null;
  }
  const key = sessionCacheKey(tarsId, agentId, conversationId);
  const entry = sessionPlanCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.updatedAt > SESSION_CACHE_TTL_MS || entry.catalogHash !== catalogHash) {
    sessionPlanCache.delete(key);
    return null;
  }
  return entry.recommendation;
}

function writeSessionPlan(
  tarsId: string,
  agentId: string,
  conversationId: string | null | undefined,
  catalogHash: string,
  recommendation: TarsToolRecommendation,
  discoveredTools: readonly string[] = [],
): void {
  if (!conversationId || conversationId === Constants.NEW_CONVO) {
    return;
  }
  if (
    recommendation.shadow_mode ||
    recommendation.is_substantive === false ||
    deferralSkippedRecommendations.has(recommendation)
  ) {
    return;
  }
  if (recommendation.mode !== 'filtered' && !recommendation.sop_context?.trim()) {
    return;
  }
  const mergedTools =
    recommendation.mode === 'filtered'
      ? sortNames(new Set([...(recommendation.recommended_tools ?? []), ...discoveredTools]))
      : [];
  const nextUnloadedMap =
    recommendation.mode === 'filtered' && discoveredTools.length > 0
      ? removeToolsFromCapabilityMap(
          recommendation.unloaded_capability_map,
          new Set(discoveredTools),
        )
      : recommendation.unloaded_capability_map;
  const key = sessionCacheKey(tarsId, agentId, conversationId);
  if (sessionPlanCache.has(key)) {
    sessionPlanCache.delete(key);
  } else if (sessionPlanCache.size >= SESSION_CACHE_MAX_ENTRIES) {
    const oldest = sessionPlanCache.keys().next().value;
    if (oldest !== undefined) {
      sessionPlanCache.delete(oldest);
    }
  }
  const nextAudit =
    recommendation.audit && recommendation.mode === 'filtered' && discoveredTools.length > 0
      ? {
          ...recommendation.audit,
          recommended_tools: mergedTools,
          bound_schema_tokens: undefined,
          injected_context_tokens_est: undefined,
          saved_schema_tokens_est: undefined,
        }
      : recommendation.audit;
  sessionPlanCache.set(key, {
    catalogHash,
    recommendation: {
      ...recommendation,
      recommended_tools: mergedTools,
      unloaded_capability_map: nextUnloadedMap,
      audit: nextAudit,
    },
    updatedAt: Date.now(),
  });
}

/** Removes a conversation's cached Turn-1 plan when deferral is skipped or invalidated. */
function deleteSessionPlan(
  tarsId: string | null | undefined,
  agentId: string | null | undefined,
  conversationId: string | null | undefined,
): void {
  const trimmedAgent = agentId?.trim();
  if (!tarsId || !trimmedAgent || !conversationId || conversationId === Constants.NEW_CONVO) {
    return;
  }
  sessionPlanCache.delete(sessionCacheKey(tarsId, trimmedAgent, conversationId));
}

/** Clears the in-memory session cache (for unit tests). */
export function resetTarsToolMemorySessionCache(): void {
  sessionPlanCache.clear();
}

const domainHeaders = (domainId?: string | null): Record<string, string> | undefined =>
  domainId ? { [DOMAIN_HEADER]: domainId } : undefined;

const READ_ONLY_PREFIX =
  /^(get|list|search|find|query|read|fetch|describe|show|check|lookup)[_.-]/i;
const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g;

function safeJsonStringify(value: unknown, fallback = '{}'): string {
  try {
    return JSON.stringify(value) ?? fallback;
  } catch {
    return fallback;
  }
}

function estimateSchemaTokens(def: LCTool): number {
  const serialized = safeJsonStringify(
    {
      name: def.name,
      description: def.description ?? '',
      parameters: def.parameters ?? {},
    },
    def.name,
  );
  return Math.max(1, Math.ceil(serialized.length / 4));
}

function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  const cjkCount = text.match(CJK_CHAR)?.length ?? 0;
  const nonCjkCount = text.length - cjkCount;
  return cjkCount + Math.ceil(nonCjkCount / 4);
}

function stripContextHeading(text: string, heading: string): string {
  return text.startsWith(heading) ? text.slice(heading.length) : text;
}

interface AnchorEntryLike {
  key?: unknown;
  value?: unknown;
}

/**
 * Reconstructs Turn 1's Tool Memory deferral set and runtime contexts from the persisted
 * `contextAnchor` at 0ms (zero network calls) so Turn 2..N stay byte-identical to Turn 1's
 * anchor without emitting spurious `<context_update>` tool schema dumps or SOP removals.
 */
function restoreAnchoredToolRecommendation(
  contextAnchor: readonly unknown[],
  summary: TarsToolCatalogSummary,
  toolDefinitions: readonly LCTool[],
  config: TTarsToolMemoryConfig,
): TarsToolRecommendation | null {
  const runtimeSopKey = `${RUNTIME_ANCHOR_PREFIX}${SOP_CONTEXT_KEY}`;
  const runtimeMapKey = `${RUNTIME_ANCHOR_PREFIX}${CAPABILITY_MAP_CONTEXT_KEY}`;

  let storedSop = '';
  let storedMap = '';
  let hasToolMemoryAnchor = false;
  const anchoredToolNames = new Set<string>();

  for (const raw of contextAnchor) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const entry = raw as AnchorEntryLike;
    if (typeof entry.key !== 'string' || typeof entry.value !== 'string') {
      continue;
    }
    if (entry.key === runtimeSopKey) {
      storedSop = stripContextHeading(entry.value, SOP_CONTEXT_HEADING);
      hasToolMemoryAnchor = true;
      continue;
    }
    if (entry.key === runtimeMapKey) {
      storedMap = stripContextHeading(entry.value, CAPABILITY_MAP_CONTEXT_HEADING);
      hasToolMemoryAnchor = true;
      continue;
    }
    if (entry.key.startsWith(TOOL_ANCHOR_PREFIX)) {
      try {
        const parsed = JSON.parse(entry.value) as { tools?: Array<{ name?: unknown }> };
        if (Array.isArray(parsed?.tools)) {
          for (const tool of parsed.tools) {
            if (typeof tool?.name === 'string' && tool.name) {
              anchoredToolNames.add(tool.name);
            }
          }
        }
      } catch {
        // Ignore non-JSON or unrecognized tool group entries cleanly.
      }
    }
  }

  if (!hasToolMemoryAnchor) {
    return null;
  }

  const availableSet = new Set(summary.availableToolNames);
  const restoredSet = new Set<string>();
  for (const name of anchoredToolNames) {
    if (availableSet.has(name)) {
      restoredSet.add(name);
    }
  }

  /**
   * Ungrouped tools (such as `tars_*` built-ins and TARS plugins) are not written into
   * `tool:*` anchor entries by `collectToolGroups`. Reconstruct which of them were bound on
   * Turn 1 as the complement of `runtime:tars_deferred_tool_map` so Turn 2..N never defer
   * previously bound `tars_*` tools or collapse filtered mode when only `tars_*` tools were bound.
   */
  if (storedMap) {
    const unloadedFromMap = parseUnloadedCapabilityMapTools(storedMap, availableSet);
    for (const def of toolDefinitions) {
      if (
        availableSet.has(def.name) &&
        getToolGroupKey(def) == null &&
        !unloadedFromMap.has(def.name)
      ) {
        restoredSet.add(def.name);
      }
    }
  }

  const restoredTools = sortNames(restoredSet);
  const isFiltered = Boolean(storedMap) && restoredTools.length > 0 && !config.shadowMode;
  const boundSchemaTokens = isFiltered
    ? summary.tools
        .filter((t) => restoredSet.has(t.name))
        .reduce((acc, t) => acc + t.schema_tokens, 0)
    : summary.totalSchemaTokens;
  const injectedTokens = estimateInjectedContextTokens(
    storedSop,
    isFiltered ? storedMap : '',
    false,
  );

  return {
    enabled: true,
    needs_sync: false,
    is_substantive: true,
    mode: isFiltered ? 'filtered' : 'light',
    shadow_mode: false,
    recommended_tools: isFiltered ? restoredTools : [],
    matched_sops: [],
    sop_context: storedSop,
    unloaded_capability_map: isFiltered ? storedMap : '',
    audit: {
      retrieval_ms: 0,
      embedding_profile: null,
      track_b_backend: 'anchored_restored',
      baseline_schema_tokens: summary.totalSchemaTokens,
      bound_schema_tokens: boundSchemaTokens,
      injected_context_tokens_est: injectedTokens,
      saved_schema_tokens_est: summary.totalSchemaTokens - boundSchemaTokens - injectedTokens,
    },
  };
}

function estimateInjectedContextTokens(
  sopContext: unknown,
  unloadedMap: unknown,
  shadowMode: boolean,
): number {
  let total = 0;
  const sop = typeof sopContext === 'string' ? sopContext.trim() : '';
  if (sop) {
    total += estimateTextTokens(`${SOP_CONTEXT_HEADING}${sop}`);
  }
  const capabilityMap = !shadowMode && typeof unloadedMap === 'string' ? unloadedMap.trim() : '';
  if (capabilityMap) {
    total += estimateTextTokens(`${CAPABILITY_MAP_CONTEXT_HEADING}${capabilityMap}`);
  }
  return total;
}

function inferNamespace(def: LCTool): string {
  if (def.serverName) {
    return def.serverName.toLowerCase();
  }
  const delimiter = Constants.mcp_delimiter;
  if (def.name.includes(delimiter)) {
    return def.name.split(delimiter).pop()?.toLowerCase() || 'mcp';
  }
  const head = def.name.split(/[_.:-]+/)[0];
  return head ? head.toLowerCase() : 'general';
}

/** Deterministic catalog hash and token estimate across deferrable agent tools. */
export function computeToolCatalogSummary(
  toolDefinitions: readonly LCTool[],
): TarsToolCatalogSummary {
  const deferrable = toolDefinitions.filter((def) => isDeferrableToolName(def.name));
  const byName = new Map(deferrable.map((def) => [def.name, def]));
  const orderedNames = sortNames(byName.keys());
  const hash = createHash('sha256');
  const tools: TarsToolCatalogItem[] = [];
  let totalSchemaTokens = 0;

  for (const name of orderedNames) {
    const def = byName.get(name)!;
    const schemaTokens = estimateSchemaTokens(def);
    totalSchemaTokens += schemaTokens;
    const description = (def.description ?? '').trim();
    hash.update(name);
    hash.update('\0');
    hash.update(description);
    hash.update('\0');
    hash.update(safeJsonStringify(def.parameters ?? {}));
    hash.update('\n');
    tools.push({
      name,
      description: description.slice(0, 2000),
      schema_tokens: schemaTokens,
      namespace: inferNamespace(def),
      is_read_only: READ_ONLY_PREFIX.test(name),
      is_core: false,
    });
  }

  return {
    catalogHash: hash.digest('hex').slice(0, 32),
    toolCount: tools.length,
    totalSchemaTokens,
    availableToolNames: orderedNames,
    tools,
  };
}

function buildEmptyAudit(
  skippedReason: string | null,
  totalTools: number,
  totalSchemaTokens: number,
  shadowMode = false,
): TTarsToolMemoryAudit {
  return {
    mode: skippedReason === 'disabled' ? 'disabled' : 'skipped',
    shadow_mode: shadowMode,
    skipped_reason: skippedReason,
    embedding_profile: null,
    retrieval_ms: null,
    total_tools: totalTools,
    bound_tools: totalTools,
    deferred_tools: 0,
    baseline_schema_tokens: totalSchemaTokens,
    bound_schema_tokens: totalSchemaTokens,
    injected_context_tokens_est: 0,
    saved_schema_tokens_est: 0,
    matched_sop_ids: [],
    tool_search_calls: 0,
    load_all_triggered: false,
    discovered_tools: [],
  };
}

function scheduleBackgroundCatalogSync(params: {
  tarsId: string;
  agentId: string;
  domainId?: string | null;
  modelName?: string | null;
  summary: TarsToolCatalogSummary;
}): void {
  const key = `${params.agentId}:${params.summary.catalogHash}`;
  if (inflightSyncs.has(key)) {
    return;
  }
  inflightSyncs.add(key);
  tarsFetch<TarsEnvelope<{ indexed_count?: number; group_count?: number; vector_status?: string }>>(
    '/api/tool-memory/tools/sync',
    {
      method: 'POST',
      body: {
        agent_id: params.agentId,
        catalog_hash: params.summary.catalogHash,
        tools: params.summary.tools,
        ...(params.modelName ? { model_name: params.modelName } : {}),
      },
      headers: domainHeaders(params.domainId),
      asUser: params.tarsId,
      timeoutMs: 90_000,
    },
  )
    .then((reply) => {
      logger.info(
        `[tars-tool-memory] event=catalog_sync_completed agent_id=${params.agentId} catalog_hash=${params.summary.catalogHash} indexed_count=${reply?.data?.indexed_count ?? params.summary.toolCount} group_count=${reply?.data?.group_count ?? 0} vector_status=${reply?.data?.vector_status ?? 'unknown'}`,
      );
    })
    .catch((error) => {
      logger.warn('[tars-tool-memory] event=catalog_sync_failed', getSafeErrorMetadata(error));
    })
    .finally(() => {
      inflightSyncs.delete(key);
    });
}

export interface PrimeToolRecommendationParams {
  agentId?: string | null;
  conversationId?: string | null;
  model?: string | null;
  toolDefinitions: readonly LCTool[];
  yamlConfig?: Partial<TTarsToolMemoryConfig> | null;
  /** False when initializing a handoff target or subagent on the same Express request. */
  isPrimary?: boolean;
}

export type TarsToolMemoryRequest = TarsMemoryRequest &
  TarsReplayRequest & {
    config?: (TarsMemoryRequest['config'] & PromptCacheConfig) | null;
    resolvedConversation?: {
      contextAnchor?: readonly unknown[] | null;
      tarsReplayOf?: string | null;
    } | null;
  };

/**
 * Defensively normalizes the remote `/api/tool-memory/recommend` payload so malformed fields
 * from proxy/version mismatches degrade safely instead of throwing on the chat hot path.
 */
function normalizeRecommendation(raw: unknown): TarsToolRecommendation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled !== false;
  const needsSync = obj.needs_sync === true;
  const isSubstantive = obj.is_substantive !== false;
  const rawMode = obj.mode;
  const validMode =
    rawMode === 'light' || rawMode === 'filtered' || rawMode === 'disabled' ? rawMode : null;
  if (enabled && !needsSync && isSubstantive && !validMode) {
    return null;
  }
  const recommendedTools = Array.isArray(obj.recommended_tools)
    ? obj.recommended_tools.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0,
      )
    : [];
  const strList = (v: unknown): string[] | undefined =>
    Array.isArray(v)
      ? v.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : undefined;
  const matchedSops: TTarsMatchedSop[] = Array.isArray(obj.matched_sops)
    ? obj.matched_sops
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            typeof (item as Record<string, unknown>).id === 'string' &&
            Boolean(((item as Record<string, unknown>).id as string).trim()),
        )
        .map((item) => {
          const description = typeof item.description === 'string' ? item.description : undefined;
          const triggers = strList(item.triggers);
          const tools = strList(item.tools);
          const workflowSteps = strList(item.workflow_steps);
          return {
            id: item.id as string,
            name: typeof item.name === 'string' ? item.name : '',
            ...(description ? { description } : {}),
            ...(triggers?.length ? { triggers } : {}),
            ...(tools?.length ? { tools } : {}),
            ...(workflowSteps?.length ? { workflow_steps: workflowSteps } : {}),
          };
        })
    : [];
  const rawAudit =
    obj.audit && typeof obj.audit === 'object' && !Array.isArray(obj.audit)
      ? (obj.audit as Record<string, unknown>)
      : undefined;
  const finiteNum = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  const audit: TarsToolRecommendation['audit'] = rawAudit
    ? {
        retrieval_ms: finiteNum(rawAudit.retrieval_ms) ?? null,
        embedding_profile:
          typeof rawAudit.embedding_profile === 'string' ? rawAudit.embedding_profile : null,
        track_b_backend:
          typeof rawAudit.track_b_backend === 'string' ? rawAudit.track_b_backend : undefined,
        track_a_sops: strList(rawAudit.track_a_sops),
        track_b_hits: strList(rawAudit.track_b_hits),
        track_a_tools: strList(rawAudit.track_a_tools),
        track_b_tools: strList(rawAudit.track_b_tools),
        intersection_tools: strList(rawAudit.intersection_tools),
        sop_only_tools: strList(rawAudit.sop_only_tools),
        search_only_tools: strList(rawAudit.search_only_tools),
        core_tools: strList(rawAudit.core_tools),
        recommended_tools: strList(rawAudit.recommended_tools),
        baseline_schema_tokens: finiteNum(rawAudit.baseline_schema_tokens),
        bound_schema_tokens: finiteNum(rawAudit.bound_schema_tokens),
        injected_context_tokens_est: finiteNum(rawAudit.injected_context_tokens_est),
        saved_schema_tokens_est: finiteNum(rawAudit.saved_schema_tokens_est),
      }
    : undefined;
  return {
    enabled,
    needs_sync: needsSync,
    is_substantive: isSubstantive,
    mode: validMode ?? 'disabled',
    shadow_mode: obj.shadow_mode === true,
    recommended_tools: recommendedTools,
    matched_sops: matchedSops,
    sop_context: typeof obj.sop_context === 'string' ? obj.sop_context : '',
    unloaded_capability_map:
      typeof obj.unloaded_capability_map === 'string' ? obj.unloaded_capability_map : '',
    audit,
  };
}

/**
 * Calls pwc_tars `/api/tool-memory/recommend` on the first substantive turn.
 * On anchored multi-turn continuations (Turn 2..N), restores Turn 1's anchored deferral set and
 * runtime contexts at 0ms so `prepareTurnContext` emits zero `<context_update>` diffs and keeps
 * Prompt Caching intact. Always fail-soft: errors, timeouts, or 503 never fail the turn.
 */
export async function primeTarsToolRecommendation(
  req: TarsToolMemoryRequest | null | undefined,
  params: PrimeToolRecommendationParams,
): Promise<TarsToolRecommendation | null> {
  if (!req) {
    return null;
  }

  const startedAt = Date.now();
  const isPrimary = params.isPrimary !== false;
  let summary: TarsToolCatalogSummary = {
    catalogHash: '',
    toolCount: 0,
    totalSchemaTokens: 0,
    availableToolNames: [],
    tools: [],
  };
  let config: TTarsToolMemoryConfig | null = null;

  try {
    summary = computeToolCatalogSummary(params.toolDefinitions);
    config = await resolveTarsToolMemoryRuntimeConfig(params.yamlConfig);

    const recordSkip = (reason: string): null => {
      logger.debug(
        `[tars-tool-memory] event=recommend_skipped reason=${reason} agent_id=${params.agentId ?? 'none'} conversation_id=${params.conversationId ?? 'new'} tool_count=${summary.toolCount} schema_tokens=${summary.totalSchemaTokens}`,
      );
      setTurnState(
        req,
        params.agentId,
        {
          recommendation: null,
          config: config!,
          catalogHash: summary.catalogHash,
          audit: buildEmptyAudit(
            reason,
            summary.toolCount,
            summary.totalSchemaTokens,
            config!.shadowMode,
          ),
        },
        isPrimary,
      );
      return null;
    };

    if (!config.enabled || !isTarsConfigured()) {
      return recordSkip('disabled');
    }
    const tarsId = req.user?.tarsId;
    if (!tarsId) {
      return recordSkip('unlinked_user');
    }
    const agentId = params.agentId?.trim();
    if (!agentId || agentId.startsWith('ephemeral')) {
      return recordSkip('ephemeral_agent');
    }
    const query = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!query) {
      return recordSkip('empty_query');
    }
    if (req.body?.compact === true) {
      return recordSkip('compact');
    }
    if (isTemporaryChat(req)) {
      return recordSkip('temporary_chat');
    }
    if (readMemoryReader(req) === 'key') {
      return recordSkip('api_key');
    }
    if (tarsReplaySource(req) != null) {
      return recordSkip('replay');
    }

    /** Protect Prompt Caching: Turn 2..N of the primary agent with an existing contextAnchor skip
     *  remote routing, restoring Turn 1's anchored Tool Memory state locally when present so live
     *  state matches the anchor with zero `<context_update>` tool schema dumps or SOP removals.
     *  Handoff targets / subagents (`isPrimary === false`) do not share the primary anchor. */
    const anchor = req.resolvedConversation?.contextAnchor;
    const hasExistingAnchor =
      isPrimary && isStableContextEnabled(req.config) && Array.isArray(anchor) && anchor.length > 0;
    if (hasExistingAnchor) {
      const restored = restoreAnchoredToolRecommendation(
        anchor,
        summary,
        params.toolDefinitions,
        config,
      );
      if (!restored) {
        return recordSkip('anchored_turn');
      }
      // `contextAnchor` stores rendered SOP text without SOP IDs; recover matching SOP metadata
      // from the per-process session cache when available so Turn 2+ fallback absorption and
      // Execution Details retain the active Turn-1 SOP IDs without altering the anchor.
      const cachedForAnchor = readSessionPlan(
        tarsId,
        agentId,
        params.conversationId,
        summary.catalogHash,
      );
      const sameAnchoredSop =
        Boolean(restored.sop_context.trim()) &&
        cachedForAnchor != null &&
        cachedForAnchor.sop_context.trim() === restored.sop_context.trim();
      const anchoredMatchedSops = sameAnchoredSop ? (cachedForAnchor.matched_sops ?? []) : [];
      const anchoredMatchedSopIds = anchoredMatchedSops.map((s) => s.id).filter(Boolean);
      const restoredWithSops: TarsToolRecommendation =
        anchoredMatchedSops.length > 0
          ? { ...restored, matched_sops: anchoredMatchedSops }
          : restored;
      const restoredAudit: TTarsToolMemoryAudit = {
        mode: restored.mode,
        shadow_mode: config.shadowMode,
        skipped_reason: 'anchored_restored',
        embedding_profile: null,
        retrieval_ms: 0,
        total_tools: summary.toolCount,
        bound_tools:
          restored.mode === 'filtered' ? restored.recommended_tools.length : summary.toolCount,
        deferred_tools:
          restored.mode === 'filtered'
            ? Math.max(0, summary.toolCount - restored.recommended_tools.length)
            : 0,
        baseline_schema_tokens: restored.audit?.baseline_schema_tokens ?? summary.totalSchemaTokens,
        bound_schema_tokens: restored.audit?.bound_schema_tokens ?? summary.totalSchemaTokens,
        injected_context_tokens_est: restored.audit?.injected_context_tokens_est ?? 0,
        saved_schema_tokens_est: restored.audit?.saved_schema_tokens_est ?? 0,
        matched_sop_ids: anchoredMatchedSopIds,
        ...(anchoredMatchedSops.length ? { matched_sops: anchoredMatchedSops } : {}),
        recommended_tools: restored.mode === 'filtered' ? restored.recommended_tools : undefined,
        tool_search_calls: 0,
        load_all_triggered: false,
        discovered_tools: [],
      };
      setTurnState(
        req,
        agentId,
        {
          recommendation: restoredWithSops,
          config,
          catalogHash: summary.catalogHash,
          audit: restoredAudit,
        },
        isPrimary,
      );
      return restoredWithSops;
    }

    /** When `stableContext` is off, reuse Turn 1's cached plan (plus discovered tools) for Turn 2..N. */
    const cachedPlan = readSessionPlan(tarsId, agentId, params.conversationId, summary.catalogHash);
    if (cachedPlan) {
      const effectiveShadow = config.shadowMode || cachedPlan.shadow_mode === true;
      const boundSchemaTokens =
        effectiveShadow || cachedPlan.mode !== 'filtered'
          ? summary.totalSchemaTokens
          : summary.tools
              .filter((t) => cachedPlan.recommended_tools.includes(t.name))
              .reduce((acc, t) => acc + t.schema_tokens, 0);
      const injectedTokens = estimateInjectedContextTokens(
        cachedPlan.sop_context,
        cachedPlan.unloaded_capability_map,
        effectiveShadow,
      );
      const savedSchemaTokens = summary.totalSchemaTokens - boundSchemaTokens - injectedTokens;
      const restoredAudit: TTarsToolMemoryAudit = {
        mode: cachedPlan.mode,
        shadow_mode: effectiveShadow,
        skipped_reason: 'session_cached',
        embedding_profile: cachedPlan.audit?.embedding_profile ?? null,
        retrieval_ms: 0,
        total_tools: summary.toolCount,
        bound_tools:
          cachedPlan.mode === 'filtered' && !effectiveShadow
            ? cachedPlan.recommended_tools.length
            : summary.toolCount,
        deferred_tools:
          cachedPlan.mode === 'filtered' && !effectiveShadow
            ? Math.max(0, summary.toolCount - cachedPlan.recommended_tools.length)
            : 0,
        baseline_schema_tokens: summary.totalSchemaTokens,
        bound_schema_tokens: boundSchemaTokens,
        injected_context_tokens_est: injectedTokens,
        saved_schema_tokens_est: savedSchemaTokens,
        matched_sop_ids: (cachedPlan.matched_sops ?? []).map((s) => s.id).filter(Boolean),
        ...(cachedPlan.matched_sops?.length ? { matched_sops: cachedPlan.matched_sops } : {}),
        track_a_tools: cachedPlan.audit?.track_a_tools,
        track_b_tools: cachedPlan.audit?.track_b_tools,
        intersection_tools: cachedPlan.audit?.intersection_tools,
        sop_only_tools: cachedPlan.audit?.sop_only_tools,
        search_only_tools: cachedPlan.audit?.search_only_tools,
        core_tools: cachedPlan.audit?.core_tools,
        recommended_tools: cachedPlan.recommended_tools,
        tool_search_calls: 0,
        load_all_triggered: false,
        discovered_tools: [],
      };
      // Carry the recomputed token breakdown onto `restoredRec.audit` so downstream deferral
      // synthesis reflects any Turn-1 discovered tools instead of reverting to stale Turn-1 values.
      const restoredRec: TarsToolRecommendation = {
        ...cachedPlan,
        shadow_mode: effectiveShadow,
        audit: {
          ...cachedPlan.audit,
          baseline_schema_tokens: summary.totalSchemaTokens,
          bound_schema_tokens: boundSchemaTokens,
          injected_context_tokens_est: injectedTokens,
          saved_schema_tokens_est: savedSchemaTokens,
          recommended_tools: cachedPlan.recommended_tools,
        },
      };
      setTurnState(
        req,
        agentId,
        {
          recommendation: restoredRec,
          config,
          catalogHash: summary.catalogHash,
          audit: restoredAudit,
        },
        isPrimary,
      );
      return restoredRec;
    }

    const resolvedModelName = params.model
      ? await resolveLangflowModelName(params.model, 'tars-tool-memory')
      : undefined;

    const reply = await tarsFetch<TarsEnvelope<TarsToolRecommendation>>(
      '/api/tool-memory/recommend',
      {
        method: 'POST',
        body: {
          agent_id: agentId,
          conversation_id:
            params.conversationId && params.conversationId !== Constants.NEW_CONVO
              ? params.conversationId
              : undefined,
          query: query.slice(0, MAX_RECOMMEND_QUERY_CHARS),
          catalog_hash: summary.catalogHash,
          tool_count: summary.toolCount,
          total_schema_tokens: summary.totalSchemaTokens,
          available_tool_names: summary.availableToolNames,
          max_tools: config.maxInitialTools,
          token_budget: config.maxInitialSchemaTokens,
          ...(resolvedModelName ? { model_name: resolvedModelName } : {}),
        },
        headers: domainHeaders(req.body?.domain_id),
        timeoutMs: config.recommendTimeoutMs + 350,
        asUser: tarsId,
      },
    );

    const data = normalizeRecommendation(reply?.data);
    if (!data) {
      return recordSkip(reply?.data == null ? 'disabled_remote' : 'invalid_payload');
    }
    if (data.enabled === false) {
      return recordSkip('disabled_remote');
    }

    if (data.needs_sync) {
      const elapsedMs = Date.now() - startedAt;
      logger.warn(
        `[tars-tool-memory] event=recommend_fallback reason=needs_sync agent_id=${agentId} conversation_id=${params.conversationId ?? 'new'} elapsed_ms=${elapsedMs}`,
      );
      scheduleBackgroundCatalogSync({
        tarsId,
        agentId,
        domainId: req.body?.domain_id,
        modelName: resolvedModelName,
        summary,
      });
      setTurnState(
        req,
        agentId,
        {
          recommendation: null,
          config,
          catalogHash: summary.catalogHash,
          audit: buildEmptyAudit(
            'needs_sync',
            summary.toolCount,
            summary.totalSchemaTokens,
            data.shadow_mode,
          ),
        },
        isPrimary,
      );
      return null;
    }

    /** Delayed Lock-in: skip deferral and SOP injection on greetings / non-substantive turns. */
    if (data.is_substantive === false) {
      return recordSkip('non_substantive');
    }

    const effectiveShadow = config.shadowMode || data.shadow_mode === true;
    const matchedSopIds = (data.matched_sops ?? []).map((s) => s.id).filter(Boolean);
    const baselineSchemaTokens = data.audit?.baseline_schema_tokens ?? summary.totalSchemaTokens;
    const boundSchemaTokens =
      effectiveShadow || data.mode !== 'filtered'
        ? baselineSchemaTokens
        : (data.audit?.bound_schema_tokens ?? baselineSchemaTokens);
    const sameShadowAsRemote = effectiveShadow === (data.shadow_mode === true);
    const injectedContextTokens =
      sameShadowAsRemote && typeof data.audit?.injected_context_tokens_est === 'number'
        ? data.audit.injected_context_tokens_est
        : estimateInjectedContextTokens(
            data.sop_context,
            data.unloaded_capability_map,
            effectiveShadow,
          );
    const savedSchemaTokens =
      sameShadowAsRemote && typeof data.audit?.saved_schema_tokens_est === 'number'
        ? data.audit.saved_schema_tokens_est
        : baselineSchemaTokens - boundSchemaTokens - injectedContextTokens;
    const audit: TTarsToolMemoryAudit = {
      mode: data.mode,
      shadow_mode: effectiveShadow,
      skipped_reason: null,
      embedding_profile: data.audit?.embedding_profile ?? null,
      retrieval_ms: data.audit?.retrieval_ms ?? Date.now() - startedAt,
      total_tools: summary.toolCount,
      bound_tools: summary.toolCount,
      deferred_tools: 0,
      baseline_schema_tokens: baselineSchemaTokens,
      bound_schema_tokens: boundSchemaTokens,
      injected_context_tokens_est: injectedContextTokens,
      saved_schema_tokens_est: savedSchemaTokens,
      matched_sop_ids: matchedSopIds,
      ...(data.matched_sops?.length ? { matched_sops: data.matched_sops } : {}),
      track_a_tools: data.audit?.track_a_tools,
      track_b_tools: data.audit?.track_b_tools,
      intersection_tools: data.audit?.intersection_tools,
      sop_only_tools: data.audit?.sop_only_tools,
      search_only_tools: data.audit?.search_only_tools,
      core_tools: data.audit?.core_tools,
      recommended_tools: data.recommended_tools,
      tool_search_calls: 0,
      load_all_triggered: false,
      discovered_tools: [],
    };
    const finalRecommendation = { ...data, shadow_mode: effectiveShadow };
    setTurnState(
      req,
      agentId,
      {
        recommendation: finalRecommendation,
        config,
        catalogHash: summary.catalogHash,
        audit,
      },
      isPrimary,
    );
    const availableSet = new Set(summary.availableToolNames);
    const hasMatchingFilteredTools =
      finalRecommendation.mode !== 'filtered' ||
      finalRecommendation.recommended_tools.some((name) => availableSet.has(name));
    if (hasMatchingFilteredTools) {
      writeSessionPlan(
        tarsId,
        agentId,
        params.conversationId,
        summary.catalogHash,
        finalRecommendation,
      );
    }
    return finalRecommendation;
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    const errorType = error instanceof Error ? error.name : 'Error';
    const reason = errorType === 'AbortError' ? 'timeout' : 'request_failed';
    logger.warn(
      `[tars-tool-memory] event=recommend_fallback reason=${reason} agent_id=${params.agentId ?? 'none'} conversation_id=${params.conversationId ?? 'new'} elapsed_ms=${elapsedMs} error_type=${errorType}`,
    );
    if (config) {
      setTurnState(
        req,
        params.agentId,
        {
          recommendation: null,
          config,
          catalogHash: summary.catalogHash,
          audit: buildEmptyAudit(
            reason,
            summary.toolCount,
            summary.totalSchemaTokens,
            config.shadowMode,
          ),
        },
        isPrimary,
      );
    }
    return null;
  }
}

/**
 * Merges Tool Memory recommendations into `agent.tool_options` before `applyDeferredToolLoading`.
 * Respects `NON_DEFERRABLE_TOOL_NAMES` and preserves any explicit admin per-tool `defer_loading` option.
 */
export function synthesizeRecommendedDeferralOptions(params: {
  req?: object | null;
  agentId?: string | null;
  conversationId?: string | null;
  toolDefinitions: readonly LCTool[];
  existingToolOptions?: AgentToolOptions;
  recommendation: TarsToolRecommendation | null;
}): AgentToolOptions | undefined {
  const { req, toolDefinitions, existingToolOptions, recommendation } = params;
  if (!recommendation || recommendation.mode !== 'filtered') {
    return existingToolOptions;
  }
  const resetSkippedDeferral = () => {
    deferralSkippedRecommendations.add(recommendation);
    deleteSessionPlan(
      (req as TarsToolMemoryRequest | null | undefined)?.user?.tarsId,
      params.agentId,
      params.conversationId,
    );
    const state = getTurnState(req, params.agentId);
    if (!state) {
      return;
    }
    let deferrableCount = 0;
    let deferrableTokens = 0;
    for (const def of toolDefinitions) {
      if (isDeferrableToolName(def.name)) {
        deferrableCount += 1;
        deferrableTokens += estimateSchemaTokens(def);
      }
    }
    const baselineTokens =
      state.audit.baseline_schema_tokens ??
      recommendation.audit?.baseline_schema_tokens ??
      deferrableTokens;
    const sopOnlyTokens = estimateInjectedContextTokens(recommendation.sop_context, '', true);
    state.audit.bound_tools = deferrableCount;
    state.audit.deferred_tools = 0;
    state.audit.baseline_schema_tokens = baselineTokens;
    state.audit.bound_schema_tokens = baselineTokens;
    state.audit.injected_context_tokens_est = sopOnlyTokens;
    state.audit.saved_schema_tokens_est = -sopOnlyTokens;
  };

  const recommendedList = Array.isArray(recommendation.recommended_tools)
    ? recommendation.recommended_tools.filter((name): name is string => typeof name === 'string')
    : [];
  const recommendedSet = new Set(recommendedList);
  if (recommendedSet.size === 0) {
    resetSkippedDeferral();
    return existingToolOptions;
  }
  // Never defer 100% of deferrable tools when recommended names are stale or mismatched.
  const matchedDeferrableCount = toolDefinitions.reduce(
    (count, def) =>
      count + (isDeferrableToolName(def.name) && recommendedSet.has(def.name) ? 1 : 0),
    0,
  );
  if (matchedDeferrableCount === 0) {
    resetSkippedDeferral();
    logger.warn(
      `[tars-tool-memory] event=deferral_skipped reason=no_matching_tools agent_id=${params.agentId ?? 'none'} conversation_id=${params.conversationId ?? 'new'}`,
    );
    return existingToolOptions;
  }

  const nextOptions: AgentToolOptions = { ...(existingToolOptions ?? {}) };
  let boundCount = 0;
  let deferredCount = 0;
  let adminOverrideCount = 0;
  let deferrableBaselineTokens = 0;
  let deferrableBoundTokens = 0;

  if (!recommendation.shadow_mode) {
    for (const def of toolDefinitions) {
      // Only deferrable tools are counted in `total_tools`, so keep `bound_tools + deferred_tools === total_tools`.
      if (!isDeferrableToolName(def.name)) {
        continue;
      }
      const toolTokens = estimateSchemaTokens(def);
      deferrableBaselineTokens += toolTokens;
      const existing = existingToolOptions?.[def.name];
      if (existing?.defer_loading !== undefined) {
        adminOverrideCount += 1;
        if (existing.defer_loading) {
          deferredCount += 1;
        } else {
          boundCount += 1;
          deferrableBoundTokens += toolTokens;
        }
        continue;
      }
      const shouldDefer = !recommendedSet.has(def.name);
      nextOptions[def.name] = { ...(existing ?? {}), defer_loading: shouldDefer };
      if (shouldDefer) {
        deferredCount += 1;
      } else {
        boundCount += 1;
        deferrableBoundTokens += toolTokens;
      }
    }
  } else {
    deferredCount = 0;
    for (const def of toolDefinitions) {
      if (isDeferrableToolName(def.name)) {
        boundCount += 1;
        const toolTokens = estimateSchemaTokens(def);
        deferrableBaselineTokens += toolTokens;
        deferrableBoundTokens += toolTokens;
      }
    }
  }

  const state = getTurnState(req, params.agentId);
  const injectedTokens =
    state?.audit.injected_context_tokens_est ??
    recommendation.audit?.injected_context_tokens_est ??
    estimateInjectedContextTokens(
      recommendation.sop_context,
      recommendation.unloaded_capability_map,
      recommendation.shadow_mode,
    );
  // When admin per-tool `defer_loading` overrides altered which tools stay bound, recompute
  // schema token totals locally because pwc_tars's audit estimate reflects only recommended_tools.
  const baselineSchemaTokens =
    adminOverrideCount > 0
      ? deferrableBaselineTokens
      : (recommendation.audit?.baseline_schema_tokens ??
        state?.audit.baseline_schema_tokens ??
        deferrableBaselineTokens);
  let boundSchemaTokens: number;
  if (recommendation.shadow_mode) {
    boundSchemaTokens = baselineSchemaTokens;
  } else if (adminOverrideCount > 0) {
    boundSchemaTokens = deferrableBoundTokens;
  } else {
    boundSchemaTokens = recommendation.audit?.bound_schema_tokens ?? deferrableBoundTokens;
  }
  const netSavedTokens = baselineSchemaTokens - boundSchemaTokens - injectedTokens;

  if (state) {
    state.audit.bound_tools = boundCount;
    state.audit.deferred_tools = deferredCount;
    state.audit.baseline_schema_tokens = baselineSchemaTokens;
    state.audit.bound_schema_tokens = boundSchemaTokens;
    state.audit.injected_context_tokens_est = injectedTokens;
    state.audit.saved_schema_tokens_est = netSavedTokens;
  }

  logger.info(
    `[tars-tool-memory] event=deferral_applied agent_id=${params.agentId ?? 'none'} conversation_id=${params.conversationId ?? 'new'} shadow_mode=${recommendation.shadow_mode} bound_count=${boundCount} deferred_count=${deferredCount} admin_override_count=${adminOverrideCount} baseline_schema_tokens=${baselineSchemaTokens} bound_schema_tokens=${boundSchemaTokens} injected_context_tokens_est=${injectedTokens} saved_schema_tokens_est=${netSavedTokens} sop_injected=${typeof recommendation.sop_context === 'string' && recommendation.sop_context.trim().length > 0}`,
  );

  return recommendation.shadow_mode ? existingToolOptions : nextOptions;
}

/**
 * Resolves effective deferral flag and `tool_options` for `initializeAgent`.
 * Tool Memory filtered mode (non-shadow) activates deferred tool loading even when the endpoint's
 * global `deferred_tools` capability flag is not explicitly listed.
 */
export function resolveTarsToolMemoryDeferral(params: {
  req?: object | null;
  agentId?: string | null;
  conversationId?: string | null;
  toolDefinitions: readonly LCTool[];
  existingToolOptions?: AgentToolOptions;
  deferralEnabled: boolean;
  recommendation: TarsToolRecommendation | null;
}): { effectiveDeferralEnabled: boolean; effectiveToolOptions: AgentToolOptions | undefined } {
  const { deferralEnabled, recommendation, existingToolOptions } = params;
  try {
    const toolMemoryDeferralActive =
      recommendation?.mode === 'filtered' && !recommendation.shadow_mode;
    const effectiveToolOptions =
      recommendation && (deferralEnabled || recommendation.mode === 'filtered')
        ? synthesizeRecommendedDeferralOptions({
            req: params.req,
            agentId: params.agentId,
            conversationId: params.conversationId,
            toolDefinitions: params.toolDefinitions,
            existingToolOptions,
            recommendation,
          })
        : existingToolOptions;
    const appliedDeferral =
      toolMemoryDeferralActive && effectiveToolOptions !== existingToolOptions;
    return {
      effectiveDeferralEnabled: deferralEnabled || appliedDeferral,
      effectiveToolOptions,
    };
  } catch (error) {
    logger.warn('[tars-tool-memory] event=deferral_resolve_failed', getSafeErrorMetadata(error));
    return { effectiveDeferralEnabled: deferralEnabled, effectiveToolOptions: existingToolOptions };
  }
}

/** Injects Soft Prior SOP guidance and unloaded tool capability map into `dynamicToolContextMap`. */
export function addTarsToolMemoryContext(
  agent: { dynamicToolContextMap?: Record<string, unknown> },
  recommendation: TarsToolRecommendation | null | undefined,
): void {
  if (!agent || !recommendation) {
    return;
  }
  try {
    const sop =
      typeof recommendation.sop_context === 'string' ? recommendation.sop_context.trim() : '';
    const capabilityMap =
      !recommendation.shadow_mode &&
      !deferralSkippedRecommendations.has(recommendation) &&
      typeof recommendation.unloaded_capability_map === 'string'
        ? recommendation.unloaded_capability_map.trim()
        : '';
    if (!sop && !capabilityMap) {
      return;
    }
    agent.dynamicToolContextMap ??= {};
    if (sop) {
      agent.dynamicToolContextMap[SOP_CONTEXT_KEY] = `${SOP_CONTEXT_HEADING}${sop}`;
    }
    if (capabilityMap) {
      agent.dynamicToolContextMap[CAPABILITY_MAP_CONTEXT_KEY] =
        `${CAPABILITY_MAP_CONTEXT_HEADING}${capabilityMap}`;
    }
  } catch (error) {
    logger.warn('[tars-tool-memory] event=context_inject_failed', getSafeErrorMetadata(error));
  }
}

/** Enforces deployment memory content policy on injected SOP text; drops on refusal without failing turn. */
export function enforceTarsToolMemoryPolicy(
  agent: { dynamicToolContextMap?: Record<string, unknown> },
  inspectMemories: (memories: string[]) => void,
): void {
  const contextMap = agent.dynamicToolContextMap;
  const sop = contextMap?.[SOP_CONTEXT_KEY];
  if (!contextMap || typeof sop !== 'string') {
    return;
  }
  try {
    inspectMemories([sop]);
  } catch (error) {
    delete contextMap[SOP_CONTEXT_KEY];
    logger.warn(
      `[tars-tool-memory] event=sop_policy_dropped error_type=${error instanceof Error ? error.name : 'unknown'}`,
    );
  }
}

function extractDiscoveredToolNames(result: unknown): string[] {
  const artifact = Array.isArray(result) ? result[1] : undefined;
  const refs = (artifact as { tool_references?: Array<{ tool_name?: string }> } | undefined)
    ?.tool_references;
  if (!Array.isArray(refs)) {
    return [];
  }
  return refs
    .map((ref) => (typeof ref?.tool_name === 'string' ? ref.tool_name : ''))
    .filter(Boolean);
}

/**
 * Whether a search found nothing at all. An empty `tool_references` alone does not say so: the SDK
 * also leaves it empty for a server listing and for hits that are already loaded, which it reports
 * only in the artifact's `metadata.listing_mode` and the content's `found` count.
 */
function isToolSearchMiss(result: unknown): boolean {
  if (extractDiscoveredToolNames(result).length > 0) {
    return false;
  }
  if (!Array.isArray(result)) {
    return true;
  }
  const [content, artifact] = result as [
    unknown,
    { metadata?: { listing_mode?: boolean } } | null | undefined,
  ];
  if (artifact?.metadata?.listing_mode === true) {
    return false;
  }
  if (typeof content !== 'string') {
    return true;
  }
  try {
    const parsed = JSON.parse(content) as { found?: number } | null;
    return !(Number(parsed?.found) > 0);
  } catch {
    return true;
  }
}

/** Whether Tool Memory itself deferred tools this turn, so it owes the model a way back to them. */
function isToolMemoryFiltering(req?: object | null, agentId?: string | null): boolean {
  const audit = getTurnState(req, agentId)?.audit;
  return audit?.mode === 'filtered' && !audit.shadow_mode;
}

const TOOL_SEARCH_CONTINUE_DIRECT =
  '工具定義已載入完成，但尚未執行使用者任務。切勿現在停止或直接回覆使用者，請立刻直接呼叫上方已載入的工具來完成使用者的原始需求。(Tool definitions loaded only — the user request is NOT completed yet. Do NOT stop or reply now; immediately call the loaded tool(s) directly.)';

const TOOL_SEARCH_CONTINUE_DISPATCH =
  '工具定義已載入完成，但尚未執行使用者任務。切勿現在停止或直接回覆使用者，請立刻透過 call_tool 呼叫上方已載入的工具來完成使用者的原始需求。(Tool definitions loaded only — the user request is NOT completed yet. Do NOT stop or reply now; immediately invoke the loaded tool(s) via call_tool.)';

const TOOL_SEARCH_RETRY_GUIDANCE =
  '未找到符合關鍵字的工具，使用者任務尚未完成。切勿直接結束，請換較短的英文關鍵字重試 tool_search，或以 load_all=true 展開全部工具。(No matching tools found — task is NOT complete. Retry tool_search with shorter English keywords or load_all=true.)';

const TOOL_SEARCH_LISTING_CONTINUATION =
  ' 切勿在此停止回覆；請先以工具名稱呼叫 tool_search 載入所需工具，再立刻執行該工具完成使用者需求。';

/**
 * Clarifies inside the `tool_search` ToolMessage JSON that schema loading is only an
 * intermediate step, preventing local/reasoning models (e.g. Qwen3.6 without replayed thinking)
 * from treating `"status": "loaded"` as task completion. Preserves `artifact` and `tools` verbatim.
 */
function annotateToolSearchResult(
  result: unknown,
  {
    toolDispatch,
    discoveredTools,
  }: { toolDispatch?: ToolDispatchOptions | null; discoveredTools: readonly string[] },
): unknown {
  if (!Array.isArray(result) || typeof result[0] !== 'string') {
    return result;
  }
  const [content, artifact] = result;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return result;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return result;
  }
  const payload = parsed as Record<string, unknown>;
  if (payload.listing_mode === true) {
    payload.task_status = 'incomplete_listing_only';
    if (typeof payload.hint === 'string') {
      payload.hint = `${payload.hint}${TOOL_SEARCH_LISTING_CONTINUATION}`;
    } else {
      payload.next = TOOL_SEARCH_LISTING_CONTINUATION.trim();
    }
  } else if (discoveredTools.length > 0 || Number(payload.found) > 0) {
    payload.task_status = 'incomplete_tool_schemas_loaded_only';
    payload.next =
      toolDispatch != null ? TOOL_SEARCH_CONTINUE_DISPATCH : TOOL_SEARCH_CONTINUE_DIRECT;
  } else if (Number(payload.found) === 0) {
    payload.task_status = 'incomplete_no_matching_tools';
    payload.next = TOOL_SEARCH_RETRY_GUIDANCE;
  } else {
    return result;
  }
  return [JSON.stringify(payload, null, 2), artifact];
}

/**
 * Wraps the local `tool_search` instance to handle `load_all: true`, automatic full-expansion
 * fallback after repeated empty searches (only on turns Tool Memory filtered, so native deferral
 * keeps its upstream behavior), and Tool Memory audit telemetry.
 * Extracted so upstream `agents/turnContext/prepare.ts` keeps a minimal rebase seam.
 */
export function wrapTarsLocalToolSearch<T>(
  toolInstance: T,
  {
    toolRegistry,
    toolDispatch,
    req,
    agentId,
    conversationId,
  }: {
    toolRegistry: LCToolRegistry;
    toolDispatch?: ToolDispatchOptions | null;
    req?: object | null;
    agentId?: string | null;
    conversationId?: string | null;
  },
): T {
  const wrapped = toolInstance as unknown as {
    func?: (input: Record<string, unknown>, config?: unknown) => Promise<unknown>;
  };
  if (typeof wrapped?.func !== 'function') {
    return toolInstance;
  }

  const originalFunc = wrapped.func.bind(toolInstance);
  const counter = getTarsToolSearchCounter(req, agentId);
  const loadAllThreshold = getTarsToolMemoryLoadAllThreshold(req, agentId);

  wrapped.func = async (rawInput: Record<string, unknown>, config?: unknown) => {
    const startedAt = Date.now();
    const input =
      rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput) ? rawInput : {};
    counter.searchSeq += 1;
    const requestedLoadAll = input.load_all === true;
    const toolMemoryActive = isToolMemoryFiltering(req, agentId);
    let loadAllTriggered = requestedLoadAll;
    let result: unknown;

    const buildExpandAllInput = (): Record<string, unknown> => {
      // Drop `mcp_server` and `load_all` so an earlier/bad server filter cannot block full expansion.
      const rest = { ...input };
      delete rest.mcp_server;
      delete rest.load_all;
      return {
        ...rest,
        query: '',
        max_results: Math.max(LOAD_ALL_MAX_RESULTS, toolRegistry?.size ?? 0),
      };
    };

    if (requestedLoadAll) {
      counter.expandedAll = true;
      counter.consecutiveEmpty = 0;
      result = await originalFunc(buildExpandAllInput(), config);
    } else {
      result = await originalFunc(input, config);
      counter.consecutiveEmpty = isToolSearchMiss(result) ? counter.consecutiveEmpty + 1 : 0;
      const shouldExpandAll =
        !counter.expandedAll && counter.consecutiveEmpty >= loadAllThreshold && toolMemoryActive;
      if (shouldExpandAll) {
        try {
          result = await originalFunc(buildExpandAllInput(), config);
          loadAllTriggered = true;
          counter.expandedAll = true;
          counter.consecutiveEmpty = 0;
        } catch (error) {
          // The search itself succeeded, so its empty result still answers the model.
          logger.warn(
            `[tars-tool-memory] event=auto_expand_failed agent_id=${agentId ?? 'none'} error_type=${error instanceof Error ? error.name : 'unknown'}`,
          );
        }
      }
    }

    const discoveredTools = extractDiscoveredToolNames(result);
    if (toolMemoryActive || loadAllTriggered) {
      result = annotateToolSearchResult(result, { toolDispatch, discoveredTools });
    }

    try {
      noteTarsToolSearchCall(req, {
        agentId,
        conversationId,
        searchSeq: counter.searchSeq,
        loadAllTriggered,
        discoveredTools,
        dispatchMode: toolDispatch != null ? 'tool_dispatch' : 'override_next_turn',
        elapsedMs: Date.now() - startedAt,
      });
    } catch {
      // Telemetry failures must never interrupt tool execution.
    }
    return result;
  };

  return toolInstance;
}

/** Records a native `tool_search` invocation (including `load_all` safety expansion) on the turn audit. */
export function noteTarsToolSearchCall(
  req: object | null | undefined,
  info: {
    agentId?: string | null;
    conversationId?: string | null;
    searchSeq: number;
    loadAllTriggered: boolean;
    discoveredTools: string[];
    dispatchMode: 'tool_dispatch' | 'override_next_turn';
    elapsedMs: number;
  },
): void {
  const state = getTurnState(req, info.agentId);
  if (state) {
    state.audit.tool_search_calls += 1;
    if (info.loadAllTriggered) {
      state.audit.load_all_triggered = true;
    }
    const merged = new Set([...state.audit.discovered_tools, ...info.discoveredTools]);
    state.audit.discovered_tools = [...merged];
  }
  if ((state != null && state.audit.mode !== 'disabled') || info.loadAllTriggered) {
    logger.info(
      `[tars-tool-memory] event=tool_search_triggered agent_id=${info.agentId ?? 'none'} conversation_id=${info.conversationId ?? 'new'} search_seq=${info.searchSeq} load_all_triggered=${info.loadAllTriggered} discovered_count=${info.discoveredTools.length} discovered_tools=${info.discoveredTools.join(',') || 'none'} dispatch_mode=${info.dispatchMode} elapsed_ms=${info.elapsedMs}`,
    );
  }
}

export function getTarsToolMemoryAudit(
  req: object | null | undefined,
  agentId?: string | null,
): TTarsToolMemoryAudit | null {
  const state = getTurnState(req, agentId);
  if (!state) {
    return null;
  }
  if (state.audit.mode === 'disabled' && state.audit.skipped_reason === 'disabled') {
    return null;
  }
  return state.audit;
}

export function getTarsToolMemoryMatchedSopIds(
  req: object | null | undefined,
  agentId?: string | null,
): string[] {
  return getTurnState(req, agentId)?.audit.matched_sop_ids ?? [];
}

export function getTarsToolSearchCounter(
  req: object | null | undefined,
  agentId?: string | null,
): TarsToolSearchCounter {
  if (!req) {
    return { searchSeq: 0, consecutiveEmpty: 0, expandedAll: false };
  }
  let perAgent = searchStateByRequest.get(req);
  if (!perAgent) {
    perAgent = new Map<string, TarsToolSearchCounter>();
    searchStateByRequest.set(req, perAgent);
  }
  const key = resolveAgentStateKey(req, agentId);
  let counter = perAgent.get(key);
  if (!counter) {
    counter = { searchSeq: 0, consecutiveEmpty: 0, expandedAll: false };
    perAgent.set(key, counter);
  }
  return counter;
}

export function getTarsToolMemoryLoadAllThreshold(
  req: object | null | undefined,
  agentId?: string | null,
): number {
  return getTurnState(req, agentId)?.config.loadAllAfterSearches ?? 2;
}

export interface TarsToolMemoryLearnInput {
  agentId?: string | null;
  conversationId: string;
  messageId?: string | null;
  query: string;
  response: string;
  history: TarsHistoryMessage[];
  model?: string | null;
  domainId?: string | null;
  toolCalls: Array<{ name: string; ok?: boolean }>;
  failedToolCalls?: Array<{ name?: string }>;
  discoveredTools?: string[];
  yamlConfig?: Partial<TTarsToolMemoryConfig> | null;
}

/**
 * Hands a completed turn over to pwc_tars `POST /api/tool-memory/learn` (202 Accepted)
 * for background SOP distillation. Always fire-and-forget; never rejects.
 */
export async function scheduleTarsToolMemoryLearn(
  req: TarsTemporaryTurnFields & { user?: { tarsId?: string | null } | null },
  input: TarsToolMemoryLearnInput,
): Promise<void> {
  try {
    const tarsId = req.user?.tarsId;
    const agentId = input.agentId?.trim();
    if (!tarsId || !agentId || agentId.startsWith('ephemeral')) {
      return;
    }
    if (!input.query.trim() || !input.response.trim()) {
      return;
    }
    if (isTemporaryChat(req) || readMemoryReader(req) === 'key') {
      return;
    }
    const config = await resolveTarsToolMemoryRuntimeConfig(input.yamlConfig);
    if (!config.enabled) {
      return;
    }
    const audit = getTarsToolMemoryAudit(req, agentId);
    const discovered = [
      ...new Set([...(input.discoveredTools ?? []), ...(audit?.discovered_tools ?? [])]),
    ];
    // Persist Turn 1's plan (plus any discovered tools) under the real conversationId for Turn 2..N
    // when `promptCache.stableContext` is disabled.
    const turnState = getTurnState(req, agentId);
    if (turnState?.recommendation) {
      writeSessionPlan(
        tarsId,
        agentId,
        input.conversationId,
        turnState.catalogHash,
        turnState.recommendation,
        discovered,
      );
    }
    const reply = await tarsFetch<TarsEnvelope<{ scheduled?: boolean }>>('/api/tool-memory/learn', {
      method: 'POST',
      body: {
        agent_id: agentId,
        conversation_id: input.conversationId,
        message_id: input.messageId ?? undefined,
        query: input.query,
        response: input.response,
        history: input.history,
        tool_calls: input.toolCalls,
        failed_tool_calls: input.failedToolCalls ?? [],
        discovered_tools: discovered,
        matched_sop_ids: getTarsToolMemoryMatchedSopIds(req, agentId),
        model_name: await resolveLangflowModelName(input.model ?? undefined, 'tars-tool-memory'),
      },
      headers: domainHeaders(input.domainId),
      asUser: tarsId,
    });
    logger.info(
      `[tars-tool-memory] event=learn_scheduled agent_id=${agentId} conversation_id=${input.conversationId} tool_calls_count=${input.toolCalls.length} failed_count=${input.failedToolCalls?.length ?? 0} discovered_count=${discovered.length} scheduled=${reply?.data?.scheduled === true}`,
    );
  } catch (error) {
    logger.warn('[tars-tool-memory] event=learn_schedule_failed', getSafeErrorMetadata(error));
  }
}
