import { randomUUID } from 'node:crypto';
import { Tools } from 'librechat-data-provider';
import type { TAttachment, TFile } from 'librechat-data-provider';
import type { Response } from 'express';
import type { RemoteAgentPorts, RemoteRequest } from '~/agents/remote/express';
import type { ChatCompletionResponse } from '~/agents/openai/types';
import type { RemoteAgentExecutor } from '~/agents/remote/executor';
import type { DesignerRun, DesignerRunInput } from './types';
import { resolveRequestTenantId } from '~/middleware/tenant';
import { createAgentRunEnvelope } from '~/agents/envelope';

export interface DesignerAgentRunnerDeps {
  ports: Pick<RemoteAgentPorts, 'chat'>;
  executor: Pick<RemoteAgentExecutor, 'chat'>;
  /** Whether the request's user may run this agent; the run itself does not ask. */
  canRunAgent(req: RemoteRequest, agentId: string): Promise<boolean>;
}

const noop = (): void => undefined;

/**
 * The response of a run nobody is connected to. The run's answer is taken from its output
 * port, so nothing written here is read; it only has to accept the calls.
 */
function detachedResponse(): Response {
  const response = {
    headersSent: false,
    writableEnded: false,
    locals: {},
    status: () => response,
    json: () => response,
    send: () => response,
    set: () => response,
    setHeader: () => response,
    getHeader: noop,
    flushHeaders: noop,
    write: () => true,
    end: () => response,
    on: () => response,
    once: () => response,
    off: () => response,
    removeListener: () => response,
  };
  return response as unknown as Response;
}

/**
 * A request of the same caller with a body of its own: the run's host overwrites `body`
 * with its payload, which must not happen to the chat turn the designer is called from.
 */
const detachedRequest = (req: RemoteRequest): RemoteRequest =>
  Object.assign(Object.create(Object.getPrototypeOf(req)), req, { body: {} });

const sourcesOf = (attachments: (TAttachment | TFile | null)[]): string[] => [
  ...new Set(
    attachments.flatMap((attachment) => {
      const trace =
        attachment && 'type' in attachment && attachment.type === Tools.tars_trace
          ? (attachment as TAttachment)[Tools.tars_trace]
          : undefined;
      return (trace?.step?.sources ?? []).flatMap((source) =>
        source.filename ? [source.filename] : [],
      );
    }),
  ),
];

/**
 * Runs a saved agent on one question the way the remote agent API does, inside the process:
 * no stored conversation, no personal memory, no mirror to pwc_tars. Its token usage is still
 * recorded for the caller.
 */
export function createDesignerAgentRunner(
  deps: DesignerAgentRunnerDeps,
): (req: RemoteRequest, input: DesignerRunInput) => Promise<DesignerRun> {
  return async (req: RemoteRequest, input: DesignerRunInput): Promise<DesignerRun> => {
    const failed = (error: string, status?: number): DesignerRun => ({
      ok: false,
      text: '',
      toolCalls: [],
      sources: [],
      error,
      ...(status !== undefined && { status }),
    });
    if (!(await deps.canRunAgent(req, input.agentId))) {
      return failed('The user may not run this agent', 403);
    }
    const envelope = createAgentRunEnvelope({
      protocol: 'chat.completions',
      requestId: `designer-${randomUUID()}`,
      receivedAt: Date.now(),
      principal: { id: req.user.id, role: req.user.role, tenantId: resolveRequestTenantId(req) },
      payload: {
        model: input.agentId,
        messages: [{ role: 'user', content: input.text }],
        stream: false,
        include: ['server_tool_results'],
        memory: 'none',
      },
    });
    const host = deps.ports.chat(envelope, { req: detachedRequest(req), res: detachedResponse() });
    let body: ChatCompletionResponse | undefined;
    let failure: DesignerRun | undefined;
    let artifacts: Promise<TAttachment | TFile | null>[] = [];
    await deps.executor.chat(envelope, {
      services: host.services,
      output: {
        ...host.output,
        connection: {
          isClosed: () => input.signal.aborted,
          onClose: (listener) => {
            input.signal.addEventListener('abort', listener, { once: true });
            return () => input.signal.removeEventListener('abort', listener);
          },
        },
        end: noop,
        json: (response) => {
          body = response;
        },
        error: (status, message) => {
          failure = failed(message, status);
        },
        executionError: (_error, message) => {
          failure = failed(message);
        },
        toolEnd: (options) => {
          artifacts = options.artifactPromises;
          return host.output.toolEnd(options);
        },
      },
    });
    if (failure) {
      return failure;
    }
    const message = body?.choices[0]?.message;
    if (!message) {
      return failed(input.signal.aborted ? 'The run was stopped' : 'The run returned no answer');
    }
    const settled = await Promise.all(artifacts.map((artifact) => artifact.catch(() => null)));
    return {
      ok: true,
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls: (message.tool_results ?? []).map((result) => ({
        name: result.name,
        args: result.arguments,
        output: result.output,
      })),
      sources: sourcesOf(settled),
    };
  };
}
