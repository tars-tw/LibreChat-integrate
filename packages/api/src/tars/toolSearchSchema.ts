/**
 * Zero-dependency leaf helpers for extending the `tool_search` definition (`load_all` schema
 * and continuation guidance). Kept separate from `tars/toolMemory.ts` so `tools/classification.ts`
 * never introduces a circular dependency through `agents/turnContext` or `agents/promptCache`.
 */
const TOOL_SEARCH_CONTINUATION_NOTE =
  'Only loads tool definitions and does NOT execute the user task. After tool_search returns, do NOT stop or reply yet — immediately invoke the loaded tool(s) to fulfill the user request.';

export function extendTarsToolSearchDescription(
  baseDescription: string | null | undefined,
): string {
  const trimmed = typeof baseDescription === 'string' ? baseDescription.trim() : '';
  if (!trimmed) {
    return TOOL_SEARCH_CONTINUATION_NOTE;
  }
  if (trimmed.includes('Only loads tool definitions')) {
    return trimmed;
  }
  return `${trimmed} ${TOOL_SEARCH_CONTINUATION_NOTE}`;
}

export function extendTarsToolSearchSchema(
  baseSchema: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const safeBase = baseSchema ?? {};
  const baseProperties =
    typeof safeBase.properties === 'object' && safeBase.properties !== null
      ? (safeBase.properties as Record<string, unknown>)
      : {};
  return {
    ...safeBase,
    properties: {
      ...baseProperties,
      load_all: {
        type: 'boolean',
        description:
          'Set to true only when keyword search did not find a suitable tool and all remaining deferred tools must be expanded as a safety fallback.',
      },
    },
  };
}
