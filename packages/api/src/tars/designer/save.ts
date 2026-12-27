import type { TEndpointsConfig, TModelsConfig } from 'librechat-data-provider';
import type { AgentAccessRecord, AuthorizedAgent } from '~/agents/access';
import type { DesignerAgentInput, DesignerSaveResult } from './types';

interface SavedAgent {
  id: string;
  name?: string | null;
  tools?: string[] | null;
}

type SaveOutcome =
  | { ok: true; value: SavedAgent }
  | { ok: false; error: { code: string; details?: unknown } };

type EditAccess<A extends AgentAccessRecord> =
  | { ok: true; value: AuthorizedAgent<'EDIT', A> }
  | { ok: false; error: { code: string } };

/** The app's own agent save paths, so a designed agent is checked like one saved by hand. */
export interface DesignerAgentWriterDeps<Req, A extends AgentAccessRecord> {
  createAgent(req: Req, input: DesignerAgentInput): Promise<SaveOutcome>;
  updateAgent(
    req: Req,
    authorized: AuthorizedAgent<'EDIT', A>,
    input: DesignerAgentInput,
  ): Promise<SaveOutcome>;
  authorizeEdit(req: Req, agentId: string): Promise<EditAccess<A>>;
}

const toResult = (outcome: SaveOutcome, fallbackName: string): DesignerSaveResult =>
  outcome.ok
    ? {
        ok: true,
        agent: {
          id: outcome.value.id,
          name: outcome.value.name ?? fallbackName,
          tools: outcome.value.tools ?? [],
        },
      }
    : { ok: false, reason: outcome.error.code };

export interface DesignerAgentWriter<Req> {
  createAgent(req: Req, input: DesignerAgentInput): Promise<DesignerSaveResult>;
  updateAgent(req: Req, agentId: string, input: DesignerAgentInput): Promise<DesignerSaveResult>;
}

export function createDesignerAgentWriter<Req, A extends AgentAccessRecord>(
  deps: DesignerAgentWriterDeps<Req, A>,
): DesignerAgentWriter<Req> {
  return {
    async createAgent(req: Req, input: DesignerAgentInput): Promise<DesignerSaveResult> {
      return toResult(await deps.createAgent(req, input), input.name);
    },
    async updateAgent(
      req: Req,
      agentId: string,
      input: DesignerAgentInput,
    ): Promise<DesignerSaveResult> {
      const access = await deps.authorizeEdit(req, agentId);
      if (!access.ok) {
        return { ok: false, reason: access.error.code };
      }
      return toResult(await deps.updateAgent(req, access.value, input), input.name);
    },
  };
}

const NOT_AGENT_PROVIDERS = new Set(['agents', 'assistants', 'azureAssistants']);

/**
 * The endpoints an agent can run on, with their models, from the app's models config. Only the
 * endpoints the app has turned on count: the models config also lists the defaults of endpoints
 * that are off, and an agent designed on one of those could never run.
 */
export function toDesignerModels(
  modelsConfig: TModelsConfig | null | undefined,
  endpointsConfig: TEndpointsConfig | null | undefined,
): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(modelsConfig ?? {}).flatMap(([endpoint, models]) =>
      NOT_AGENT_PROVIDERS.has(endpoint) || !endpointsConfig?.[endpoint] || !models?.length
        ? []
        : [[endpoint, models]],
    ),
  );
}
