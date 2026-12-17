import { alternateName, isAgentsEndpoint } from 'librechat-data-provider';
import type { TTarsMessageTrace, TTarsTraceRow } from 'librechat-data-provider';

/** The provider as the chat's model menu names it; a custom endpoint keeps its own name. */
export const providerLabel = (provider: string): string =>
  (Object.prototype.hasOwnProperty.call(alternateName, provider)
    ? (alternateName as Record<string, string | undefined>)[provider]
    : undefined) || provider;

/** `gpt-5.4 (OpenAI)`, for the text report, in the panel's order. */
export const modelPathText = (provider?: string | null, model?: string | null): string =>
  [model, provider && `(${providerLabel(provider)})`].filter(Boolean).join(' ');

/**
 * The provider that served the turn's model. Older turns did not record it: a chat without an
 * agent names it as its endpoint, and a saved agent's settings tell it when they are known to be
 * the ones that ran and name the same model. Otherwise it is null rather than a guess.
 */
export function turnProvider(
  message: TTarsMessageTrace['message'],
  agent: TTarsMessageTrace['agent'],
  requestRow?: TTarsTraceRow,
  provenanceRow?: TTarsTraceRow,
): string | null {
  const recorded = provenanceRow?.payload?.provider;
  if (recorded) {
    return recorded;
  }
  const endpoint = requestRow?.payload?.endpoint;
  if (endpoint && !isAgentsEndpoint(endpoint)) {
    return endpoint;
  }
  return agent?.at_run && agent.model === message.model_name ? agent.provider : null;
}
