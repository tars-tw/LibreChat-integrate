import { Constants } from 'librechat-data-provider';
import type { TPlugin } from 'librechat-data-provider';
import type { RequestHandler } from 'express';
import { isTarsLiteLLMConfigured, tarsLiteLLMToolAuthValues } from './litellm';
import { TARS_MANAGED_KEY_ERROR } from './sysconfig';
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

/** Every auth field a keyed tool's manifest entry reads a key from. */
const TARS_KEYED_AUTH_FIELDS = new Set([
  'IMAGE_GEN_OAI_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_KEY',
  'GOOGLE_SERVICE_KEY_FILE',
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

/**
 * `POST /api/user/plugins`: refuses a personal key for a keyed tool, since a stored one would
 * never be used. The auth field is checked too, or the key could be saved under another tool's
 * name; an MCP server's own variables may share a field name and pass. Uninstalling stays open,
 * so a key saved earlier can still be removed.
 */
export const rejectTarsManagedToolKey: RequestHandler = (req, res, next) => {
  const { pluginKey, action, auth } = req.body ?? {};
  if (!isTarsConfigured() || action !== 'install') {
    next();
    return;
  }
  const savedFields = Object.entries(auth ?? {}).flatMap(([field, value]) => (value ? field : []));
  const isMCP = typeof pluginKey === 'string' && pluginKey.startsWith(Constants.mcp_prefix);
  const savesManagedKey =
    savedFields.length > 0 &&
    (getTarsKeyedTool(pluginKey) != null ||
      (!isMCP && savedFields.some((field) => TARS_KEYED_AUTH_FIELDS.has(field))));
  if (savesManagedKey) {
    res.status(403).json({ error: TARS_MANAGED_KEY_ERROR });
    return;
  }
  next();
};
