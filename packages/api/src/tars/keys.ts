import type { TPlugin } from 'librechat-data-provider';
import { isTarsLiteLLMConfigured, tarsLiteLLMToolAuthValues } from './litellm';
import { isTarsConfigured } from './client';

/** A manifest tool that calls a model, which on a pwc_tars deployment is a LiteLLM model. */
interface TarsKeyedTool {
  /** The manifest auth field the tool's constructor reads the key from. */
  authField: string;
}

/** The provider named to the user while no gateway is configured. */
const GATEWAY_PROVIDER = 'TARS-LLM';

/**
 * Manifest tools whose model is reached through the LiteLLM gateway while pwc_tars is
 * configured: never an env key, never a key a user saved for themselves.
 */
const TARS_KEYED_TOOLS = new Map<string, TarsKeyedTool>([
  ['image_gen_oai', { authField: 'IMAGE_GEN_OAI_API_KEY' }],
  ['gemini_image_gen', { authField: 'GEMINI_API_KEY' }],
]);

function getTarsKeyedTool(pluginKey: string): TarsKeyedTool | undefined {
  return isTarsConfigured() ? TARS_KEYED_TOOLS.get(pluginKey) : undefined;
}

/**
 * The tool listing with each keyed tool's credential form removed, so no user is asked for a
 * key: marked `authenticated` while the gateway is configured, otherwise carrying
 * `missingKeyProvider`.
 */
export async function withTarsToolKeys<T extends TPlugin>(tools: T[]): Promise<T[]> {
  if (!isTarsConfigured()) {
    return tools;
  }
  const configured = await isTarsLiteLLMConfigured();
  return tools.map((tool) => {
    if (!TARS_KEYED_TOOLS.has(tool.pluginKey)) {
      return tool;
    }
    return configured
      ? { ...tool, authConfig: undefined, authenticated: true }
      : {
          ...tool,
          authConfig: undefined,
          authenticated: undefined,
          missingKeyProvider: GATEWAY_PROVIDER,
        };
  });
}

/**
 * A keyed tool's auth values: the gateway's key and address for the tool's ``model``. Undefined
 * for any other tool (and while pwc_tars is unconfigured), which then loads its credentials as
 * usual. Throws when the gateway does not serve the model.
 */
export async function loadTarsToolAuthValues(
  pluginKey: string,
  gateway?: { model?: string; tarsId?: string | null },
): Promise<Record<string, string> | undefined> {
  const keyed = getTarsKeyedTool(pluginKey);
  if (!keyed) {
    return undefined;
  }
  const routed = await tarsLiteLLMToolAuthValues(keyed.authField, gateway?.model, gateway?.tarsId);
  if (!routed) {
    throw new Error(
      `Image model "${gateway?.model ?? ''}" is not a TARS-LLM model (add it in TARS-LLM's Admin UI)`,
    );
  }
  return routed;
}
