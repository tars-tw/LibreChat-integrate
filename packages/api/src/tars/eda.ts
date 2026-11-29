import { Readable } from 'stream';
import { logger } from '@librechat/data-schemas';
import {
  tarsEdaFeatures,
  tarsConfigSchema,
  tarsPluginToolName,
  isTarsEdaAgentOwner,
  tarsEdaAgentFeatures,
  TARS_EDA_RULES_TOOL,
  TARS_EDA_CONVERT_TOOL,
} from 'librechat-data-provider';
import type {
  TTarsEdaFile,
  TTarsEdaConfig,
  TTarsEdaRecord,
  TTarsEdaFeatures,
  TTarsEdaRuleArgs,
  TTarsEdaAgentOwner,
  TTarsEdaFileUpload,
  TTarsEdaRuleCatalog,
} from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { TarsUploadFile } from './knowledge';
import {
  tarsFetch,
  bearerHeaders,
  tarsErrorReply,
  getTarsBaseUrl,
  TarsRequestError,
  isTarsConfigured,
  readTarsErrorMessage,
} from './client';
import { rewriteTarsAssetLinks } from './assets';
import { fetchTarsDomainById } from './domains';

const EDA_DEFAULTS: TTarsEdaConfig = tarsConfigSchema.parse({}).eda;

type EdaConfig = { eda?: Partial<TTarsEdaConfig> };

/** pwc_tars runs a rules command in an engine subprocess it gives 30s. */
const RULE_COMMAND_TIMEOUT_MS = 40_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

/** An engine command, `<group>.<action>`; pwc_tars holds the list of the ones it runs. */
const RULE_COMMAND_PATTERN = /^[a-z]+\.[a-z_]+$/;

/** Commands that read a file of the owner's library, which pwc_tars finds by the owner's id. */
const LIBRARY_FILE_COMMANDS = new Set(['truth.add_file', 'corpus.add_file']);

const DOMAIN_ID_PATTERN = /^\d+$/;

/**
 * Whoever the schematic data belongs to. pwc_tars first hung it on a brain and checks the
 * user's grant to that brain itself. Data made under a saved agent belongs to the agent,
 * which lives here: pwc_tars hands an agent's rows to any caller that names the agent, so
 * every agent owner reaching it must already have passed {@link TarsEdaHandlerDeps.findAgentTools}.
 */
export type TarsEdaOwner = { kind: 'agent'; id: string } | { kind: 'brain'; id: string };

const ownerQuery = (owner: TarsEdaOwner): Record<string, string> =>
  owner.kind === 'agent' ? { agent_id: owner.id } : { domain_id: owner.id };

/** Names the agent that owns a row; a brain's row needs no more than the user. */
const rowQuery = (tarsId: string, agentId?: string): Record<string, string> =>
  agentId ? { user_id: tarsId, agent_id: agentId } : { user_id: tarsId };

/** A record or library file id: pwc_tars's uuid hex, which goes into a path as it is. */
/** How long a brain's screens are remembered: a running job is re-read every few seconds. */
const FEATURES_TTL_MS = 30_000;
const FEATURES_CACHE_LIMIT = 500;

const RECORD_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

/** Whether pwc_tars's schematic screens serve this deployment (`tars.eda.enabled`). */
export function isTarsEdaEnabled(tarsConfig?: EdaConfig): boolean {
  return isTarsConfigured() && (tarsConfig?.eda?.enabled ?? EDA_DEFAULTS.enabled);
}

/** How often a schematic screen re-reads a running job (`tars.eda.jobPollMs`). */
export function getTarsEdaJobPollMs(tarsConfig?: EdaConfig): number {
  return tarsConfig?.eda?.jobPollMs ?? EDA_DEFAULTS.jobPollMs;
}

/** The schematic library's upload limit (`tars.eda.maxUploadBytes`). */
export function getTarsEdaMaxUploadBytes(tarsConfig?: EdaConfig): number {
  return tarsConfig?.eda?.maxUploadBytes ?? EDA_DEFAULTS.maxUploadBytes;
}

/** The schematic screens a brain shows this user; all off for a brain outside their grants. */
export async function fetchTarsEdaFeatures(
  tarsId: string,
  domainId: string,
): Promise<TTarsEdaFeatures> {
  const domain = await fetchTarsDomainById(tarsId, domainId);
  return tarsEdaFeatures(domain?.domain_functions);
}

export async function listTarsEdaRecords(
  tarsId: string,
  owner: TarsEdaOwner,
): Promise<TTarsEdaRecord[]> {
  return tarsFetch<TTarsEdaRecord[]>('/api/eda_conversion_records', {
    query: { user_id: tarsId, ...ownerQuery(owner) },
  });
}

export async function deleteTarsEdaRecord(
  tarsId: string,
  id: string,
  agentId?: string,
): Promise<void> {
  await tarsFetch(`/api/eda_conversion_records/${id}`, {
    method: 'DELETE',
    query: rowQuery(tarsId, agentId),
  });
}

export async function listTarsEdaFiles(
  tarsId: string,
  owner: TarsEdaOwner,
): Promise<TTarsEdaFile[]> {
  return tarsFetch<TTarsEdaFile[]>('/api/domain_files', {
    query: { user_id: tarsId, ...ownerQuery(owner) },
  });
}

export async function deleteTarsEdaFile(
  tarsId: string,
  id: string,
  agentId?: string,
): Promise<void> {
  await tarsFetch(`/api/domain_files/${id}`, {
    method: 'DELETE',
    query: rowQuery(tarsId, agentId),
  });
}

/** Adds files to an owner's schematic library (`POST /api/domain_files`). */
export async function uploadTarsEdaFiles(
  tarsId: string,
  owner: TarsEdaOwner,
  files: TarsUploadFile[],
): Promise<TTarsEdaFileUpload> {
  const path = '/api/domain_files';
  const form = new FormData();
  form.append('user_id', tarsId);
  for (const [key, value] of Object.entries(ownerQuery(owner))) {
    form.append(key, value);
  }
  for (const file of files) {
    form.append(
      'files',
      new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
      file.filename,
    );
  }
  const response = await fetch(`${getTarsBaseUrl()}${path}`, {
    method: 'POST',
    body: form,
    headers: bearerHeaders(path, tarsId),
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new TarsRequestError(response.status, path, await readTarsErrorMessage(response));
  }
  return (await response.json()) as TTarsEdaFileUpload;
}

export interface TarsEdaDownload {
  stream: Readable;
  contentType: string;
  disposition: string | null;
}

/** Streams a file pwc_tars serves as an attachment to the user it is signed for. */
async function downloadFromTars(
  tarsId: string,
  path: string,
  query: Record<string, string | undefined> = {},
): Promise<TarsEdaDownload> {
  const params = new URLSearchParams({ user_id: tarsId });
  for (const [key, value] of Object.entries(query)) {
    if (value) {
      params.set(key, value);
    }
  }
  const response = await fetch(`${getTarsBaseUrl()}${path}?${params.toString()}`, {
    headers: bearerHeaders(path, tarsId),
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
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

export const downloadTarsEdaRecord = (
  tarsId: string,
  id: string,
  agentId?: string,
): Promise<TarsEdaDownload> =>
  downloadFromTars(tarsId, `/api/eda_conversion_records/${id}/download`, { agent_id: agentId });

export const downloadTarsEdaFile = (
  tarsId: string,
  id: string,
  agentId?: string,
): Promise<TarsEdaDownload> =>
  downloadFromTars(tarsId, `/api/domain_files/${id}/download`, { agent_id: agentId });

export const downloadTarsEdaTruthFile = (
  tarsId: string,
  query: { document: string; page: string; stamp?: string },
): Promise<TarsEdaDownload> => downloadFromTars(tarsId, '/api/eda_rules/truth.file', query);

const isCatalog = (result: unknown): result is TTarsEdaRuleCatalog =>
  result != null &&
  typeof result === 'object' &&
  Array.isArray((result as { items?: unknown }).items);

/** Points each rule's example picture at LibreChat's signed relay; the browser cannot reach pwc_tars. */
function withExampleLinks(catalog: TTarsEdaRuleCatalog): TTarsEdaRuleCatalog {
  return {
    ...catalog,
    items: catalog.items.map((item) => {
      const link = item.example_url ? rewriteTarsAssetLinks(item.example_url) : null;
      return { ...item, example_link: link && link !== item.example_url ? link : null };
    }),
  };
}

/**
 * Runs one rules command of pwc_tars's engine for the user
 * (`POST /api/eda_rules/<command>`). pwc_tars narrows the arguments per command and
 * refuses the ones it does not list; every setting the engine keeps is the user's own.
 */
export async function runTarsEdaRuleCommand(
  tarsId: string,
  owner: TarsEdaOwner,
  command: string,
  args: TTarsEdaRuleArgs,
): Promise<unknown> {
  // The owner is the server's, never the client's: whatever the body named is dropped.
  const {
    domain_id: _domain,
    agent_id: _agent,
    ...own
  } = args as TTarsEdaRuleArgs & {
    domain_id?: unknown;
    agent_id?: unknown;
  };
  const body = LIBRARY_FILE_COMMANDS.has(command) ? { ...own, ...ownerQuery(owner) } : args;
  const reply = await tarsFetch<{ result?: unknown }>(`/api/eda_rules/${command}`, {
    method: 'POST',
    query: { user_id: tarsId },
    body,
    timeoutMs: RULE_COMMAND_TIMEOUT_MS,
  });
  const result = reply.result ?? null;
  return command === 'rule.catalog' && isCatalog(result) ? withExampleLinks(result) : result;
}

/** The pwc_tars routes that drop everything an agent owns: its library, then its conversions. */
const AGENT_DATA_PATHS = ['/api/domain_files/agent', '/api/eda_conversion_records/agent'];

/**
 * Drops a deleted agent's schematic library and conversions. Best-effort and never rejects:
 * the agent is already gone, so a failure is only logged and leaves rows nobody can reach.
 * A pwc_tars without the schematic routes answers 404, which is nothing to drop.
 */
export async function forgetTarsAgentEdaData(agentId: string, baseUrl?: string): Promise<void> {
  if (!isTarsEdaAgentOwner(agentId) || !isTarsConfigured(baseUrl)) {
    return;
  }
  for (const path of AGENT_DATA_PATHS) {
    try {
      await tarsFetch(`${path}/${agentId}`, { method: 'DELETE', baseUrl });
    } catch (error) {
      if (error instanceof TarsRequestError && error.status === 404) {
        continue;
      }
      logger.warn(`[tars-eda] Failed to drop ${path} of deleted agent ${agentId}`, error);
    }
  }
}

/** Wraps an agent delete so a successful one also drops the agent's schematic data. */
export function withTarsAgentEdaCleanup<TSearch extends { id: string }, TResult>(
  deleteAgent: (search: TSearch) => Promise<TResult | null>,
): (search: TSearch) => Promise<TResult | null> {
  return async (search) => {
    const deleted = await deleteAgent(search);
    if (deleted) {
      void forgetTarsAgentEdaData(search.id);
    }
    return deleted;
  };
}

type EdaRequest = Request & {
  user?: { tarsId?: string };
  config?: { config?: { tars?: EdaConfig } };
  files?: unknown;
};
type EdaHandler = (req: EdaRequest, res: Response) => Promise<void>;
type EdaFeature = keyof TTarsEdaFeatures;

interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

function replyWithError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof TarsRequestError && error.status >= 502 && error.status <= 504) {
    res.status(error.status).json({ error: error.serverMessage ?? fallback });
    return;
  }
  const { status, error: message } = tarsErrorReply(error, fallback);
  res.status(status).json({ error: message });
}

/**
 * Runs a handler for a linked account where the schematic screens serve the deployment.
 * pwc_tars checks the user's access to each record and file itself.
 */
const forLinkedUser =
  (
    fallback: string,
    run: (tarsId: string, req: EdaRequest, res: Response) => Promise<void>,
  ): EdaHandler =>
  async (req, res) => {
    if (!isTarsEdaEnabled(req.config?.config?.tars)) {
      res.status(404).json({ error: 'The schematic screens are not enabled.' });
      return;
    }
    const tarsId = req.user?.tarsId;
    if (!tarsId) {
      res.status(403).json({ error: 'This account is not linked to pwc_tars.' });
      return;
    }
    try {
      await run(tarsId, req, res);
    } catch (error) {
      logger.error(`[tars-eda] ${fallback}`, error);
      replyWithError(res, error, fallback);
    }
  };

type FeatureRun = (
  tarsId: string,
  owner: TarsEdaOwner,
  req: EdaRequest,
  res: Response,
) => Promise<void>;

export interface TarsEdaHandlerDeps {
  /**
   * The tools of a saved agent the signed-in user may use, or null when there is no such
   * agent for them. This is the only check an agent's schematic data gets: pwc_tars cannot
   * see agents. Left out, no agent owns anything.
   */
  findAgentTools?: (req: EdaRequest, agentId: string) => Promise<readonly string[] | null>;
  /**
   * The saved agents the signed-in user may view that carry any of `toolNames`. Left out, the
   * screens offer no agent.
   */
  listAgentsWithTools?: (
    req: EdaRequest,
    toolNames: readonly string[],
  ) => Promise<Array<{ id: string; name?: string | null; tools?: readonly string[] | null }>>;
}

/** The tools whose presence on an agent opens a schematic screen. */
const EDA_SCREEN_TOOLS = [TARS_EDA_CONVERT_TOOL, TARS_EDA_RULES_TOOL].map(tarsPluginToolName);

const refuseAgent = (res: Response): void => {
  res.status(403).json({ error: 'You cannot use this agent.' });
};

/**
 * Reads a brain's screens through a short-lived memory, so a screen that follows a job does
 * not list the user's brains again on every read. A switch an admin flips takes effect
 * within {@link FEATURES_TTL_MS}; pwc_tars checks its own switch on every call regardless.
 */
function createFeatureReader(): (tarsId: string, domainId: string) => Promise<TTarsEdaFeatures> {
  const remembered = new Map<string, { features: TTarsEdaFeatures; expires: number }>();
  return async (tarsId, domainId) => {
    const key = `${tarsId}:${domainId}`;
    const hit = remembered.get(key);
    if (hit && hit.expires > Date.now()) {
      return hit.features;
    }
    const features = await fetchTarsEdaFeatures(tarsId, domainId);
    if (remembered.size >= FEATURES_CACHE_LIMIT) {
      remembered.clear();
    }
    remembered.set(key, { features, expires: Date.now() + FEATURES_TTL_MS });
    return features;
  };
}

/**
 * A handler for one screen of the owner the request names: the saved agent `agent_id`, which
 * the user must be able to use and which must carry the screen's tool, else the brain
 * `domain_id`, refused when the brain hides the screen.
 */
const forFeatureWith =
  (
    readFeatures: (tarsId: string, domainId: string) => Promise<TTarsEdaFeatures>,
    deps: TarsEdaHandlerDeps,
  ) =>
  (feature: EdaFeature, fallback: string, run: FeatureRun): EdaHandler =>
    forLinkedUser(fallback, async (tarsId, req, res) => {
      const named: unknown = req.query.agent_id;
      if (named != null && named !== '') {
        const agentId = typeof named === 'string' ? named : null;
        if (!isTarsEdaAgentOwner(agentId)) {
          res.status(400).json({ error: 'Invalid agent_id.' });
          return;
        }
        const tools = (await deps.findAgentTools?.(req, agentId)) ?? null;
        if (tools == null) {
          refuseAgent(res);
          return;
        }
        if (!tarsEdaAgentFeatures(tools)[feature]) {
          res.status(403).json({ error: 'This agent does not offer this screen.' });
          return;
        }
        await run(tarsId, { kind: 'agent', id: agentId }, req, res);
        return;
      }
      const raw: unknown = req.query.domain_id;
      const domainId = typeof raw === 'string' && DOMAIN_ID_PATTERN.test(raw) ? raw : null;
      if (domainId == null) {
        res.status(400).json({ error: 'domain_id or agent_id is required.' });
        return;
      }
      const features = await readFeatures(tarsId, domainId);
      if (!features[feature]) {
        res.status(403).json({ error: 'This brain does not offer this screen.' });
        return;
      }
      await run(tarsId, { kind: 'brain', id: domainId }, req, res);
    });

/**
 * The saved agent a request names as the owner of the one row it asks for, once the user is
 * known to be able to use it. `undefined` when it names none (a brain's row, which pwc_tars
 * checks itself); `null` when the request was refused and answered.
 */
async function rowAgent(
  deps: TarsEdaHandlerDeps,
  req: EdaRequest,
  res: Response,
): Promise<string | undefined | null> {
  const named: unknown = req.query.agent_id;
  if (named == null || named === '') {
    return undefined;
  }
  const agentId = typeof named === 'string' ? named : null;
  if (!isTarsEdaAgentOwner(agentId)) {
    res.status(400).json({ error: 'Invalid agent_id.' });
    return null;
  }
  if (((await deps.findAgentTools?.(req, agentId)) ?? null) == null) {
    refuseAgent(res);
    return null;
  }
  return agentId;
}

const validId = (req: EdaRequest, res: Response): string | null => {
  const { id } = req.params;
  if (RECORD_ID_PATTERN.test(id)) {
    return id;
  }
  res.status(400).json({ error: 'Invalid id.' });
  return null;
};

const sendDownload = (res: Response, download: TarsEdaDownload): void => {
  res.setHeader('Content-Type', download.contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (download.disposition) {
    res.setHeader('Content-Disposition', download.disposition);
  }
  download.stream.pipe(res);
};

const isUploadedFile = (file: unknown): file is UploadedFile =>
  file != null &&
  typeof file === 'object' &&
  Buffer.isBuffer((file as UploadedFile).buffer) &&
  typeof (file as UploadedFile).originalname === 'string';

const queryText = (req: EdaRequest, name: string): string | undefined => {
  const value: unknown = req.query[name];
  return typeof value === 'string' && value ? value : undefined;
};

/** The `/api/tars/eda` handlers: pwc_tars's schematic screens for the signed-in user. */
export function createTarsEdaHandlers(deps: TarsEdaHandlerDeps = {}): {
  listAgentOwners: EdaHandler;
  listRecords: EdaHandler;
  removeRecord: EdaHandler;
  downloadRecord: EdaHandler;
  listFiles: EdaHandler;
  uploadFiles: EdaHandler;
  removeFile: EdaHandler;
  downloadFile: EdaHandler;
  runRuleCommand: EdaHandler;
  downloadTruthFile: EdaHandler;
} {
  const forFeature = forFeatureWith(createFeatureReader(), deps);
  return {
    listAgentOwners: forLinkedUser('Failed to list the agents', async (_, req, res) => {
      const agents = (await deps.listAgentsWithTools?.(req, EDA_SCREEN_TOOLS)) ?? [];
      const owners: TTarsEdaAgentOwner[] = agents
        .filter((agent) => isTarsEdaAgentOwner(agent.id))
        .map((agent) => ({
          id: agent.id,
          name: agent.name || agent.id,
          features: tarsEdaAgentFeatures(agent.tools),
        }))
        .filter(({ features }) => features.records || features.rules || features.files);
      res.json(owners);
    }),
    listRecords: forFeature(
      'records',
      'Failed to list the conversions',
      async (tarsId, owner, _, res) => {
        res.json(await listTarsEdaRecords(tarsId, owner));
      },
    ),
    removeRecord: forLinkedUser('Failed to delete the conversion', async (tarsId, req, res) => {
      const id = validId(req, res);
      const agentId = id == null ? null : await rowAgent(deps, req, res);
      if (id == null || agentId === null) {
        return;
      }
      await deleteTarsEdaRecord(tarsId, id, agentId);
      res.json({ id });
    }),
    downloadRecord: forLinkedUser('Failed to download the conversion', async (tarsId, req, res) => {
      const id = validId(req, res);
      const agentId = id == null ? null : await rowAgent(deps, req, res);
      if (id == null || agentId === null) {
        return;
      }
      sendDownload(res, await downloadTarsEdaRecord(tarsId, id, agentId));
    }),
    listFiles: forFeature(
      'files',
      'Failed to list the library files',
      async (tarsId, owner, _, res) => {
        res.json(await listTarsEdaFiles(tarsId, owner));
      },
    ),
    uploadFiles: forFeature('files', 'Failed to add the files', async (tarsId, owner, req, res) => {
      const files = Array.isArray(req.files) ? req.files.filter(isUploadedFile) : [];
      if (files.length === 0) {
        res.status(400).json({ error: 'At least one file is required.' });
        return;
      }
      const result = await uploadTarsEdaFiles(
        tarsId,
        owner,
        files.map((file) => ({
          buffer: file.buffer,
          filename: file.originalname,
          mimetype: file.mimetype,
        })),
      );
      res.status(201).json(result);
    }),
    removeFile: forLinkedUser('Failed to delete the file', async (tarsId, req, res) => {
      const id = validId(req, res);
      const agentId = id == null ? null : await rowAgent(deps, req, res);
      if (id == null || agentId === null) {
        return;
      }
      await deleteTarsEdaFile(tarsId, id, agentId);
      res.json({ id });
    }),
    downloadFile: forLinkedUser('Failed to download the file', async (tarsId, req, res) => {
      const id = validId(req, res);
      const agentId = id == null ? null : await rowAgent(deps, req, res);
      if (id == null || agentId === null) {
        return;
      }
      sendDownload(res, await downloadTarsEdaFile(tarsId, id, agentId));
    }),
    runRuleCommand: forFeature(
      'rules',
      'Failed to run the command',
      async (tarsId, owner, req, res) => {
        const { command } = req.params;
        if (!RULE_COMMAND_PATTERN.test(command)) {
          res.status(404).json({ error: 'Unknown command.' });
          return;
        }
        const body: unknown = req.body;
        const args =
          body != null && typeof body === 'object' && !Array.isArray(body)
            ? (body as TTarsEdaRuleArgs)
            : {};
        res.json(await runTarsEdaRuleCommand(tarsId, owner, command, args));
      },
    ),
    downloadTruthFile: forFeature(
      'rules',
      'Failed to download the page',
      async (tarsId, _, req, res) => {
        const document = queryText(req, 'document');
        const page = queryText(req, 'page');
        if (!document || !page || !DOMAIN_ID_PATTERN.test(page)) {
          res.status(400).json({ error: 'document and page are required.' });
          return;
        }
        const stamp = queryText(req, 'stamp');
        sendDownload(res, await downloadTarsEdaTruthFile(tarsId, { document, page, stamp }));
      },
    ),
  };
}
