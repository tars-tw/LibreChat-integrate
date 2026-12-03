import { logger } from '@librechat/data-schemas';
import type { InitializeResultBase } from '~/types';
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

/** A gateway model: its LiteLLM provider and what it is for. */
interface GatewayModel {
  provider: string;
  chat: boolean;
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

/** A default endpoint's entry as the endpoint config service builds it; `false` is off. */
export interface DefaultEndpointEntry {
  userProvide: boolean;
  userProvideURL?: boolean;
}

/**
 * The default endpoints with OpenAI, Anthropic and Google on, asking no user for a key or URL,
 * whenever pwc_tars is configured: their models come from the gateway pwc_tars's sys_config
 * names, so no `.env` key is needed to enable them and none set there is used.
 */
export function withTarsGatewayEndpoints<T extends DefaultEndpointEntry>(
  endpoints: Readonly<Record<string, T | false | undefined>>,
): Record<string, T | DefaultEndpointEntry | false | undefined> {
  if (!isTarsConfigured()) {
    return { ...endpoints };
  }
  const result: Record<string, T | DefaultEndpointEntry | false | undefined> = { ...endpoints };
  for (const endpoint of TARS_GATEWAY_ENDPOINTS) {
    result[endpoint] = { userProvide: false };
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

interface GatewayModelRow {
  model_name?: unknown;
  litellm_params?: { model?: unknown; custom_llm_provider?: unknown } | null;
  model_info?: { mode?: unknown } | null;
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
      return models;
    });
  return modelListInflight;
}

/** Drops the cached gateway model list. */
export function invalidateTarsLiteLLMModels(): void {
  modelList = null;
  modelListInflight = null;
}

/**
 * The gateway to call ``model`` through, or null when it does not serve the model.
 *
 * LiteLLM is where pwc_tars models and their provider keys are managed. A name it does
 * not list takes the endpoint's own path: only the custom endpoints (a LoRA adapter on
 * vLLM) may do that; the provider endpoints use {@link requireTarsLiteLLMRoute}.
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
  throw new Error(
    `Model "${model ?? ''}" is not available: models are served through LiteLLM (add it in LiteLLM's Admin UI)`,
  );
}

function endpointOf(model: GatewayModel): TarsLiteLLMEndpoint | null {
  if (!model.chat || LOCAL_PROVIDERS.has(model.provider)) {
    return null;
  }
  return ENDPOINT_BY_PROVIDER[model.provider] ?? 'openAI';
}

/**
 * The chat models an endpoint offers: on a pwc_tars deployment, LiteLLM's.
 *
 * Every OpenAI-protocol model (OpenAI, Azure, DeepSeek, ...) is listed on the
 * OpenAI endpoint, which reaches it through the gateway; Gemini and Vertex AI on
 * Google; Claude on Anthropic. Self-hosted models stay on the vLLM endpoint. Nothing
 * is listed while the gateway is unset or cannot answer (pwc_tars down included);
 * ``load`` lists the endpoint only on a deployment without pwc_tars.
 */
export async function withTarsLiteLLMModels(
  endpoint: TarsLiteLLMEndpoint,
  load: () => Promise<string[]>,
): Promise<string[]> {
  if (!isTarsConfigured()) {
    return load();
  }
  const route = await resolveTarsLiteLLMGateway();
  if (!route) {
    return [];
  }
  const models = await getGatewayModels(route);
  if (!models) {
    return [];
  }
  const listed: string[] = [];
  for (const [name, model] of models) {
    if (endpointOf(model) === endpoint) {
      listed.push(name);
    }
  }
  return listed;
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
 * Point an STT provider schema at the gateway when it serves the schema's model. The gateway's
 * address joins the request's SSRF exemptions, since it is the operator's own (usually private)
 * host. Null keeps the provider's own URL and key only where no gateway is configured; with one,
 * a model it does not serve is refused, since pwc_tars keeps no provider key of its own.
 */
export async function routeSpeechThroughTarsLiteLLM<T extends TarsSpeechSchema>(
  provider: string,
  schema: T,
  allowedAddresses: string[] | undefined,
  tarsId?: string | null,
): Promise<{
  schema: T & Required<Pick<TarsSpeechSchema, 'url' | 'apiKey' | 'headers'>>;
  allowedAddresses: string[];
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
      headers: { ...schema.headers, ...tarsLiteLLMHeaders({ tarsId }) },
    },
    allowedAddresses: [...(allowedAddresses ?? []), gatewayAddress(route)],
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
