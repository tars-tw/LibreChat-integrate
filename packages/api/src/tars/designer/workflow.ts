import type { DesignerBuiltFlow, DesignerComponentDescription, DesignerFlowInput } from './types';
import { signWorkflowServiceToken } from '~/tars/workflow/service';

export interface WorkflowBuilderOptions {
  /** The Langflow origin, or null where Workflow is not deployed. */
  origin: string | null;
  /** The secret Langflow's service routes are signed with (`TARS_LANGFLOW_SSO_SECRET`). */
  secret: string | undefined;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

/** A build Langflow turned down, with its own words for why. */
export class WorkflowBuildError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'WorkflowBuildError';
    this.status = status;
    this.code = code;
  }
}

export interface WorkflowBuilder {
  /** Builds `flow` in the user's Workflow account, or replaces the flow `flow.flowId` names. */
  build(tarsId: string, flow: DesignerFlowInput, timeoutMs: number): Promise<DesignerBuiltFlow>;
  /** Inputs, outputs and fields of component types as the user may use them. */
  describe(
    tarsId: string,
    componentTypes: string[],
    timeoutMs: number,
  ): Promise<Record<string, DesignerComponentDescription>>;
}

interface LangflowBuiltFlow {
  flow_id: string;
  name: string;
  project_id: string | null;
  published: boolean;
  tool_name: string | null;
  triggers: { id: string; name: string; kind: string; state: string }[];
}

interface LangflowRefusal {
  detail?: { code?: string; message?: string } | string;
  code?: string;
  message?: string;
}

const UNCONFIGURED = 'Workflow 尚未設定：這個部署沒有 Langflow 位址或服務金鑰';

/** Langflow answers a refusal as `{detail: {code, message}}`, and as the bare pair on a 404. */
const refusalOf = (status: number, body: LangflowRefusal | null): WorkflowBuildError => {
  const detail = typeof body?.detail === 'object' ? body.detail : body;
  const text = typeof body?.detail === 'string' ? body.detail : detail?.message;
  if (status === 404 && !detail?.code) {
    return new WorkflowBuildError(
      'Langflow 沒有建立流程的路由（版本過舊）',
      status,
      'builder_unavailable',
    );
  }
  return new WorkflowBuildError(
    text ?? `Langflow 回應 ${status}`,
    status,
    detail?.code ?? 'refused',
  );
};

/**
 * Langflow's `/api/v1/tars/builder` routes, called with this backend's service token on behalf
 * of the pwc_tars user it names. Langflow builds as that user, so it decides what they may use.
 */
export function createWorkflowBuilder(options: WorkflowBuilderOptions): WorkflowBuilder {
  const request = options.fetch ?? fetch;

  const call = async <Body>(
    method: 'POST' | 'PUT',
    path: string,
    body: object,
    timeoutMs: number,
  ): Promise<Body> => {
    if (!options.origin || !options.secret) {
      throw new WorkflowBuildError(UNCONFIGURED, 503, 'unconfigured');
    }
    let response: Response;
    try {
      response = await request(`${options.origin}/api/v1/tars/builder${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${signWorkflowServiceToken(options.secret)}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new WorkflowBuildError(
        `連不上 Langflow：${error instanceof Error ? error.message : String(error)}`,
        503,
        'unreachable',
      );
    }
    if (!response.ok) {
      throw refusalOf(
        response.status,
        (await response.json().catch(() => null)) as LangflowRefusal | null,
      );
    }
    return (await response.json()) as Body;
  };

  return {
    async build(tarsId, flow, timeoutMs) {
      const built = await call<LangflowBuiltFlow>(
        flow.flowId ? 'PUT' : 'POST',
        flow.flowId ? `/flows/${encodeURIComponent(flow.flowId)}` : '/flows',
        {
          tars_id: tarsId,
          spec: flow.spec,
          ...(flow.toolName && { tool_name: flow.toolName }),
          ...(flow.toolDescription && { tool_description: flow.toolDescription }),
        },
        timeoutMs,
      );
      return {
        flowId: built.flow_id,
        name: built.name,
        projectId: built.project_id,
        toolName: built.published ? built.tool_name : null,
        triggers: built.triggers.map(({ name, kind, state }) => ({ name, kind, state })),
      };
    },
    describe: (tarsId, componentTypes, timeoutMs) =>
      call<Record<string, DesignerComponentDescription>>(
        'POST',
        '/components/describe',
        { tars_id: tarsId, component_types: componentTypes },
        timeoutMs,
      ),
  };
}
