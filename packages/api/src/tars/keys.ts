import { Constants } from 'librechat-data-provider';
import type { TPlugin } from 'librechat-data-provider';
import type { RequestHandler } from 'express';
import { getTarsSysConfigValue, TARS_MANAGED_KEY_ERROR } from './sysconfig';
import { isTarsConfigured } from './client';

/** A manifest tool whose credential an admin keeps in 模型金鑰管理 (pwc_tars sys_config). */
interface TarsKeyedTool {
  /** The sys_config row holding the key. */
  sysConfigKey: string;
  /** The manifest auth field the tool's constructor reads the key from. */
  authField: string;
  /** The provider named to the user while the key is missing. */
  provider: string;
}

/**
 * Manifest tools whose key comes only from 模型金鑰管理 while pwc_tars is configured: never env,
 * never a key a user saved for themselves.
 */
const TARS_KEYED_TOOLS = new Map<string, TarsKeyedTool>([
  [
    'image_gen_oai',
    { sysConfigKey: 'KEY_OPEN_AI_API', authField: 'IMAGE_GEN_OAI_API_KEY', provider: 'OpenAI' },
  ],
  [
    'gemini_image_gen',
    { sysConfigKey: 'KEY_GEMINI_API', authField: 'GEMINI_API_KEY', provider: 'Gemini' },
  ],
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

async function applyTarsToolKey<T extends TPlugin>(tool: T): Promise<T> {
  const keyed = getTarsKeyedTool(tool.pluginKey);
  if (!keyed) {
    return tool;
  }
  if (await getTarsSysConfigValue(keyed.sysConfigKey)) {
    return { ...tool, authConfig: undefined, authenticated: true };
  }
  return {
    ...tool,
    authConfig: undefined,
    authenticated: undefined,
    missingKeyProvider: keyed.provider,
  };
}

/**
 * The tool listing with each keyed tool's credential form removed, so no user is asked for the
 * key: marked `authenticated` when 模型金鑰管理 holds it, otherwise carrying `missingKeyProvider`.
 */
export async function withTarsToolKeys<T extends TPlugin>(tools: T[]): Promise<T[]> {
  if (!isTarsConfigured()) {
    return tools;
  }
  return Promise.all(tools.map(applyTarsToolKey));
}

/**
 * A keyed tool's auth values from 模型金鑰管理, or undefined for any other tool (and while pwc_tars
 * is unconfigured), which then loads its credentials as usual. Throws when the key is unset.
 */
export async function loadTarsToolAuthValues(
  pluginKey: string,
): Promise<Record<string, string> | undefined> {
  const keyed = getTarsKeyedTool(pluginKey);
  if (!keyed) {
    return undefined;
  }
  const value = await getTarsSysConfigValue(keyed.sysConfigKey);
  if (!value) {
    throw new Error(
      `${keyed.provider} API key is not set in 模型金鑰管理 (pwc_tars sys_config "${keyed.sysConfigKey}")`,
    );
  }
  return { [keyed.authField]: value };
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
