import { createHash } from 'crypto';
import { logger } from '@librechat/data-schemas';
import type { TTokenConfigMap, TCustomConfig, TEndpoint } from 'librechat-data-provider';
import type { InitializeResultBase, SpeechTransport, TokenConfig } from '~/types';
import { getTarsSysConfigValue } from './sysconfig';
import { isTarsConfigured } from './client';

/**
 * pwc_tars sys_config rows naming the LiteLLM gateway every pwc_tars model is called
 * through, with the one virtual key both apps share.
 */
const TARS_LITELLM_BASE_URL = 'KEY_LITELLM_BASE_URL';
const TARS_LITELLM_API_KEY = 'KEY_LITELLM_API_KEY';

/** Headers the gateway reads: the requested reasoning level, the user and the calling app. */
const REASONING_HEADER = 'x-tars-reasoning-effort';
const CUSTOMER_HEADER = 'x-litellm-customer-id';
const TAGS_HEADER = 'x-litellm-tags';
const APP_TAG = 'app=librechat';

/** How long the gateway's model list is trusted, and how long one read may take. */
const MODEL_LIST_TTL_MS = 60_000;
const MODEL_LIST_TIMEOUT_MS = 3_000;

const REASONING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type TarsReasoningLevel = (typeof REASONING_LEVELS)[number];
const LEVEL_SET: ReadonlySet<string> = new Set(REASONING_LEVELS);

/** Where a model call goes when LiteLLM serves it. */
export interface TarsLiteLLMRoute {
  /** Gateway root, without `/v1`. */
  baseURL: string;
  apiKey: string;
}

async function resolveTarsLiteLLMGateway(): Promise<TarsLiteLLMRoute | null> {
  const [baseURL, apiKey] = await Promise.all([
    getTarsSysConfigValue(TARS_LITELLM_BASE_URL),
    getTarsSysConfigValue(TARS_LITELLM_API_KEY),
  ]);
  if (!baseURL || !apiKey) {
    return null;
  }
  return {
    baseURL: baseURL.trim().replace(/\/+$/, '').replace(/\/v1$/, ''),
    apiKey: apiKey.trim(),
  };
}

/** LibreChat endpoints the gateway's chat models are listed under. */
export type TarsLiteLLMEndpoint = 'openAI' | 'anthropic' | 'google';

/** A gateway model: its LiteLLM provider, what it is for and how much input it takes. */
interface GatewayModel {
  provider: string;
  chat: boolean;
  /** Input tokens the model accepts, when LiteLLM knows. */
  contextWindow?: number;
  /** Output tokens one reply may run to, when LiteLLM knows. */
  maxOutputTokens?: number;
  /** Whether LiteLLM marks the model as unable to read images. */
  textOnly: boolean;
  /** What the model costs, USD per 1M tokens, when LiteLLM prices both input and output. */
  rates?: TokenConfig;
}

type GatewayModels = ReadonlyMap<string, GatewayModel>;

/** Whether the LiteLLM gateway every pwc_tars model is called through is configured. */
export async function isTarsLiteLLMConfigured(): Promise<boolean> {
  return (await resolveTarsLiteLLMGateway()) != null;
}

/** The endpoints whose models a pwc_tars deployment reaches only through the gateway. */
const TARS_GATEWAY_ENDPOINTS = [
  'openAI',
  'anthropic',
  'google',
] as const satisfies readonly TarsLiteLLMEndpoint[];

/** Built-in endpoints that call their provider themselves; LiteLLM serves those models instead. */
const TARS_DIRECT_ENDPOINTS = ['azureOpenAI', 'bedrock'] as const;

/** A default endpoint's entry as the endpoint config service builds it; `false` is off. */
export type DefaultEndpointEntry = {
  userProvide: boolean;
  userProvideURL?: boolean;
};

/**
 * The default endpoints with OpenAI, Anthropic and Google on, asking no user for a key or URL,
 * whenever pwc_tars is configured: their models come from the gateway pwc_tars's sys_config
 * names, so no `.env` key is needed to enable them and none set there is used. Azure OpenAI and
 * Bedrock are off there whatever `.env` holds: {@link refuseTarsDirectProvider}.
 */
export function withTarsGatewayEndpoints<T extends object = DefaultEndpointEntry>(
  endpoints: Readonly<Record<string, T | false | null | undefined>>,
): Record<string, T | DefaultEndpointEntry | false | null | undefined> {
  if (!isTarsConfigured()) {
    return { ...endpoints };
  }
  const result: Record<string, T | DefaultEndpointEntry | false | null | undefined> = {
    ...endpoints,
  };
  for (const endpoint of TARS_GATEWAY_ENDPOINTS) {
    result[endpoint] = { userProvide: false };
  }
  for (const endpoint of TARS_DIRECT_ENDPOINTS) {
    result[endpoint] = false;
  }
  return result;
}

interface ModelListCache {
  gateway: string;
  models: GatewayModels | null;
  at: number;
}

/** `model_info.mode` values of a model the chat endpoints can offer. */
const CHAT_MODES: ReadonlySet<string> = new Set(['chat', 'completion', 'responses']);
/** Self-hosted models: LibreChat lists them on its vLLM endpoint, from pwc_tars's registry. */
const LOCAL_PROVIDERS: ReadonlySet<string> = new Set([
  'hosted_vllm',
  'vllm',
  'ollama',
  'ollama_chat',
]);
const ENDPOINT_BY_PROVIDER: Readonly<Record<string, TarsLiteLLMEndpoint>> = {
  anthropic: 'anthropic',
  gemini: 'google',
  vertex_ai: 'google',
  vertex_ai_beta: 'google',
};
/** LiteLLM providers whose models the OpenAI endpoint lists: OpenAI's own models, wherever deployed. */
const OPENAI_PROVIDERS: ReadonlySet<string> = new Set([
  'openai',
  'azure',
  'azure_ai',
  'text-completion-openai',
]);
/**
 * The group name of a LiteLLM provider that gets a group of its own: LibreChat's known name for
 * it where it has one, so the model picker shows its icon. Any other provider is named as is.
 */
const PROVIDER_GROUP_NAMES: Readonly<Record<string, string>> = {
  deepseek: 'DeepSeek',
  xai: 'xAI',
  mistral: 'Mistral',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  perplexity: 'Perplexity',
  cohere: 'Cohere',
  cohere_chat: 'Cohere',
  together_ai: 'together.ai',
  fireworks_ai: 'Fireworks',
  moonshot: 'Moonshot',
};

/**
 * The `baseURL` of a custom endpoint that lists and serves the gateway's chat models of the
 * LiteLLM providers named after it (`tars://litellm/deepseek`, comma-separated for several).
 * {@link withTarsLiteLLMProviderEndpoints} writes one per provider group; a librechat.yaml
 * endpoint written the same way claims its providers instead.
 */
export const TARS_LITELLM_ENDPOINT_PREFIX = 'tars://litellm/';

/** The LiteLLM providers a custom endpoint's `baseURL` claims; null for any other endpoint. */
export function tarsLiteLLMEndpointProviders(baseURL?: string | null): string[] | null {
  const value = baseURL?.trim() ?? '';
  if (!value.startsWith(TARS_LITELLM_ENDPOINT_PREFIX)) {
    return null;
  }
  const providers = value
    .slice(TARS_LITELLM_ENDPOINT_PREFIX.length)
    .split(',')
    .map((provider) => provider.trim().toLowerCase())
    .filter(Boolean);
  return providers.length ? providers : null;
}

/** Every LiteLLM provider the given custom endpoints claim. */
export function claimedTarsLiteLLMProviders(
  customEndpoints?: ReadonlyArray<{ baseURL?: string | null }> | null,
): ReadonlySet<string> {
  const claimed = new Set<string>();
  for (const endpoint of customEndpoints ?? []) {
    for (const provider of tarsLiteLLMEndpointProviders(endpoint.baseURL) ?? []) {
      claimed.add(provider);
    }
  }
  return claimed;
}

interface GatewayModelRow {
  model_name?: unknown;
  litellm_params?: ({ model?: unknown; custom_llm_provider?: unknown } & GatewayPrices) | null;
  model_info?:
    | ({
        mode?: unknown;
        max_input_tokens?: unknown;
        max_output_tokens?: unknown;
        supports_vision?: unknown;
        tars?: { context_windows?: unknown } | null;
      } & GatewayPrices)
    | null;
}

/** LiteLLM's per-token prices, in USD. */
interface GatewayPrices {
  input_cost_per_token?: unknown;
  output_cost_per_token?: unknown;
  cache_read_input_token_cost?: unknown;
  cache_creation_input_token_cost?: unknown;
  cache_creation_input_token_cost_above_1hr?: unknown;
}

let modelList: ModelListCache | null = null;
let modelListInflight: Promise<GatewayModels | null> | null = null;

function providerOf(params: GatewayModelRow['litellm_params']): string {
  const explicit = params?.custom_llm_provider;
  if (typeof explicit === 'string' && explicit.trim()) {
    return explicit.trim().toLowerCase();
  }
  const model = typeof params?.model === 'string' ? params.model : '';
  const slash = model.indexOf('/');
  return slash > 0 ? model.slice(0, slash).toLowerCase() : 'openai';
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** pwc_tars's own precedence: the model's `tars` block over what LiteLLM lists for it. */
function contextWindowOf(info: GatewayModelRow['model_info']): number | undefined {
  return positiveInt(info?.tars?.context_windows) ?? positiveInt(info?.max_input_tokens);
}

/**
 * A price as LibreChat's rate (USD per 1M tokens). A custom price on the deployment
 * (`litellm_params`) wins over LiteLLM's price list (`model_info`), as LiteLLM bills it.
 */
function rateOf(row: GatewayModelRow, key: keyof GatewayPrices): number | undefined {
  for (const source of [row.litellm_params, row.model_info]) {
    const value = source?.[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.round(value * 1e12) / 1e6;
    }
  }
  return undefined;
}

/**
 * The model's rates in the shape billing and the cost display both read: cache rates
 * under `read` / `write` / `write1h` for `getCacheMultiplier` and under `cacheRead` /
 * `cacheWrite` for the client. Undefined unless LiteLLM prices both input and output,
 * since an entry without them would bill the default rate.
 */
function ratesOf(row: GatewayModelRow): TokenConfig | undefined {
  const prompt = rateOf(row, 'input_cost_per_token');
  const completion = rateOf(row, 'output_cost_per_token');
  if (prompt == null || completion == null) {
    return undefined;
  }
  const rates: TokenConfig = { prompt, completion };
  const read = rateOf(row, 'cache_read_input_token_cost');
  const write = rateOf(row, 'cache_creation_input_token_cost');
  const write1h = rateOf(row, 'cache_creation_input_token_cost_above_1hr');
  if (read != null) {
    rates.read = read;
    rates.cacheRead = read;
  }
  if (write != null) {
    rates.write = write;
    rates.cacheWrite = write;
  }
  if (write1h != null) {
    rates.write1h = write1h;
  }
  return rates;
}

function toGatewayModels(rows: GatewayModelRow[]): GatewayModels {
  const models = new Map<string, GatewayModel>();
  for (const row of rows) {
    if (typeof row.model_name !== 'string' || !row.model_name || models.has(row.model_name)) {
      continue;
    }
    const mode = row.model_info?.mode;
    models.set(row.model_name, {
      provider: providerOf(row.litellm_params),
      chat: mode == null || (typeof mode === 'string' && CHAT_MODES.has(mode)),
      contextWindow: contextWindowOf(row.model_info),
      maxOutputTokens: positiveInt(row.model_info?.max_output_tokens),
      textOnly: row.model_info?.supports_vision === false,
      rates: ratesOf(row),
    });
  }
  return models;
}

async function fetchGatewayModels(route: TarsLiteLLMRoute): Promise<GatewayModels | null> {
  try {
    const response = await fetch(`${route.baseURL}/model/info`, {
      headers: { Authorization: `Bearer ${route.apiKey}` },
      signal: AbortSignal.timeout(MODEL_LIST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const body = (await response.json()) as { data?: GatewayModelRow[] };
    return toGatewayModels(Array.isArray(body.data) ? body.data : []);
  } catch (error) {
    logger.warn(
      '[tars/litellm] Could not read the gateway model list; pwc_tars models are unavailable',
      {
        error: error instanceof Error ? error.message : String(error),
      },
    );
    return null;
  }
}

/** The models the gateway serves to this key, read at most once a minute; null when it cannot answer. */
async function getGatewayModels(route: TarsLiteLLMRoute): Promise<GatewayModels | null> {
  const gateway = `${route.baseURL}|${route.apiKey}`;
  if (modelList?.gateway === gateway && Date.now() - modelList.at < MODEL_LIST_TTL_MS) {
    return modelList.models;
  }
  modelListInflight =
    modelListInflight ??
    fetchGatewayModels(route).then((models) => {
      modelList = { gateway, models, at: Date.now() };
      modelListInflight = null;
      noticeProviderGroups(models);
      return models;
    });
  return modelListInflight;
}

/**
 * A digest of the gateway's model list (names, providers, limits and prices) that changes when
 * the list does, whatever order LiteLLM answers in. Null without pwc_tars or while the gateway
 * cannot be read. Answered from the cached list, so an open page can ask often.
 */
export async function getTarsLiteLLMModelsVersion(): Promise<string | null> {
  const models = await readGatewayModels();
  if (!models) {
    return null;
  }
  const rows = [...models].sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 16);
}

/** Drops the cached gateway model list. */
export function invalidateTarsLiteLLMModels(): void {
  modelList = null;
  modelListInflight = null;
}

/**
 * The gateway to call ``model`` through, or null when it does not serve the model.
 *
 * LiteLLM is where pwc_tars models and their provider keys are managed. Null says only that
 * the gateway is not the way to this model: an endpoint decides what follows with
 * {@link requireTarsLiteLLMRoute} or {@link resolveTarsCustomLiteLLMRoute}.
 */
export async function resolveTarsLiteLLMRoute(
  model: string | undefined,
): Promise<TarsLiteLLMRoute | null> {
  if (!model) {
    return null;
  }
  const route = await resolveTarsLiteLLMGateway();
  if (!route) {
    return null;
  }
  const models = await getGatewayModels(route);
  return models?.has(model) ? route : null;
}

const unavailableModel = (model: string | undefined): Error =>
  new Error(
    `Model "${model ?? ''}" is not available: models are served through TARS-LLM (add it in TARS-LLM's Admin UI)`,
  );

/**
 * The gateway route for a model of an endpoint whose provider is reached only through
 * LiteLLM on a pwc_tars deployment (OpenAI, Anthropic, Google, speech). A model the gateway
 * does not serve, or any model while the gateway cannot be read, is refused rather than sent
 * on the endpoint's own path with an env or personal key. Without pwc_tars it is
 * {@link resolveTarsLiteLLMRoute}.
 */
export async function requireTarsLiteLLMRoute(
  model: string | undefined,
): Promise<TarsLiteLLMRoute | null> {
  const route = await resolveTarsLiteLLMRoute(model);
  if (route || !isTarsConfigured()) {
    return route;
  }
  throw unavailableModel(model);
}

/** Asked of a model the gateway does not serve: whether pwc_tars deployed it on its own vLLM hosts. */
export type TarsAdapterCheck = (model: string) => Promise<boolean>;

/**
 * The gateway route for a model of a custom endpoint, or null when the endpoint may call its own
 * host. On a pwc_tars deployment that is only a LoRA adapter on pwc_tars's vLLM hosts, which
 * LiteLLM does not serve: `isAdapter` says so, and only an endpoint on those hosts passes one.
 * Any other model the gateway does not serve, and every model while the gateway cannot be read
 * (a gateway model cannot be told from an adapter then), is refused rather than sent to the
 * endpoint's own base URL with its own key. Without pwc_tars the endpoint keeps its own path.
 */
export async function resolveTarsCustomLiteLLMRoute(
  model: string | undefined,
  isAdapter?: TarsAdapterCheck,
): Promise<TarsLiteLLMRoute | null> {
  if (!isTarsConfigured()) {
    return null;
  }
  const route = await resolveTarsLiteLLMGateway();
  const models = route ? await getGatewayModels(route) : null;
  if (route && model && models?.has(model)) {
    return route;
  }
  if (models && model && (await isAdapter?.(model))) {
    return null;
  }
  throw unavailableModel(model);
}

/**
 * The models loaded on pwc_tars's vLLM hosts that a chat can run on: the gateway's chat models
 * among them, and the adapters pwc_tars deployed. Nothing while the gateway cannot be read,
 * since {@link resolveTarsCustomLiteLLMRoute} refuses every one of them then.
 */
export async function listTarsLocalChatModels(
  loaded: readonly string[],
  isAdapter: TarsAdapterCheck,
): Promise<string[]> {
  const models = await readGatewayModels();
  if (!models) {
    return [];
  }
  const usable = await Promise.all(
    loaded.map((name) => {
      const served = models.get(name);
      return served ? served.chat : isAdapter(name);
    }),
  );
  return loaded.filter((_name, index) => usable[index]);
}

/**
 * Refuses a built-in endpoint that would call its provider itself on a pwc_tars deployment, before
 * any env, personal or ambient cloud credential is read. Its models belong in LiteLLM.
 */
export function refuseTarsDirectProvider(endpoint: (typeof TARS_DIRECT_ENDPOINTS)[number]): void {
  if (!isTarsConfigured()) {
    return;
  }
  throw new Error(
    `The ${endpoint} endpoint is not available: models are served through TARS-LLM (add them in TARS-LLM's Admin UI)`,
  );
}

/** The gateway's models on a pwc_tars deployment; null without one, or while it cannot be read. */
async function readGatewayModels(): Promise<GatewayModels | null> {
  if (!isTarsConfigured()) {
    return null;
  }
  const route = await resolveTarsLiteLLMGateway();
  return route ? getGatewayModels(route) : null;
}

/**
 * The context window LiteLLM lists for ``model`` (its `model_info.tars.context_windows`, else
 * `max_input_tokens`), so a limit set in LiteLLM's Admin UI is the one a turn is held to.
 * Undefined for a model the gateway does not list or gives no window for: the caller keeps
 * its own lookup by model name.
 */
export async function getTarsLiteLLMContextWindow(
  model: string | null | undefined,
): Promise<number | undefined> {
  if (!model) {
    return undefined;
  }
  return (await readGatewayModels())?.get(model)?.contextWindow;
}

/**
 * Whether LiteLLM marks ``model`` as unable to read images (`model_info.supports_vision: false`).
 * Only an explicit `false` counts: a model the gateway does not list, or lists without the flag,
 * keeps receiving images.
 */
export async function isTarsLiteLLMTextOnly(model: string | null | undefined): Promise<boolean> {
  if (!model) {
    return false;
  }
  return (await readGatewayModels())?.get(model)?.textOnly === true;
}

/** Keys a reply's output limit travels under, on the client options and in its `modelKwargs`. */
const OUTPUT_LIMIT_KEYS = [
  'maxTokens',
  'maxOutputTokens',
  'max_tokens',
  'max_output_tokens',
  'max_completion_tokens',
] as const;

type OutputLimits = Partial<Record<(typeof OUTPUT_LIMIT_KEYS)[number], unknown>>;

/** Lowers every output limit ``target`` sets above ``limit``; one it does not set stays unset. */
function capOutputLimits(target: OutputLimits | null | undefined, limit: number): void {
  if (!target) {
    return;
  }
  for (const key of OUTPUT_LIMIT_KEYS) {
    const value = target[key];
    if (typeof value === 'number' && value > limit) {
      target[key] = limit;
    }
  }
}

/**
 * Holds an endpoint's built options to what LiteLLM lists for the model, in place: its
 * prices become the model's `endpointTokenConfig` entry (with its context window), so
 * transactions and the cost display use the rates LiteLLM bills at, and a requested output
 * limit above its `max_output_tokens` is lowered to it. A model the gateway does not list,
 * or lists without that field, is left as the endpoint built it.
 *
 * LiteLLM's tiered prices (above 272k tokens, flex, priority, batches) are not carried:
 * an `endpointTokenConfig` entry holds one rate per token type.
 */
export async function holdToTarsLiteLLMModel(options: InitializeResultBase): Promise<void> {
  const llmConfig = options.llmConfig as OutputLimits & {
    model?: unknown;
    modelKwargs?: OutputLimits | null;
  };
  const model = typeof llmConfig?.model === 'string' ? llmConfig.model : undefined;
  const listed = model ? (await readGatewayModels())?.get(model) : undefined;
  if (!model || !listed) {
    return;
  }
  if (listed.maxOutputTokens != null) {
    capOutputLimits(llmConfig, listed.maxOutputTokens);
    capOutputLimits(llmConfig.modelKwargs, listed.maxOutputTokens);
  }
  if (listed.rates) {
    const entry: TokenConfig = { ...listed.rates };
    if (listed.contextWindow != null) {
      entry.context = listed.contextWindow;
    }
    options.endpointTokenConfig = { ...options.endpointTokenConfig, [model]: entry };
  }
}

/** The client-facing rates of a gateway model; billing-only keys stay out. */
function clientRates(rates: TokenConfig): TTokenConfigMap[string][string] {
  return {
    prompt: rates.prompt,
    completion: rates.completion,
    ...(rates.cacheRead != null && { cacheRead: rates.cacheRead }),
    ...(rates.cacheWrite != null && { cacheWrite: rates.cacheWrite }),
  };
}

/**
 * What LiteLLM lists for every model of a token-config map, in place of the map's own:
 * always the context window and the output limit (the parameters panel ends its output
 * setting there), and the rates as well when the map carries pricing.
 */
export async function withTarsLiteLLMTokenomics(
  map: TTokenConfigMap,
  includePricing = false,
): Promise<TTokenConfigMap> {
  const models = await readGatewayModels();
  if (!models) {
    return map;
  }
  const resolved: TTokenConfigMap = {};
  for (const [endpoint, entry] of Object.entries(map)) {
    const next: TTokenConfigMap[string] = {};
    for (const [model, tokenomics] of Object.entries(entry)) {
      const listed = models.get(model);
      next[model] = {
        ...tokenomics,
        ...(includePricing && listed?.rates && clientRates(listed.rates)),
        ...(listed?.contextWindow != null && { context: listed.contextWindow }),
        ...(listed?.maxOutputTokens != null && { maxOutput: listed.maxOutputTokens }),
      };
    }
    resolved[endpoint] = next;
  }
  return resolved;
}

/** Whether a gateway model is a chat model LibreChat lists through the gateway (not a vLLM one). */
function isGatewayChatModel(model: GatewayModel): boolean {
  return model.chat && !LOCAL_PROVIDERS.has(model.provider);
}

/** A chat model's provider when it is listed in a group of its own rather than a built-in endpoint. */
function ownGroupProvider(model: GatewayModel): string | null {
  if (!isGatewayChatModel(model) || ENDPOINT_BY_PROVIDER[model.provider]) {
    return null;
  }
  return OPENAI_PROVIDERS.has(model.provider) ? null : model.provider;
}

/**
 * The built-in endpoint a chat model belongs to. A model in a group of its own belongs to
 * none when ``listing`` (people pick it from its group); when checking a request it still
 * belongs to OpenAI, where it was listed before the groups existed, so a conversation or
 * agent saved with it there keeps working.
 */
function endpointOf(model: GatewayModel, listing: boolean): TarsLiteLLMEndpoint | null {
  if (!isGatewayChatModel(model)) {
    return null;
  }
  const builtIn = ENDPOINT_BY_PROVIDER[model.provider];
  if (builtIn) {
    return builtIn;
  }
  return listing && ownGroupProvider(model) ? null : 'openAI';
}

/** The gateway's chat models, by name, keeping those `keep` accepts; null while it is unset or cannot answer. */
async function listGatewayChatModels(
  keep: (model: GatewayModel) => boolean,
): Promise<string[] | null> {
  const route = await resolveTarsLiteLLMGateway();
  const models = route ? await getGatewayModels(route) : null;
  if (!models) {
    return null;
  }
  const listed: string[] = [];
  for (const [name, model] of models) {
    if (keep(model)) {
      listed.push(name);
    }
  }
  return listed;
}

/**
 * The models a `tars://litellm/<provider>` custom endpoint offers: the gateway's chat models
 * of those providers. Nothing while pwc_tars, or the gateway, is not configured or cannot answer.
 */
export async function getTarsLiteLLMProviderModels(
  providers: readonly string[],
): Promise<string[]> {
  if (!isTarsConfigured()) {
    return [];
  }
  const wanted = new Set(providers);
  return (
    (await listGatewayChatModels(
      (model) => isGatewayChatModel(model) && wanted.has(model.provider),
    )) ?? []
  );
}

/** A provider group's custom endpoint: listed from the gateway and called through it. */
interface ProviderGroup {
  name: string;
  providers: string[];
  models: string[];
}

/** The gateway's chat models in groups of their own, one per group name, in name order. */
function providerGroups(models: GatewayModels): ProviderGroup[] {
  const groups = new Map<string, ProviderGroup>();
  for (const [modelName, model] of models) {
    const provider = ownGroupProvider(model);
    if (!provider) {
      continue;
    }
    const name = PROVIDER_GROUP_NAMES[provider] ?? provider;
    const group = groups.get(name) ?? { name, providers: [], models: [] };
    if (!group.providers.includes(provider)) {
      group.providers.push(provider);
    }
    group.models.push(modelName);
    groups.set(name, group);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Which provider groups exist, whatever their models: only a change here needs a config reload. */
function groupsSignature(models: GatewayModels): string {
  return providerGroups(models)
    .map((group) => `${group.name}:${group.providers.join(',')}`)
    .join('|');
}

/** The custom endpoint a provider group gets: the gateway's models, called with its shared key. */
function providerGroupEndpoint(group: ProviderGroup): Partial<TEndpoint> {
  return {
    name: group.name,
    apiKey: '${tars:KEY_LITELLM_API_KEY}',
    baseURL: `${TARS_LITELLM_ENDPOINT_PREFIX}${group.providers.join(',')}`,
    models: { default: group.models },
    titleConvo: true,
    titleModel: 'current_model',
    modelDisplayLabel: group.name,
    /** Custom endpoints stream without usage unless asked, which would leave tokens uncounted. */
    addParams: { streamUsage: true },
  };
}

/** What the base config was last built with, so a later model list read can tell it is stale. */
const providerEndpoints: {
  signature: string | null;
  notified: string | null;
  failed: boolean;
  onChange: (() => void) | null;
} = { signature: null, notified: null, failed: false, onChange: null };

/** Asks for a config reload once the gateway's provider groups differ from the ones the config holds. */
function noticeProviderGroups(models: GatewayModels | null): void {
  if (!models || providerEndpoints.signature == null || !providerEndpoints.onChange) {
    return;
  }
  const signature = groupsSignature(models);
  if (signature === providerEndpoints.signature || signature === providerEndpoints.notified) {
    return;
  }
  providerEndpoints.notified = signature;
  logger.info("[tars/litellm] The gateway's provider groups changed; reloading the config");
  providerEndpoints.onChange();
}

/**
 * The config with one custom endpoint per LiteLLM provider the built-in endpoints do not stand
 * for (DeepSeek, xAI, ...), so the model picker groups the gateway's models by the provider
 * LiteLLM names: OpenAI's own on OpenAI, Claude on Anthropic, Gemini on Google, every other
 * provider on its own. Written ahead of the librechat.yaml custom endpoints, skipping a provider
 * one of them claims and a name one of them takes. ``onChange`` is asked to reload the config
 * when a later read of the model list finds the groups changed. Unchanged without pwc_tars;
 * unchanged, and reported by {@link tarsLiteLLMEndpointsInjectionFailed}, while the gateway
 * cannot answer.
 */
export async function withTarsLiteLLMProviderEndpoints<T extends Partial<TCustomConfig>>(
  config: T,
  options: { onChange?: () => void } = {},
): Promise<T> {
  providerEndpoints.onChange = options.onChange ?? providerEndpoints.onChange;
  providerEndpoints.signature = null;
  providerEndpoints.notified = null;
  providerEndpoints.failed = false;
  if (!isTarsConfigured()) {
    return config;
  }
  const route = await resolveTarsLiteLLMGateway();
  const models = route ? await getGatewayModels(route) : null;
  if (!models) {
    providerEndpoints.failed = route != null;
    return config;
  }
  providerEndpoints.signature = groupsSignature(models);
  const custom = config.endpoints?.custom ?? [];
  const claimed = claimedTarsLiteLLMProviders(custom);
  const taken = new Set(custom.map((endpoint) => endpoint.name?.toLowerCase()));
  const added = providerGroups(models)
    .filter(
      (group) =>
        !taken.has(group.name.toLowerCase()) &&
        !group.providers.some((provider) => claimed.has(provider)),
    )
    .map(providerGroupEndpoint);
  if (!added.length) {
    return config;
  }
  return { ...config, endpoints: { ...config.endpoints, custom: [...added, ...custom] } };
}

/** Whether the last config load could not read the gateway to write its provider groups. */
export function tarsLiteLLMEndpointsInjectionFailed(): boolean {
  return providerEndpoints.failed;
}

/**
 * The chat models an endpoint offers: on a pwc_tars deployment, LiteLLM's.
 *
 * OpenAI's models (OpenAI, Azure) are listed on the OpenAI endpoint, which reaches them
 * through the gateway; Gemini and Vertex AI on Google; Claude on Anthropic; every other
 * provider in a group of its own ({@link withTarsLiteLLMProviderEndpoints}). Self-hosted
 * models stay on the vLLM endpoint. Pass ``listing`` where the list is shown to people;
 * leave it out where a request's model is checked, which still finds the other providers'
 * models under OpenAI (see {@link endpointOf}). Nothing is listed while the gateway is unset
 * or cannot answer (pwc_tars down included); ``load`` lists the endpoint only on a
 * deployment without pwc_tars.
 */
export async function withTarsLiteLLMModels(
  endpoint: TarsLiteLLMEndpoint,
  load: () => Promise<string[]>,
  listing = false,
): Promise<string[]> {
  if (!isTarsConfigured()) {
    return load();
  }
  return (await listGatewayChatModels((model) => endpointOf(model, listing) === endpoint)) ?? [];
}

/** Headers every gateway call carries. The level is a request; the gateway holds it to the model's policy. */
export function tarsLiteLLMHeaders(params: {
  tarsId?: string | null;
  level?: TarsReasoningLevel;
}): Record<string, string> {
  const headers: Record<string, string> = { [TAGS_HEADER]: APP_TAG };
  const tarsId = params.tarsId?.trim();
  if (tarsId) {
    headers[CUSTOMER_HEADER] = tarsId;
  }
  if (params.level) {
    headers[REASONING_HEADER] = params.level;
  }
  return headers;
}

function asLevel(value: unknown): TarsReasoningLevel | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const level = value.trim().toLowerCase();
  if (level === 'none') {
    return 'off';
  }
  return LEVEL_SET.has(level) ? (level as TarsReasoningLevel) : undefined;
}

/** A token budget as a level; ``-1`` (dynamic) leaves the choice to the policy default. */
function levelOfBudget(budget: unknown): TarsReasoningLevel | undefined {
  if (typeof budget !== 'number' || budget < 0) {
    return undefined;
  }
  if (budget === 0) {
    return 'off';
  }
  if (budget <= 2048) {
    return 'low';
  }
  return budget <= 8192 ? 'medium' : 'high';
}

interface OpenAIReasoningFields {
  reasoning?: { effort?: unknown };
  reasoning_effort?: unknown;
  modelKwargs?: { reasoning?: { effort?: unknown }; reasoning_effort?: unknown };
}

/** The level an OpenAI-compatible config asks for, from whichever field it was written to. */
export function openAIReasoningLevel(llmConfig: object): TarsReasoningLevel | undefined {
  const config = llmConfig as OpenAIReasoningFields;
  return asLevel(
    config.reasoning?.effort ??
      config.reasoning_effort ??
      config.modelKwargs?.reasoning?.effort ??
      config.modelKwargs?.reasoning_effort,
  );
}

interface AnthropicReasoningFields {
  thinking?: { type?: string; budget_tokens?: unknown };
  outputConfig?: { effort?: unknown };
  invocationKwargs?: { output_config?: { effort?: unknown } };
}

/** The level an Anthropic config asks for: thinking off, its effort, else its budget. */
export function anthropicReasoningLevel(llmConfig: object): TarsReasoningLevel | undefined {
  const config = llmConfig as AnthropicReasoningFields;
  if (!config.thinking || config.thinking.type === 'disabled') {
    return 'off';
  }
  return (
    asLevel(config.outputConfig?.effort ?? config.invocationKwargs?.output_config?.effort) ??
    levelOfBudget(config.thinking.budget_tokens)
  );
}

interface GoogleReasoningFields {
  thinkingConfig?: { thinkingLevel?: unknown; thinkingBudget?: unknown };
}

/** The level a Gemini API config asks for; no thinking config means thinking is off. */
export function googleReasoningLevel(llmConfig: object): TarsReasoningLevel | undefined {
  const thinkingConfig = (llmConfig as GoogleReasoningFields).thinkingConfig;
  if (!thinkingConfig) {
    return 'off';
  }
  return asLevel(thinkingConfig.thinkingLevel) ?? levelOfBudget(thinkingConfig.thinkingBudget);
}

interface OpenAITransportFields {
  apiKey?: string;
}

interface OpenAIOutputLimitFields {
  model?: string;
  maxTokens?: number;
  useResponsesApi?: boolean;
  modelKwargs?: { max_completion_tokens?: number };
}

/** The models LangChain's `isReasoningModel` knows by the `gpt-5` prefix. */
const LANGCHAIN_GPT5_PATTERN = /^gpt-5(?!-chat)/;

/**
 * Repeats a GPT-5 model's `max_completion_tokens` as `maxTokens` on Chat Completions. The
 * config builder moves the limit into `modelKwargs`, but LangChain's client then writes
 * `max_completion_tokens` from `maxTokens` over it, so with that unset the limit is never sent.
 */
function keepCompletionLimit(llmConfig: OpenAIOutputLimitFields): void {
  const limit = llmConfig.modelKwargs?.max_completion_tokens;
  if (limit == null || llmConfig.maxTokens != null || llmConfig.useResponsesApi === true) {
    return;
  }
  if (LANGCHAIN_GPT5_PATTERN.test(llmConfig.model ?? '')) {
    llmConfig.maxTokens = limit;
  }
}

/**
 * Point a built OpenAI-compatible config at the gateway.
 *
 * Applied after the config is built, so every request decision (Responses
 * routing, first-party constraints, reasoning fields) is the one the endpoint's
 * own config builder makes for the model; only the transport changes.
 */
export function routeOpenAIConfigThroughTarsLiteLLM(
  result: InitializeResultBase,
  route: TarsLiteLLMRoute,
  tarsId?: string | null,
): InitializeResultBase {
  (result.llmConfig as OpenAITransportFields).apiKey = route.apiKey;
  keepCompletionLimit(result.llmConfig as OpenAIOutputLimitFields);
  const headers = tarsLiteLLMHeaders({ tarsId, level: openAIReasoningLevel(result.llmConfig) });
  result.configOptions = {
    ...result.configOptions,
    baseURL: `${route.baseURL}/v1`,
    defaultHeaders: { ...result.configOptions?.defaultHeaders, ...headers },
  };
  return result;
}

interface AnthropicTransportFields {
  apiKey?: string;
  anthropicApiUrl?: string;
  clientOptions?: { baseURL?: string; defaultHeaders?: Record<string, string> };
}

/** Point a built Anthropic config at the gateway's native ``/v1/messages``. */
export function routeAnthropicConfigThroughTarsLiteLLM(
  result: InitializeResultBase,
  route: TarsLiteLLMRoute,
  tarsId?: string | null,
): InitializeResultBase {
  const config = result.llmConfig as AnthropicTransportFields;
  const headers = tarsLiteLLMHeaders({ tarsId, level: anthropicReasoningLevel(result.llmConfig) });
  config.apiKey = route.apiKey;
  config.anthropicApiUrl = route.baseURL;
  config.clientOptions = {
    ...config.clientOptions,
    baseURL: route.baseURL,
    defaultHeaders: { ...config.clientOptions?.defaultHeaders, ...headers },
  };
  return result;
}

interface GoogleTransportFields {
  customHeaders?: Record<string, string>;
}

/**
 * Add the gateway headers to a Gemini API config already built against the
 * gateway (its key and ``reverseProxyUrl`` are set before building, since the
 * Vertex path has to be skipped altogether).
 */
export function addTarsLiteLLMGoogleHeaders(
  result: InitializeResultBase,
  tarsId?: string | null,
): InitializeResultBase {
  const config = result.llmConfig as GoogleTransportFields;
  const headers = tarsLiteLLMHeaders({ tarsId, level: googleReasoningLevel(result.llmConfig) });
  config.customHeaders = { ...config.customHeaders, ...headers };
  return result;
}

/** The SSRF exemption entry for the gateway: an admin-set address, so a private one is expected. */
function gatewayAddress(route: TarsLiteLLMRoute): string {
  const url = new URL(route.baseURL);
  return `${url.hostname}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
}

/** The speech schema fields the gateway replaces. */
export interface TarsSpeechSchema {
  model?: string;
  apiKey?: string;
  url?: string;
  headers?: Record<string, string>;
}

/** STT providers the gateway can serve: OpenAI's transcription API and Gemini's generateContent. */
const GATEWAY_SPEECH_URLS: Record<string, (route: TarsLiteLLMRoute) => string> = {
  openai: (route) => `${route.baseURL}/v1/audio/transcriptions`,
  gemini: (route) => `${route.baseURL}/v1beta`,
};

/**
 * The reasoning level asked for with speech. Below `medium` (which a model's policy may default
 * to) Gemini writes its thinking about the audio into the reply as ordinary text, without the
 * `thought` mark the transcriber drops it by.
 */
const GATEWAY_SPEECH_LEVELS: Record<string, TarsReasoningLevel | undefined> = { gemini: 'medium' };

/**
 * Point an STT provider schema at the gateway when it serves the schema's model. The gateway's
 * address joins the request's SSRF exemptions, since it is the operator's own (usually private)
 * host. Null keeps the provider's own URL and key only where no gateway is configured; with one,
 * a model it does not serve is refused, since pwc_tars keeps no provider key of its own.
 */
export async function routeSpeechThroughTarsLiteLLM<T extends TarsSpeechSchema>(
  provider: string,
  schema: T,
  transport: SpeechTransport | undefined,
  tarsId?: string | null,
): Promise<{
  schema: T & Required<Pick<TarsSpeechSchema, 'url' | 'apiKey' | 'headers'>>;
  transport: SpeechTransport;
} | null> {
  const gatewayURL = GATEWAY_SPEECH_URLS[provider];
  if (!gatewayURL) {
    return null;
  }
  const route = await requireTarsLiteLLMRoute(schema.model);
  if (!route) {
    return null;
  }
  return {
    schema: {
      ...schema,
      url: gatewayURL(route),
      apiKey: route.apiKey,
      headers: {
        ...schema.headers,
        ...tarsLiteLLMHeaders({ tarsId, level: GATEWAY_SPEECH_LEVELS[provider] }),
      },
    },
    transport: {
      allowedAddresses: [...(transport?.allowedAddresses ?? []), gatewayAddress(route)],
      operatorHost: true,
    },
  };
}

/** Auth-value fields that carry the gateway to a LibreChat image tool alongside its key. */
const TOOL_GATEWAY_URL_FIELD = 'TARS_LITELLM_BASE_URL';
const TOOL_GATEWAY_HEADERS_FIELD = 'TARS_LITELLM_HEADERS';

/**
 * A keyed tool's auth values when the gateway serves its ``model``: the shared key under the
 * tool's own ``authField``, plus the gateway root and headers for {@link tarsLiteLLMToolTransport}.
 * Null keeps the tool on its provider.
 */
export async function tarsLiteLLMToolAuthValues(
  authField: string,
  model: string | undefined,
  tarsId?: string | null,
): Promise<Record<string, string> | null> {
  const route = await resolveTarsLiteLLMRoute(model);
  if (!route) {
    return null;
  }
  return {
    [authField]: route.apiKey,
    [TOOL_GATEWAY_URL_FIELD]: route.baseURL,
    [TOOL_GATEWAY_HEADERS_FIELD]: JSON.stringify(tarsLiteLLMHeaders({ tarsId })),
  };
}

/** The gateway root and headers a tool's auth values carry, or null for a tool on its provider. */
export function tarsLiteLLMToolTransport(
  fields: Readonly<Record<string, unknown>> | undefined,
): { baseURL: string; headers: Record<string, string> } | null {
  const baseURL = fields?.[TOOL_GATEWAY_URL_FIELD];
  if (typeof baseURL !== 'string' || !baseURL) {
    return null;
  }
  const raw = fields?.[TOOL_GATEWAY_HEADERS_FIELD];
  const headers = typeof raw === 'string' && raw ? (JSON.parse(raw) as Record<string, string>) : {};
  return { baseURL, headers };
}
