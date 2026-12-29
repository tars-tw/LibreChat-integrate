import { logger } from '@librechat/data-schemas';
import type { DesignerComponent } from './types';

interface LangflowComponentEntry {
  display_name?: string;
  legacy?: boolean;
}

/** `GET /api/v1/all`: components by category, beside a few keys that hold something else. */
type LangflowComponentIndex = Record<string, Record<string, LangflowComponentEntry | string>>;

export interface WorkflowComponentReaderOptions {
  /** The Langflow origin, or null where Workflow is not deployed. */
  origin: string | null;
  apiKey: string | undefined;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  now?: () => number;
}

/** Reads the list again once it is older than `maxAgeMs`. Undefined when it cannot be known. */
export type WorkflowComponentReader = (
  maxAgeMs: number,
) => Promise<DesignerComponent[] | undefined>;

const DEFAULT_TIMEOUT_MS = 20_000;

const componentsOf = (index: LangflowComponentIndex): DesignerComponent[] =>
  Object.entries(index).flatMap(([category, entries]) =>
    Object.entries(entries ?? {}).flatMap(([type, entry]) =>
      typeof entry === 'object' && entry.display_name && entry.legacy !== true
        ? [{ category, name: entry.display_name, type }]
        : [],
    ),
  );

/**
 * The components this deployment's Workflow can build a flow from, which is what tells a
 * scenario Workflow could carry from one it could not. The listing is several megabytes of
 * mostly component source, so it is reduced to names and kept; a failed read serves the last
 * list rather than none.
 */
export function createWorkflowComponentReader(
  options: WorkflowComponentReaderOptions,
): WorkflowComponentReader {
  const { origin, apiKey } = options;
  const request = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  let cached: { at: number; components: DesignerComponent[] } | undefined;
  let pending: Promise<DesignerComponent[] | undefined> | undefined;

  const read = async (): Promise<DesignerComponent[] | undefined> => {
    try {
      const response = await request(`${origin}/api/v1/all`, {
        headers: { 'x-api-key': apiKey ?? '' },
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      if (!response.ok) {
        logger.warn(`[tars-designer] Workflow component list answered ${response.status}`);
        return cached?.components;
      }
      const components = componentsOf((await response.json()) as LangflowComponentIndex);
      cached = { at: now(), components };
      return components;
    } catch (error) {
      logger.warn(
        `[tars-designer] Workflow component list could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return cached?.components;
    }
  };

  return async (maxAgeMs) => {
    if (!origin || !apiKey) {
      return undefined;
    }
    if (cached && now() - cached.at < maxAgeMs) {
      return cached.components;
    }
    pending ??= read().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
