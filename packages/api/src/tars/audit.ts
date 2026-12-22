import { Readable } from 'stream';
import { logger } from '@librechat/data-schemas';
import {
  FileSources,
  splitMCPToolKey,
  stripAgentIdSuffix,
  isEphemeralAgentId,
  TARS_SWITCH_TOOLS,
  TARS_MIRROR_SOURCE,
  TARS_AUDIT_NO_AGENT,
  normalizeTarsMessageTrace,
  TARS_GENERAL_KNOWLEDGE_BASE_ID,
} from 'librechat-data-provider';
import type {
  TTarsAuditQuery,
  TTarsAuditReport,
  TTarsTraceNames,
  TTarsTraceAgent,
  TTarsTraceRow,
  TTarsAuditMessage,
  TTarsMessageTrace,
  TTarsTracePayload,
  TTarsAuditSummary,
  TTarsAuditFeedback,
  TTarsAuditAgentStat,
  TTarsAuditErrorBody,
  TTarsAuditErrorCode,
  TTarsAuditOptionsResponse,
  TTarsAgentKnowledgeBases,
} from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { StoredFileRef } from '~/storage/path';
import type { TarsAgentHistory } from './snapshot';
import type { TarsMcpTitles } from './trace';
import {
  tarsFetch,
  bearerHeaders,
  getTarsBaseUrl,
  TarsRequestError,
  readTarsErrorMessage,
  TARS_SECRET_MISSING_MESSAGE,
  TARS_NOT_CONFIGURED_MESSAGE,
} from './client';
import {
  toTarsTraceAgent,
  tarsLinkedAgentIds,
  tarsPickedSkillIds,
  tarsAgentSettingsAt,
} from './snapshot';
import { pipeTarsDownload, sendTarsFileStream, tarsAttachmentDisposition } from './files/route';
import { resolveDownloadPath } from '~/storage/path';

/**
 * A message audit row as pwc_tars sends it (`POST /api/settings/query_message_reports`
 * → `data[]`). pwc_tars joins `message`, `conversation`, `sys_user` and the
 * long-term memory tables, folds in the period's feedback, and reads `agent_id`
 * and the 知識庫檢索 switch off the mirrored trace; the agent's name and knowledge
 * bases live only in LibreChat. Its own `knowledge_base_name` is the conversation's
 * 專用腦's, which every chat run here is on, so it is replaced.
 */
type RawAuditMessage = Omit<
  TTarsAuditMessage,
  | 'agent_id'
  | 'agent_name'
  | 'conversation_is_deleted'
  | 'knowledge_base_ids'
  | 'knowledge_base_name'
  | 'uses_knowledge_search'
> & {
  agent_id?: string | null;
  /** Sent by a pwc_tars without the agent column; the conversation flag then falls back to it. */
  conversation_is_deleted?: boolean | null;
  domain_name?: string | null;
  knowledge_base_name?: string | null;
  /** Sent by a pwc_tars that reads the switch off the trace; older ones leave it out. */
  uses_knowledge_search?: boolean | null;
};

/** Filters the operator submits. Dates are `YYYY-MM-DD` in Asia/Taipei. */
export type TarsAuditQuery = TTarsAuditQuery;

/** A saved agent as the audit report names it. */
export interface TarsAuditAgentRef {
  id: string;
  name?: string | null;
  /** Its knowledge-base picks per tool; the report reads 知識庫檢索's. */
  tars_knowledge_bases?: TTarsAgentKnowledgeBases | null;
  /** The tools it carries; 知識庫檢索 is on while it carries that card's. */
  tools?: string[] | null;
}

/** Where the report looks agents up; LibreChat's agent store, supplied by the route. */
export interface TarsAuditAgentDirectory {
  /** The agents with these logical ids, or every agent when `ids` is omitted. */
  findAgents: (ids?: string[]) => Promise<TarsAuditAgentRef[]>;
}

interface TarsAuditEnvelope<T> {
  success?: boolean;
  data?: T;
}

interface RawReport {
  total_count?: number;
  data?: RawAuditMessage[];
  feedback_data?: TTarsAuditFeedback[];
}

/** pwc_tars sends numeric ids and, for a few rows, no id at all. */
interface RawOption {
  id?: string | number | null;
  name?: string | null;
  username?: string | null;
}

interface RawFilterOptions {
  users?: RawOption[];
  knowledge_bases?: RawOption[];
}

/**
 * A whole audit query can scan weeks of messages, so it gets far longer than the
 * shared default before the request is abandoned.
 */
const REPORT_TIMEOUT_MS = 120000;

/**
 * pwc_tars ids are numeric here but every picker compares them as strings.
 *
 * The name columns are nullable strings, so an unset one can arrive as `''`
 * rather than `null`; falling back only on nullish would leave a blank entry
 * sorting to the top of the picker.
 */
const toOptions = (rows: RawOption[] | undefined): { id: string; label: string }[] =>
  (rows ?? [])
    .filter((row) => row?.id != null)
    .map((row) => {
      const label = [row.name, row.username, String(row.id)].find(
        (candidate) => candidate != null && candidate.trim() !== '',
      );
      return { id: String(row.id), label: label ?? '' };
    });

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);

/**
 * pwc_tars's picker data for the audit page: every user, and the knowledge bases that
 * are enabled. Called as the acting admin, since pwc_tars gates it behind `@admin_required`.
 */
const fetchAuditPickerData = async (
  tarsId: string,
  baseUrl?: string,
): Promise<RawFilterOptions> => {
  const response = await tarsFetch<TarsAuditEnvelope<RawFilterOptions>>(
    '/api/settings/prepare_audit_data',
    { baseUrl, asUser: tarsId },
  );
  return response?.data ?? {};
};

/**
 * The users, agents and knowledge bases the filter bar offers. pwc_tars returns
 * every user regardless of status but only enabled knowledge bases, which
 * matches auditing: a disabled account's past messages still need to be
 * findable. Agents come from LibreChat, read alongside.
 */
export async function fetchTarsAuditFilterOptions(
  tarsId: string,
  directory: TarsAuditAgentDirectory,
  baseUrl?: string,
): Promise<TTarsAuditOptionsResponse> {
  const [data, agents] = await Promise.all([
    fetchAuditPickerData(tarsId, baseUrl),
    directory.findAgents(),
  ]);
  return {
    users: toOptions(data.users).map(({ id, label }) => ({ id, username: label })),
    agents: agents
      .filter((agent) => typeof agent.id === 'string' && agent.id !== '')
      .map((agent) => ({ id: agent.id, name: agent.name?.trim() || agent.id }))
      .sort(byName),
    knowledge_bases: toOptions(data.knowledge_bases).map(({ id, label }) => ({ id, name: label })),
  };
}

/** The saved agent a trace names; ephemeral ids and blanks mean none. */
const savedAgentId = (agentId: string | null | undefined): string | null => {
  if (typeof agentId !== 'string' || isEphemeralAgentId(agentId)) {
    return null;
  }
  return stripAgentIdSuffix(agentId);
};

const KNOWLEDGE_SEARCH_TOOLS = new Set<string>(TARS_SWITCH_TOOLS.rag_agent);

/**
 * Whether 知識庫檢索 was on for a row's turn. A chat without an agent switches it per turn,
 * which the trace records; a saved agent carries it as a tool, and the mirror long recorded
 * no tools for one, so the agent's own tools decide as well.
 */
const usedKnowledgeSearch = (
  traced: boolean | null | undefined,
  agent: TarsAuditAgentRef | undefined,
): boolean =>
  traced === true || (agent?.tools ?? []).some((tool) => KNOWLEDGE_SEARCH_TOOLS.has(tool));

/** What a turn's 知識庫檢索 reached; see `TTarsAuditMessage.knowledge_base_ids`. */
const searchedKnowledgeBaseIds = (
  usesSearch: boolean,
  agentId: string | null,
  agent: TarsAuditAgentRef | undefined,
): string[] => {
  if (!usesSearch) {
    return [];
  }
  if (agentId == null) {
    return [TARS_GENERAL_KNOWLEDGE_BASE_ID];
  }
  const picks = agent?.tars_knowledge_bases?.rag_agent;
  return Array.isArray(picks) ? [...new Set(picks.filter((id) => typeof id === 'string'))] : [];
};

/** The agents and knowledge bases a report's rows are named from. */
interface AuditDirectory {
  agents: Map<string, TarsAuditAgentRef>;
  /** Enabled knowledge bases by id; one since disabled reads by its id. */
  knowledgeBaseNames: Map<string, string>;
}

const toAuditMessage = (
  {
    domain_name: _domain,
    knowledge_base_name: _brainKnowledgeBases,
    uses_knowledge_search: usesSearch,
    ...row
  }: RawAuditMessage,
  { agents, knowledgeBaseNames }: AuditDirectory,
): TTarsAuditMessage => {
  const agentId = savedAgentId(row.agent_id);
  const agent = agentId == null ? undefined : agents.get(agentId);
  const usedSearch = usedKnowledgeSearch(usesSearch, agent);
  const knowledgeBaseIds = searchedKnowledgeBaseIds(usedSearch, agentId, agent);
  return {
    ...row,
    agent_id: agentId,
    agent_name: agent == null ? null : agent.name?.trim() || agent.id,
    knowledge_base_ids: knowledgeBaseIds,
    knowledge_base_name:
      knowledgeBaseIds.map((id) => knowledgeBaseNames.get(id) ?? id).join(', ') || null,
    uses_knowledge_search: usedSearch,
    conversation_is_deleted: row.conversation_is_deleted ?? row.is_deleted === true,
  };
};

/**
 * Whether a row's question, answer or conversation name holds the keyword, case-sensitively as
 * pwc_tars matches. Applied here because pwc_tars searches conversation names only when asked
 * for the mirrored chats alone.
 */
const matchesKeyword = (row: RawAuditMessage, keyword: string): boolean =>
  [row.user_query, row.model_response, row.conversation_name].some(
    (text) => text?.includes(keyword) === true,
  );

/**
 * Keeps the rows whose agent and knowledge bases were picked; `TARS_AUDIT_NO_AGENT`
 * stands for none. pwc_tars cannot apply either: it holds agent ids but not agents,
 * and it would match knowledge bases through the conversation's 專用腦.
 */
const filterRows = (
  rows: TTarsAuditMessage[],
  { agent_ids: agentIds = [], knowledge_base_ids: knowledgeBaseIds = [] }: TarsAuditQuery,
): TTarsAuditMessage[] => {
  if (agentIds.length === 0 && knowledgeBaseIds.length === 0) {
    return rows;
  }
  const agents = new Set(agentIds);
  const knowledgeBases = new Set(knowledgeBaseIds);
  return rows.filter(
    (row) =>
      (agents.size === 0 || agents.has(row.agent_id ?? TARS_AUDIT_NO_AGENT)) &&
      (knowledgeBases.size === 0 || row.knowledge_base_ids.some((id) => knowledgeBases.has(id))),
  );
};

/**
 * The period totals and the per-agent rollup, in one pass over the rows the
 * report returns, so the statistics always describe exactly what the tables
 * list. The busiest agent leads.
 */
export function summarizeTarsAudit(
  rows: TTarsAuditMessage[],
  query: Pick<TTarsAuditQuery, 'start_date' | 'end_date'>,
): { summary: TTarsAuditSummary; details: TTarsAuditAgentStat[] } {
  const conversations = new Set<string>();
  const agents = new Map<string, TTarsAuditAgentStat & { conversations: Set<string> }>();
  for (const row of rows) {
    const conversationId = row.conversation_id ?? row.message_id;
    conversations.add(conversationId);
    const key = row.agent_id ?? TARS_AUDIT_NO_AGENT;
    const stat = agents.get(key) ?? {
      agent_id: row.agent_id,
      agent_name: row.agent_name,
      conversation_count: 0,
      message_count: 0,
      conversations: new Set<string>(),
    };
    stat.message_count += 1;
    stat.conversations.add(conversationId);
    agents.set(key, stat);
  }
  const details = [...agents.values()]
    .map(({ conversations: seen, ...stat }) => ({ ...stat, conversation_count: seen.size }))
    .sort((a, b) => b.message_count - a.message_count);
  return {
    summary: {
      total_agents: details.filter((detail) => detail.agent_id != null).length,
      total_conversations: conversations.size,
      total_messages: rows.length,
      date_range: { start_date: query.start_date, end_date: query.end_date },
    },
    details,
  };
}

/**
 * Runs the audit query, names each row's agent and knowledge bases and applies the
 * agent and knowledge-base filters ({@link filterRows}). The statistics are
 * then rebuilt from the filtered rows, so pwc_tars's own `chart_data` (grouped
 * by specialized brain) is not read.
 *
 * Every chat pwc_tars holds is audited, both the ones LibreChat mirrored and those held in
 * pwc_tars's own interface, so no `source` is sent. The latter ran no agent and recorded no
 * 知識庫檢索 switch: they read as 通用腦, without knowledge bases.
 *
 * `user_id` records who ran the query; it never narrows the result. pwc_tars
 * gates the route behind `@admin_required`, so it is called as that admin.
 */
export async function fetchTarsAuditReport(
  tarsId: string,
  query: TarsAuditQuery,
  directory: TarsAuditAgentDirectory,
  baseUrl?: string,
): Promise<TTarsAuditReport> {
  const [response, pickerData] = await Promise.all([
    tarsFetch<TarsAuditEnvelope<RawReport>>('/api/settings/query_message_reports', {
      method: 'POST',
      timeoutMs: REPORT_TIMEOUT_MS,
      baseUrl,
      asUser: tarsId,
      body: {
        user_id: tarsId,
        filter_user_ids: query.filter_user_ids ?? [],
        start_date: query.start_date,
        end_date: query.end_date,
        query_filter: '',
      },
    }),
    fetchAuditPickerData(tarsId, baseUrl),
  ]);

  const keyword = query.query_filter ?? '';
  const rawRows = (response?.data?.data ?? []).filter(
    (row) => keyword === '' || matchesKeyword(row, keyword),
  );
  const agentIds = [
    ...new Set(
      rawRows.map((row) => savedAgentId(row.agent_id)).filter((id): id is string => id != null),
    ),
  ];
  const agents = agentIds.length > 0 ? await directory.findAgents(agentIds) : [];
  const auditDirectory: AuditDirectory = {
    agents: new Map(agents.map((agent) => [agent.id, agent])),
    knowledgeBaseNames: new Map(
      toOptions(pickerData.knowledge_bases).map(({ id, label }) => [id, label]),
    ),
  };
  const rows = filterRows(
    rawRows.map((row) => toAuditMessage(row, auditDirectory)),
    query,
  );
  const kept = new Set(rows.map((row) => row.message_id));
  const { summary, details } = summarizeTarsAudit(rows, query);
  return {
    total_count: rows.length,
    data: rows,
    feedback_data: (response?.data?.feedback_data ?? []).filter((entry) =>
      kept.has(entry.message_id),
    ),
    summary,
    details,
  };
}

/**
 * One message's execution trace (`GET /api/settings/get_message_execution_trace/<id>`).
 * pwc_tars picks the batch that produced the stored answer and strips the system
 * prompt; a 404 means the message itself is gone.
 */
export async function fetchTarsMessageTrace(
  tarsId: string,
  messageId: string,
  baseUrl?: string,
): Promise<TTarsMessageTrace> {
  const response = await tarsFetch<TarsAuditEnvelope<unknown>>(
    `/api/settings/get_message_execution_trace/${encodeURIComponent(messageId)}`,
    { baseUrl, asUser: tarsId },
  );
  /** Held to its declared types here, once, so no reader re-checks pwc_tars's values. */
  const trace = normalizeTarsMessageTrace(response?.data);
  if (!trace) {
    throw new TarsRequestError(502, 'get_message_execution_trace', MALFORMED_TRACE);
  }
  return keepListedKnowledgeBases(trace);
}

/**
 * A request row LibreChat listed 知識庫檢索's reach on says what it listed: pwc_tars puts
 * the conversation's 專用腦's knowledge bases in place of a list that came empty (an agent
 * whose picks the user may not use in chat reaches none).
 */
function keepListedKnowledgeBases(trace: TTarsMessageTrace): TTarsMessageTrace {
  const listedNone = (row: TTarsMessageTrace['trace'][number]): boolean =>
    row.event_type === 'request' &&
    row.payload?.knowledge_base_ids?.length === 0 &&
    (row.payload.knowledge_base_names?.length ?? 0) > 0;
  if (!trace.trace.some(listedNone)) {
    return trace;
  }
  return {
    ...trace,
    trace: trace.trace.map((row) =>
      listedNone(row) && row.payload
        ? { ...row, payload: { ...row.payload, knowledge_base_names: [] } }
        : row,
    ),
  };
}

/** Agent lookups for one trace. */
export interface TarsTraceAgentDirectory extends TarsAuditAgentDirectory {
  /** The agent with its versions ({@link TARS_AGENT_HISTORY_FIELDS}); null once deleted. */
  findAgentHistory: (id: string) => Promise<TarsAgentHistory | null>;
  /** The skills that still exist among these ids. */
  findSkills: (ids: string[]) => Promise<{ _id: { toString(): string }; name: string }[]>;
}

/** Where a trace's agent and MCP servers are named from, besides what the trace recorded. */
export interface TarsTraceNameSources {
  directory: TarsTraceAgentDirectory;
  /** The current MCP servers (`AppConfig.mcpConfig`). */
  mcpConfig?: TarsMcpTitles | null;
}

/** The trimmed text; a title comes from config, so anything but a string counts as none. */
const nonBlank = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() || undefined : undefined;

/** The saved agent's current name, as the report lists it, else the one the trace recorded. */
async function nameTraceAgent(
  payload: TTarsTracePayload | null | undefined,
  directory: TarsAuditAgentDirectory,
): Promise<string | null | undefined> {
  const agentId = savedAgentId(payload?.agent_id);
  if (agentId == null) {
    return undefined;
  }
  const recorded = nonBlank(payload?.agent_name);
  try {
    const [agent] = await directory.findAgents([agentId]);
    return agent ? (nonBlank(agent.name) ?? recorded ?? agent.id) : (recorded ?? null);
  } catch (error) {
    logger.warn('[tars-audit] Could not read the name of the agent a trace ran', error);
    return recorded;
  }
}

/** Titles for every MCP server the trace mentions, whether listed or only named by a tool. */
function nameTraceServers(
  trace: TTarsTraceRow[],
  mcpConfig: TarsMcpTitles | null | undefined,
  agentTools: readonly string[] = [],
): Record<string, string> {
  const recorded = new Map<string, string | undefined>();
  const addTool = (toolName: string | null): void => {
    const server = toolName ? splitMCPToolKey(toolName)[1] : undefined;
    if (server && !recorded.has(server)) {
      recorded.set(server, undefined);
    }
  };
  agentTools.forEach(addTool);
  for (const { tool_name: toolName, payload } of trace) {
    addTool(toolName);
    payload?.available_tools?.forEach(addTool);
    payload?.mcp_servers?.forEach(({ name, title }) => {
      if (name) {
        recorded.set(name, nonBlank(title) ?? recorded.get(name));
      }
    });
  }
  return Object.fromEntries(
    [...recorded].flatMap(([name, title]) => {
      const current = nonBlank(mcpConfig?.[name]?.title) ?? title;
      return current ? [[name, current]] : [];
    }),
  );
}

/** A stored skill id; anything else in an agent's list would fail the whole lookup. */
const OBJECT_ID = /^[0-9a-f]{24}$/i;

/**
 * The saved agent's settings when the turn ran. Its knowledge bases, skills and linked agents are named
 * best-effort, by id otherwise; undefined when there is no agent to read.
 */
async function readTraceAgent(
  tarsId: string,
  request: TTarsTraceRow,
  directory: TarsTraceAgentDirectory,
  baseUrl?: string,
): Promise<TTarsTraceAgent | undefined> {
  const agentId = savedAgentId(request.payload?.agent_id);
  if (agentId == null) {
    return undefined;
  }
  try {
    const agent = await directory.findAgentHistory(agentId);
    if (!agent) {
      return undefined;
    }
    const found = tarsAgentSettingsAt(
      agent,
      request.started_at,
      request.payload?.agent_fingerprint,
    );
    const linked = tarsLinkedAgentIds(agentId, found.settings);
    const linkedIds = [...new Set([...linked.handoffs, ...linked.subagents])];
    const picksKnowledge = Object.values(found.settings.tars_knowledge_bases ?? {}).some(
      (picks) => Array.isArray(picks) && picks.length > 0,
    );
    const skillIds = tarsPickedSkillIds(found.settings).filter((id) => OBJECT_ID.test(id));
    const [agents, skills, pickers] = await Promise.allSettled([
      linkedIds.length ? directory.findAgents(linkedIds) : [],
      skillIds.length ? directory.findSkills(skillIds) : [],
      picksKnowledge ? fetchAuditPickerData(tarsId, baseUrl) : undefined,
    ]);
    return toTarsTraceAgent(agentId, found, {
      agents: new Map(
        (agents.status === 'fulfilled' ? agents.value : []).map(({ id, name }) => [
          id,
          nonBlank(name) ?? id,
        ]),
      ),
      skills: new Map(
        (skills.status === 'fulfilled' ? skills.value : []).map(({ _id, name }) => [
          _id.toString(),
          name,
        ]),
      ),
      knowledgeBases: new Map(
        toOptions(pickers.status === 'fulfilled' ? pickers.value?.knowledge_bases : undefined).map(
          ({ id, label }) => [id, label],
        ),
      ),
    });
  } catch (error) {
    logger.warn('[tars-audit] Could not read the settings of the agent a trace ran', error);
    return undefined;
  }
}

/**
 * Adds what LibreChat calls the agent and MCP servers a mirrored trace holds by id. The
 * current name wins, as in the report's list; the one recorded with the turn stands in once
 * the agent or server is gone. The saved agent's settings at the time ride along
 * ({@link readTraceAgent}). pwc_tars's own traces are returned as they are.
 */
export async function nameTarsMessageTrace(
  tarsId: string,
  trace: TTarsMessageTrace,
  { directory, mcpConfig }: TarsTraceNameSources,
  baseUrl?: string,
): Promise<TTarsMessageTrace> {
  const request = trace.trace.find((row) => row.event_type === 'request');
  if (request?.payload?.source !== TARS_MIRROR_SOURCE) {
    return trace;
  }
  const [agentName, agent] = await Promise.all([
    nameTraceAgent(request.payload, directory),
    readTraceAgent(tarsId, request, directory, baseUrl),
  ]);
  const names: TTarsTraceNames = {
    ...(agentName !== undefined && { agent: agentName }),
    servers: nameTraceServers(trace.trace, mcpConfig, agent?.tools),
  };
  return { ...trace, names, ...(agent && { agent }) };
}

/**
 * A long-term-memory file referenced by a trace. Unlike the owner-only memory
 * download, pwc_tars serves this one to any admin, since auditing reads other
 * people's files.
 */
export async function downloadTarsAuditMemoryDocument(
  tarsId: string,
  documentId: string,
  baseUrl?: string,
): Promise<{ stream: Readable; contentType: string; disposition: string | null }> {
  const path = `/api/settings/download_memory_document_for_audit/${encodeURIComponent(documentId)}`;
  const response = await fetch(`${getTarsBaseUrl(baseUrl)}${path}`, {
    headers: bearerHeaders(path, tarsId),
    signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new TarsRequestError(response.status, path, await readTarsErrorMessage(response));
  }
  return {
    stream: response.body
      ? Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0])
      : Readable.from([]),
    contentType: response.headers.get('content-type') ?? 'application/octet-stream',
    disposition: response.headers.get('content-disposition'),
  };
}

/** Thrown by {@link fetchTarsMessageTrace} when pwc_tars answers 2xx without a message. */
const MALFORMED_TRACE = 'Malformed trace response';

/** A failed trace or file request, classified for the audit panel (see `TTarsAuditErrorCode`). */
export interface TarsAuditErrorReply extends TTarsAuditErrorBody {
  status: number;
}

const reply = (
  status: number,
  code: TTarsAuditErrorCode,
  error: string,
  detail?: string,
): TarsAuditErrorReply => ({ status, code, error, ...(detail && { detail }) });

/** A connection-level failure (refused, reset, DNS) that `fetch` reports as a TypeError. */
const isNetworkError = (error: unknown): boolean =>
  error instanceof TypeError && /fetch failed|network/i.test(error.message);

/**
 * Classifies a failed trace read or document download. pwc_tars's own 401 is
 * answered as a 502, never relayed: the browser would take a 401 for an expired
 * LibreChat session and refresh it, when the signed admin bearer was refused.
 */
export function tarsAuditErrorReply(
  error: unknown,
  notFound: Extract<TTarsAuditErrorCode, 'message_not_found' | 'document_not_found'>,
): TarsAuditErrorReply {
  if (error instanceof TarsRequestError) {
    const detail = error.serverMessage;
    /** pwc_tars (or a proxy in front of it) can answer 503 too; only our own refusal names the secret. */
    if (error.status === 503 && detail === TARS_SECRET_MISSING_MESSAGE) {
      return reply(503, 'secret_missing', TARS_SECRET_MISSING_MESSAGE);
    }
    if (error.status === 401) {
      return reply(
        502,
        'credentials_rejected',
        'The server rejected the signed admin request',
        detail,
      );
    }
    if (error.status === 403) {
      return reply(
        403,
        'not_tars_admin',
        'The server does not grant this account admin access',
        detail,
      );
    }
    if (error.status === 404) {
      return reply(404, notFound, 'Not found on the server', detail);
    }
    if (error.status === 502 && detail === MALFORMED_TRACE) {
      return reply(502, 'bad_response', 'The server answered in an unexpected shape', detail);
    }
    if (error.status >= 400 && error.status < 500) {
      return reply(error.status, 'request_rejected', 'The server rejected the request', detail);
    }
    return reply(502, 'tars_failed', `The server failed with status ${error.status}`, detail);
  }
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return reply(504, 'tars_timeout', 'The server did not answer in time');
  }
  if (error instanceof SyntaxError) {
    return reply(502, 'bad_response', 'The server answered in an unexpected shape', error.message);
  }
  if (error instanceof Error && error.message === TARS_NOT_CONFIGURED_MESSAGE) {
    return reply(503, 'not_configured', TARS_NOT_CONFIGURED_MESSAGE);
  }
  if (isNetworkError(error)) {
    const cause = (error as { cause?: { code?: unknown } }).cause?.code;
    return reply(502, 'tars_unreachable', 'The server could not be reached', String(cause ?? ''));
  }
  return reply(500, 'internal', 'Unexpected error');
}

/** Sends a classified failure, unless the response already started streaming. */
export function sendTarsAuditError(
  res: Response,
  error: unknown,
  notFound: Parameters<typeof tarsAuditErrorReply>[1],
): void {
  if (res.headersSent) {
    return;
  }
  const { status, ...body } = tarsAuditErrorReply(error, notFound);
  res.status(status).json(body);
}

/** A LibreChat file a mirrored trace names, as its download reads it. */
export interface TarsAuditStoredFile extends StoredFileRef {
  file_id: string;
  filename: string;
  source?: string | null;
}

type TarsAuditDocumentRequest = Request<{ documentId: string }> & { user?: { tarsId?: string } };

/**
 * Whether the trace names this document: a LibreChat attachment by `file_id`
 * (thread files and the turn's own uploads) or a pwc_tars memory document by `id`.
 */
export function tarsTraceNamesDocument(trace: TTarsMessageTrace, documentId: string): boolean {
  return trace.trace.some(({ payload }) =>
    [...(payload?.documents ?? []), ...(payload?.payload?.upload_files ?? [])].some(
      (document) =>
        document?.file_id === documentId ||
        ('id' in document && document.id != null && String(document.id) === documentId),
    ),
  );
}

type OpenDownloadStream = (
  req: TarsAuditDocumentRequest,
  filepath: string,
) => Promise<NodeJS.ReadableStream>;

export interface TarsAuditDocumentDeps<TFile extends TarsAuditStoredFile> {
  /** The LibreChat file with this `file_id`, whoever owns it, or null. */
  findFile: (fileId: string) => Promise<TFile | null>;
  /** The text of a file kept only as text (`source: 'text'`). */
  readText: (file: TFile) => Promise<string | null | undefined>;
  /** The stream opener of the storage a file source names; null when it cannot stream. */
  getDownloadStream: (source: string) => OpenDownloadStream | null | undefined;
  /** The audited message's trace, read as the acting admin (defaults to pwc_tars). */
  loadTrace?: (tarsId: string, messageId: string) => Promise<TTarsMessageTrace>;
}

const DOCUMENT_LOG_TAG = '[tars-audit] document';

/**
 * Downloads a file a traced message names. A mirrored LibreChat chat names its
 * attachments by LibreChat `file_id`, so those come from LibreChat's own
 * storage; any other id is a pwc_tars long-term-memory document. It serves any
 * user's file, so the request names the audited message: reading its trace
 * re-checks admin access in pwc_tars, and only a file that trace names is sent.
 */
export function createTarsAuditDocumentHandler<TFile extends TarsAuditStoredFile>(
  deps: TarsAuditDocumentDeps<TFile>,
) {
  return async function sendTarsAuditDocument(
    req: TarsAuditDocumentRequest,
    res: Response,
  ): Promise<void> {
    const { documentId } = req.params;
    const messageId = typeof req.query?.messageId === 'string' ? req.query.messageId : '';
    const tarsId = req.user?.tarsId ?? '';
    if (!messageId) {
      const { status, ...body } = reply(400, 'request_rejected', 'messageId is required');
      res.status(status).json(body);
      return;
    }
    try {
      const trace = await (deps.loadTrace ?? fetchTarsMessageTrace)(tarsId, messageId);
      if (!tarsTraceNamesDocument(trace, documentId)) {
        const { status, ...body } = reply(404, 'document_not_found', 'Not found on the server');
        res.status(status).json(body);
        return;
      }
      const file = await deps.findFile(documentId);
      if (file?.source === FileSources.text) {
        const text = await deps.readText(file);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', tarsAttachmentDisposition(file.filename));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(typeof text === 'string' ? text : '');
        return;
      }
      if (file) {
        const source =
          typeof file.source === 'string' && file.source ? file.source : FileSources.local;
        const openStream = deps.getDownloadStream(source);
        if (!openStream) {
          const { status, ...body } = reply(
            404,
            'document_unavailable',
            'This file cannot be downloaded from its storage',
            source,
          );
          res.status(status).json(body);
          return;
        }
        let stream: NodeJS.ReadableStream;
        try {
          stream = await openStream(req, resolveDownloadPath(file));
        } catch (error) {
          logger.error(`${DOCUMENT_LOG_TAG} Storage could not open the file`, error);
          const { status, ...body } = reply(
            500,
            'storage_failed',
            'The file storage could not be read',
            error instanceof Error ? error.message : undefined,
          );
          res.status(status).json(body);
          return;
        }
        sendTarsFileStream(res, stream, file.filename, DOCUMENT_LOG_TAG);
        return;
      }
      const document = await downloadTarsAuditMemoryDocument(tarsId, documentId);
      /** pwc_tars's type is relayed but never sniffed, so its bytes cannot render as a page here. */
      res.setHeader('Content-Type', document.contentType);
      if (document.disposition) {
        /** Node refuses a header with characters it cannot send; the file still downloads, by its id. */
        try {
          res.setHeader('Content-Disposition', document.disposition);
        } catch {
          res.setHeader('Content-Disposition', tarsAttachmentDisposition(documentId));
        }
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      pipeTarsDownload(res, document.stream, DOCUMENT_LOG_TAG);
    } catch (error) {
      logger.error(`${DOCUMENT_LOG_TAG} Download failed`, error);
      sendTarsAuditError(res, error, 'document_not_found');
    }
  };
}
