import { useState, useEffect } from 'react';
import { resolveAppUrl, tarsMcpServerName } from 'librechat-data-provider';
import {
  Tabs,
  Label,
  Input,
  Button,
  Switch,
  Spinner,
  Dropdown,
  TabsList,
  OGDialog,
  TabsTrigger,
  TabsContent,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsMcpServer,
  TTarsMcpServerInput,
  TTarsMcpParsedSpec,
  TTarsMcpParsedTool,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useSyncTarsMcpServerMutation,
  useCreateTarsMcpServerMutation,
  useUpdateTarsMcpServerMutation,
  useParseTarsMcpOpenapiMutation,
  useGetStartupConfig,
} from '~/data-provider';
import {
  headersToRows,
  rowsToHeaders,
  readBoundValues,
  withBoundValues,
  syncCounts,
  blockedToolsSummary,
  type BoundValues,
  type HeaderRow,
} from './boundValues';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { errorMessage } from '~/components/Admin/Tars/Models/helpers';
import McpOpenapiFixedValues from './McpOpenapiFixedValues';
import FieldLabel from '~/components/Tars/FieldLabel';
import McpCustomApiTools from './McpCustomApiTools';
import McpStaticHeaders from './McpStaticHeaders';
import McpParsedTools from './McpParsedTools';
import { useLocalize } from '~/hooks';

type AuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'login' | 'oidc';

interface AuthForm {
  type: AuthType;
  value: string;
  name: string;
  location: 'header' | 'query';
  username: string;
  password: string;
  tokenUrl: string;
  tokenField: string;
  credentialsJson: string;
  oidcIssuer: string;
  oidcClientId: string;
  /** Write-only: blank keeps the stored secret, which the server never returns. */
  oidcClientSecret: string;
  oidcHasClientSecret: boolean;
  oidcScope: string;
  oidcAudience: string;
  /** Extra pages TARS may send the browser back to after a sign-in, one per line. */
  oidcRedirectUris: string;
}

/** This app's own callback page for servers TARS signs users in to; TARS adds it on save. */
const ownOAuthCallback = () =>
  new URL(resolveAppUrl('/tars/mcp/oauth/callback'), window.location.origin).href;

type ServerType = 'openapi' | 'custom_api' | 'external';
type ExternalTransport = 'streamable_http' | 'stdio';
type FormTab = 'basic' | 'connection' | 'tools' | 'fixed_values' | 'env';

interface ServerForm {
  name: string;
  code: string;
  description: string;
  type: ServerType;
  enabled: boolean;
  priority: string;
  tags: string;
  openapiUrl: string;
  baseUrl: string;
  timeout: string;
  tools: Record<string, unknown>[];
  transport: ExternalTransport;
  externalUrl: string;
  /** Static headers of an openapi / custom_api server, as rows. */
  headerRows: HeaderRow[];
  /** OpenAPI per-tool fixed values (`tool_config.bound_values`). */
  boundValues: BoundValues;
  /** External streamable-http headers, edited as JSON. */
  headersJson: string;
  command: string;
  argsText: string;
  envVarsJson: string;
  auth: AuthForm;
}

const DEFAULT_AUTH: AuthForm = {
  type: 'none',
  value: '',
  name: '',
  location: 'header',
  username: '',
  password: '',
  tokenUrl: '',
  tokenField: 'access_token',
  credentialsJson: '{\n  "email": "",\n  "password": ""\n}',
  oidcIssuer: '',
  oidcClientId: '',
  oidcClientSecret: '',
  oidcHasClientSecret: false,
  oidcScope: '',
  oidcAudience: '',
  oidcRedirectUris: '',
};

/** pwc_tars's executor default (`connection_config.get("timeout", 30)`). */
const DEFAULT_TIMEOUT = 30;

/** `TabsContent` ships with `mt-2 p-6`; each panel owns its own spacing instead. */
const TAB_PANEL = 'mt-4 p-0';

const textareaClass =
  'mt-1 w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy';

function parseAuthForm(config: Record<string, unknown> | null | undefined): AuthForm {
  const auth = (config?.auth ?? {}) as Record<string, unknown>;
  const type = (auth.type as AuthType) || 'none';
  return {
    ...DEFAULT_AUTH,
    type,
    value: String(auth.value ?? ''),
    name: String(auth.name ?? ''),
    location: auth.in === 'query' ? 'query' : 'header',
    username: String(auth.username ?? ''),
    password: String(auth.password ?? ''),
    tokenUrl: String(auth.token_url ?? ''),
    tokenField: String(auth.token_field ?? 'access_token'),
    credentialsJson: auth.credentials
      ? JSON.stringify(auth.credentials, null, 2)
      : DEFAULT_AUTH.credentialsJson,
    oidcIssuer: String(auth.issuer ?? ''),
    oidcClientId: String(auth.client_id ?? ''),
    oidcHasClientSecret: auth.has_client_secret === true,
    oidcScope: String(auth.scope ?? ''),
    oidcAudience: String(auth.audience ?? ''),
    oidcRedirectUris: (Array.isArray(auth.redirect_uris) ? auth.redirect_uris : [])
      .filter((uri): uri is string => typeof uri === 'string' && uri !== ownOAuthCallback())
      .join('\n'),
  };
}

function buildAuth(form: AuthForm): Record<string, unknown> | undefined {
  if (form.type === 'none') {
    return undefined;
  }
  if (form.type === 'bearer') {
    return { type: 'bearer', value: form.value };
  }
  if (form.type === 'api_key') {
    return { type: 'api_key', name: form.name, value: form.value, in: form.location };
  }
  if (form.type === 'basic') {
    return { type: 'basic', username: form.username, password: form.password };
  }
  if (form.type === 'oidc') {
    return {
      type: 'oidc',
      issuer: form.oidcIssuer.trim(),
      client_id: form.oidcClientId.trim(),
      client_secret: form.oidcClientSecret,
      scope: form.oidcScope.trim(),
      audience: form.oidcAudience.trim(),
      redirect_uris: form.oidcRedirectUris
        .split('\n')
        .map((uri) => uri.trim())
        .filter(Boolean),
    };
  }
  return {
    type: 'login',
    token_url: form.tokenUrl,
    token_field: form.tokenField || 'access_token',
    credentials: requireJsonObject(form.credentialsJson),
  };
}

/** A JSON object field; blank means empty. Anything else (bad JSON, an array, a string) is null. */
function parseJsonObject(text: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim() || '{}');
  } catch {
    return null;
  }
  return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

/**
 * A JSON object of strings, as headers and environment variables must be: pwc_tars hands them to
 * httpx and to the subprocess environment, which both fail on any other value at connect time.
 */
function parseStringMap(text: string): Record<string, string> | null {
  const parsed = parseJsonObject(text);
  if (parsed == null || !Object.values(parsed).every((value) => typeof value === 'string')) {
    return null;
  }
  return parsed as Record<string, string>;
}

function requireJsonObject(text: string): Record<string, unknown> {
  const parsed = parseJsonObject(text);
  if (parsed == null) {
    throw new SyntaxError('Expected a JSON object');
  }
  return parsed;
}

function toServerType(type?: string): ServerType {
  if (type === 'custom_api' || type === 'external') {
    return type;
  }
  return 'openapi';
}

/**
 * OIDC runs on an external server over streamable_http, which the app connects to itself, and on
 * the API types TARS executes with the user's token. A stdio server has nowhere to send a token.
 */
function supportsOidc(form: Pick<ServerForm, 'type' | 'transport'>): boolean {
  return form.type !== 'external' || form.transport === 'streamable_http';
}

/** A stdio server has no auth block at all; pwc_tars connects to it by command only. */
const usesAuth = (form: Pick<ServerForm, 'type' | 'transport'>): boolean =>
  !(form.type === 'external' && form.transport === 'stdio');

/** External servers only send bearer / api_key as a header, so the other choices do not exist there. */
const EXTERNAL_AUTH_TYPES = new Set<AuthType>(['none', 'bearer', 'api_key', 'oidc']);

/**
 * The auth choice that remains valid once the type or transport changes. An option the new kind
 * does not offer would otherwise stay selected, invisible, and be saved or block the save.
 */
function fitAuth(form: ServerForm): AuthForm {
  const { auth } = form;
  const type =
    (auth.type === 'oidc' && !supportsOidc(form)) ||
    (form.type === 'external' && !EXTERNAL_AUTH_TYPES.has(auth.type))
      ? 'none'
      : auth.type;
  const location = form.type === 'external' ? 'header' : auth.location;
  return type === auth.type && location === auth.location ? auth : { ...auth, type, location };
}

/** Required fields left blank, by field, for the save check and the inline errors alike. */
function missingFields(form: ServerForm) {
  const blank = (text: string) => text.trim() === '';
  const oidc = form.auth.type === 'oidc' && usesAuth(form);
  return {
    name: blank(form.name),
    code: blank(form.code),
    openapiUrl: form.type === 'openapi' && blank(form.openapiUrl),
    /** custom_api always needs it; openapi only under OIDC, where the user's token goes there. */
    baseUrl:
      (form.type === 'custom_api' || (form.type === 'openapi' && oidc)) && blank(form.baseUrl),
    externalUrl:
      form.type === 'external' && form.transport === 'streamable_http' && blank(form.externalUrl),
    command: form.type === 'external' && form.transport === 'stdio' && blank(form.command),
    oidcIssuer: oidc && blank(form.auth.oidcIssuer),
    oidcClientId: oidc && blank(form.auth.oidcClientId),
  };
}

/** Digits with an optional minus sign; `1.0`, `1e3` and `+1` read as numbers but are not typed integers. */
const INTEGER_RE = /^-?\d+$/;

/**
 * The priority as saved: blank means 0, anything else must be a whole number. pwc_tars stores it
 * in an integer column, where PostgreSQL would round a fraction without saying so.
 */
function parsePriority(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  const priority = Number(trimmed);
  return INTEGER_RE.test(trimmed) && Number.isSafeInteger(priority) ? priority : null;
}

/** A timeout field as saved: blank means the default, anything else must be a positive number. */
function parseTimeout(text: string): number | null {
  if (!text.trim()) {
    return DEFAULT_TIMEOUT;
  }
  const timeout = Number(text);
  return Number.isFinite(timeout) && timeout > 0 ? timeout : null;
}

function toForm(server?: TTarsMcpServer): ServerForm {
  const config = server?.connection_config ?? {};
  return {
    name: server?.name ?? '',
    code: server?.code ?? '',
    description: server?.description ?? '',
    type: toServerType(server?.type),
    enabled: server?.is_enabled ?? true,
    priority: server?.priority != null ? String(server.priority) : '',
    tags: (server?.tags ?? []).join(', '),
    openapiUrl: String(config.openapi_url ?? ''),
    baseUrl: String(config.base_url ?? ''),
    timeout: String(config.timeout ?? DEFAULT_TIMEOUT),
    tools: Array.isArray(config.tools) ? (config.tools as Record<string, unknown>[]) : [],
    transport: config.transport === 'streamable_http' ? 'streamable_http' : 'stdio',
    externalUrl: String(config.url ?? ''),
    headerRows: headersToRows(config.headers),
    boundValues: readBoundValues(server?.tool_config),
    headersJson: config.headers ? JSON.stringify(config.headers, null, 2) : '{}',
    command: String(config.command ?? ''),
    argsText: Array.isArray(config.args) ? (config.args as string[]).join('\n') : '',
    /** pwc_tars never returns stored `env_vars` (secret hygiene); an empty object means "keep unchanged". */
    envVarsJson: '{}',
    auth: parseAuthForm(config as Record<string, unknown>),
  };
}

const RequiredMark = () => <span className="text-status-error-strong"> *</span>;

/** The inline "required" line under a field, once a save was tried with it blank. */
function RequiredError({ show }: { show: boolean }) {
  const localize = useLocalize();
  if (!show) {
    return null;
  }
  return (
    <p className="text-status-error-strong mt-1 text-xs">
      {localize('com_ui_tars_models_required')}
    </p>
  );
}

export default function McpServerModal({
  server,
  open,
  onOpenChange,
}: {
  server?: TTarsMcpServer;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const isEdit = server != null;
  const [form, setForm] = useState<ServerForm>(() => toForm(server));
  const [parsed, setParsed] = useState<TTarsMcpParsedSpec | null>(null);
  const [openapiTools, setOpenapiTools] = useState<TTarsMcpParsedTool[]>([]);
  const [formTab, setFormTab] = useState<FormTab>('basic');
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  /** Hosts the auth list, which the form's own scroll area would otherwise cut off. */
  const [dialogElement, setDialogElement] = useState<HTMLDivElement | null>(null);

  const syncMutation = useSyncTarsMcpServerMutation();
  const parseMutation = useParseTarsMcpOpenapiMutation();
  const loadToolsMutation = useParseTarsMcpOpenapiMutation();
  const createMutation = useCreateTarsMcpServerMutation();
  const updateMutation = useUpdateTarsMcpServerMutation();
  const isSaving = createMutation.isLoading || updateMutation.isLoading || syncMutation.isLoading;

  const showToolsTab = form.type === 'custom_api';
  const showFixedValuesTab = form.type === 'openapi';
  const showEnvTab = form.type === 'external' && form.transport === 'stdio';
  /** Static headers are read for openapi and custom_api; external http has its own JSON field. */
  const showStaticHeaders = form.type === 'openapi' || form.type === 'custom_api';
  /** Both API types run on pwc_tars's OpenAPI executor, which reads `connection_config.timeout`. */
  const usesTimeout = form.type === 'openapi' || form.type === 'custom_api';

  /** Keeps the active tab valid as the type/transport choice removes tabs from the list. */
  useEffect(() => {
    if (formTab === 'tools' && !showToolsTab) {
      setFormTab('basic');
    }
    if (formTab === 'fixed_values' && !showFixedValuesTab) {
      setFormTab('basic');
    }
    if (formTab === 'env' && !showEnvTab) {
      setFormTab('basic');
    }
  }, [formTab, showToolsTab, showFixedValuesTab, showEnvTab]);

  const set = <K extends keyof ServerForm>(key: K, value: ServerForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setAuth = <K extends keyof AuthForm>(key: K, value: AuthForm[K]) =>
    setForm((prev) => ({ ...prev, auth: { ...prev.auth, [key]: value } }));
  /** A choice the new type or transport does not offer is cleared rather than kept hidden. */
  const setConnectionKind = (kind: Partial<Pick<ServerForm, 'type' | 'transport'>>) =>
    setForm((prev) => {
      const next = { ...prev, ...kind };
      return { ...next, auth: fitAuth(next) };
    });

  const handleParse = async () => {
    if (!form.openapiUrl.trim()) {
      showToast({ message: localize('com_ui_tars_mcp_openapi_url_required'), status: 'error' });
      return;
    }
    try {
      const { parsed: result } = await parseMutation.mutateAsync({
        openapi_url: form.openapiUrl.trim(),
        base_url: form.baseUrl.trim() || undefined,
      });
      setParsed(result);
      if (result.base_url && !form.baseUrl.trim()) {
        set('baseUrl', result.base_url);
      }
    } catch (error) {
      showToast({
        message: `${localize('com_ui_tars_mcp_parse_failed')}: ${errorMessage(error) ?? (error as Error)?.message ?? ''}`,
        status: 'error',
      });
    }
  };

  /**
   * Parses the spec with the server's naming options (not its bound values) so
   * the tool names shown match what sync stores; bindings are keyed by endpoint anyway.
   */
  const handleLoadTools = async () => {
    if (!form.openapiUrl.trim()) {
      showToast({ message: localize('com_ui_tars_mcp_openapi_url_required'), status: 'error' });
      return;
    }
    const timeout = parseTimeout(form.timeout);
    const { bound_values: _boundValues, ...naming } = server?.tool_config ?? {};
    try {
      const { parsed: result } = await loadToolsMutation.mutateAsync({
        openapi_url: form.openapiUrl.trim(),
        base_url: form.baseUrl.trim() || undefined,
        timeout: timeout ?? undefined,
        tool_config: naming,
      });
      setOpenapiTools(result.tools ?? []);
    } catch (error) {
      showToast({
        message: `${localize('com_ui_tars_mcp_load_openapi_tools_failed')}: ${errorMessage(error) ?? (error as Error)?.message ?? ''}`,
        status: 'error',
      });
    }
  };

  const missing = missingFields(form);

  /** Reports a refused save and opens the tab holding the field it names. */
  const refuse = (key: TranslationKeys, tab: FormTab): null => {
    showToast({ message: localize(key), status: 'error' });
    setFormTab(tab);
    return null;
  };

  const buildInput = (): TTarsMcpServerInput | null => {
    if (missing.name) {
      return refuse('com_ui_tars_mcp_name_required', 'basic');
    }
    if (missing.code) {
      return refuse('com_ui_tars_mcp_code_required', 'basic');
    }
    const priority = parsePriority(form.priority);
    if (priority == null) {
      return refuse('com_ui_tars_mcp_priority_invalid', 'basic');
    }

    const connection: Record<string, unknown> = {};
    if (usesAuth(form)) {
      if (missing.oidcIssuer || missing.oidcClientId) {
        return refuse('com_ui_tars_mcp_oidc_required', 'connection');
      }
      try {
        const auth = buildAuth(form.auth);
        if (auth) {
          connection.auth = auth;
        }
      } catch {
        return refuse('com_ui_tars_mcp_auth_credentials_invalid', 'connection');
      }
    }

    let envVars: Record<string, string> | undefined;
    if (form.type === 'openapi') {
      if (missing.openapiUrl) {
        return refuse('com_ui_tars_mcp_openapi_url_required', 'connection');
      }
      /** The user's token goes to this URL; without it TARS would take the host from the spec. */
      if (missing.baseUrl) {
        return refuse('com_ui_tars_mcp_base_url_required', 'connection');
      }
      connection.openapi_url = form.openapiUrl.trim();
      if (form.baseUrl.trim()) {
        connection.base_url = form.baseUrl.trim();
      }
    } else if (form.type === 'custom_api') {
      if (missing.baseUrl) {
        return refuse('com_ui_tars_mcp_base_url_required', 'connection');
      }
      if (form.tools.length === 0) {
        return refuse('com_ui_tars_mcp_tools_required', 'tools');
      }
      connection.base_url = form.baseUrl.trim();
      connection.tools = form.tools;
    } else {
      connection.transport = form.transport;
      if (form.transport === 'streamable_http') {
        if (missing.externalUrl) {
          return refuse('com_ui_tars_mcp_url_required', 'connection');
        }
        connection.url = form.externalUrl.trim();
        if (form.auth.type !== 'oidc') {
          const headers = parseStringMap(form.headersJson);
          if (headers == null) {
            return refuse('com_ui_tars_mcp_headers_invalid', 'connection');
          }
          if (Object.keys(headers).length > 0) {
            connection.headers = headers;
          }
        }
      } else {
        if (missing.command) {
          return refuse('com_ui_tars_mcp_command_required', 'connection');
        }
        connection.command = form.command.trim();
        const args = form.argsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        if (args.length > 0) {
          connection.args = args;
        }
        const parsedEnv = parseStringMap(form.envVarsJson);
        if (parsedEnv == null) {
          return refuse('com_ui_tars_mcp_env_vars_invalid', 'env');
        }
        if (Object.keys(parsedEnv).length > 0) {
          envVars = parsedEnv;
        }
      }
    }

    if (usesTimeout) {
      const timeout = parseTimeout(form.timeout);
      if (timeout == null) {
        return refuse('com_ui_tars_mcp_timeout_invalid', 'connection');
      }
      connection.timeout = timeout;
    }

    if (showStaticHeaders) {
      if (form.headerRows.some((row) => !row.name.trim() && row.value.trim())) {
        return refuse('com_ui_tars_mcp_header_name_required', 'connection');
      }
      /** pwc_tars replaces connection_config wholesale, so stored headers must ride along. */
      const headers = rowsToHeaders(form.headerRows);
      if (Object.keys(headers).length > 0) {
        connection.headers = headers;
      }
    }

    const tags = form.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    /**
     * pwc_tars updates only the fields a request carries, so a cleared description, tag list or
     * priority is sent as its empty value; leaving it out would keep the old one.
     */
    return {
      name: form.name.trim(),
      code: form.code.trim(),
      description: form.description.trim(),
      type: form.type,
      is_enabled: form.enabled,
      priority,
      tags,
      ...(envVars ? { env_vars: envVars } : {}),
      connection_config: connection,
      /** Fixed values live in tool_config next to the naming options already stored there. */
      ...(form.type === 'openapi'
        ? { tool_config: withBoundValues(server?.tool_config, form.boundValues) }
        : {}),
    };
  };

  const handleSave = async () => {
    setShowValidationErrors(true);

    const input = buildInput();
    if (!input) {
      return;
    }
    try {
      const { server: saved } = isEdit
        ? await updateMutation.mutateAsync({ id: server.id, data: input })
        : await createMutation.mutateAsync(input);
      /** A direct OIDC server has no spec or tool config to sync; its tools come from sign-ins. */
      if (form.auth.type === 'oidc' && form.type === 'external') {
        showToast({ message: localize('com_ui_tars_mcp_oidc_saved'), status: 'success' });
      } else if (saved?.id) {
        try {
          const { result } = await syncMutation.mutateAsync(saved.id);
          showToast({
            message: localize('com_ui_tars_mcp_saved_synced', syncCounts(result)),
            status: 'success',
          });
          const blocked = blockedToolsSummary(result);
          if (blocked) {
            showToast({
              message: localize('com_ui_tars_mcp_tools_blocked', { tools: blocked }),
              status: 'warning',
            });
          }
        } catch {
          showToast({ message: localize('com_ui_tars_mcp_saved_sync_failed'), status: 'warning' });
        }
      }
      onOpenChange(false);
    } catch (error) {
      /** pwc_tars refuses a bad static header or fixed value with the reason; show that, not the status code. */
      showToast({
        message: errorMessage(error) ?? (error as Error)?.message ?? 'Error',
        status: 'error',
      });
    }
  };

  /** pwc_tars only injects bearer / api_key headers for external servers; stdio has no auth at all. */
  const isExternal = form.type === 'external';
  const authFields = (
    <div className="border-border-light space-y-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-4">
        <Label className="w-auto shrink-0">{localize('com_ui_tars_mcp_auth')}</Label>
        <Dropdown
          {...dropdownSearch}
          value={form.auth.type}
          onChange={(value) => setAuth('type', value as AuthType)}
          ariaLabel={localize('com_ui_tars_mcp_auth')}
          variant="field"
          className="w-80 max-w-full"
          portalElement={dialogElement}
          options={[
            { value: 'none', label: localize('com_ui_tars_mcp_auth_none') },
            { value: 'bearer', label: localize('com_ui_tars_mcp_auth_bearer') },
            { value: 'api_key', label: localize('com_ui_tars_mcp_auth_api_key') },
            ...(isExternal
              ? []
              : [
                  { value: 'basic', label: localize('com_ui_tars_mcp_auth_basic') },
                  { value: 'login', label: localize('com_ui_tars_mcp_auth_login') },
                ]),
            { value: 'oidc', label: localize('com_ui_tars_mcp_auth_oidc') },
          ]}
        />
      </div>
      {(form.auth.type === 'bearer' || form.auth.type === 'api_key') && (
        <div className="grid grid-cols-2 gap-3">
          {form.auth.type === 'api_key' && (
            <>
              <div>
                <Label>{localize('com_ui_tars_mcp_auth_key_name')}</Label>
                <Input
                  className="mt-1"
                  value={form.auth.name}
                  onChange={(e) => setAuth('name', e.target.value)}
                  placeholder="X-API-Key"
                />
              </div>
              <div>
                <Label>{localize('com_ui_tars_mcp_auth_location')}</Label>
                <Dropdown
                  {...dropdownSearch}
                  value={form.auth.location}
                  onChange={(value) => setAuth('location', value as 'header' | 'query')}
                  ariaLabel={localize('com_ui_tars_mcp_auth_location')}
                  options={[
                    { value: 'header', label: localize('com_ui_tars_mcp_auth_in_header') },
                    ...(isExternal
                      ? []
                      : [{ value: 'query', label: localize('com_ui_tars_mcp_auth_in_query') }]),
                  ]}
                  variant="field"
                  className="mt-1 w-full"
                />
              </div>
            </>
          )}
          <div className="col-span-2">
            <Label>{localize('com_ui_tars_mcp_auth_value')}</Label>
            <Input
              className="mt-1"
              type="password"
              value={form.auth.value}
              onChange={(e) => setAuth('value', e.target.value)}
            />
            <p className="text-text-secondary mt-1 text-xs">
              {localize('com_ui_tars_mcp_auth_shared_hint')}
            </p>
          </div>
        </div>
      )}
      {form.auth.type === 'oidc' && (
        <div className="space-y-3">
          <p className="text-text-secondary text-xs">
            {localize(isExternal ? 'com_ui_tars_mcp_oidc_hint' : 'com_ui_tars_mcp_oidc_api_hint')}
          </p>
          {isExternal && form.code.trim() !== '' && startupConfig?.serverDomain != null && (
            <p className="text-text-secondary text-xs break-all">
              {localize('com_ui_tars_mcp_oidc_redirect_hint')}{' '}
              <code className="text-text-primary">
                {`${startupConfig.serverDomain.replace(/\/+$/, '')}/api/mcp/${tarsMcpServerName(form.code.trim())}/oauth/callback`}
              </code>
            </p>
          )}
          {!isExternal && (
            <p className="text-text-secondary text-xs break-all">
              {localize('com_ui_tars_mcp_oidc_redirect_hint')}{' '}
              <code className="text-text-primary">{ownOAuthCallback()}</code>
            </p>
          )}
          <div>
            <FieldLabel
              htmlFor="tars-mcp-oidc-issuer"
              label={localize('com_ui_tars_mcp_oidc_issuer')}
              help={localize('com_ui_tars_mcp_oidc_issuer_help')}
              portalElement={dialogElement}
              required
            />
            <Input
              id="tars-mcp-oidc-issuer"
              className="mt-1"
              aria-invalid={showValidationErrors && missing.oidcIssuer}
              value={form.auth.oidcIssuer}
              onChange={(e) => setAuth('oidcIssuer', e.target.value)}
              placeholder="https://idp.example.com/realms/main"
            />
            <RequiredError show={showValidationErrors && missing.oidcIssuer} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="tars-mcp-oidc-client-id">
                {localize('com_ui_tars_mcp_oidc_client_id')}
                <RequiredMark />
              </Label>
              <Input
                id="tars-mcp-oidc-client-id"
                className="mt-1"
                aria-invalid={showValidationErrors && missing.oidcClientId}
                value={form.auth.oidcClientId}
                onChange={(e) => setAuth('oidcClientId', e.target.value)}
              />
              <RequiredError show={showValidationErrors && missing.oidcClientId} />
            </div>
            <div>
              <FieldLabel
                htmlFor="tars-mcp-oidc-client-secret"
                label={localize('com_ui_tars_mcp_oidc_client_secret')}
                help={localize('com_ui_tars_mcp_oidc_client_secret_help')}
                portalElement={dialogElement}
              />
              <Input
                id="tars-mcp-oidc-client-secret"
                className="mt-1"
                type="password"
                autoComplete="new-password"
                value={form.auth.oidcClientSecret}
                onChange={(e) => setAuth('oidcClientSecret', e.target.value)}
                placeholder={
                  form.auth.oidcHasClientSecret
                    ? localize('com_ui_tars_mcp_oidc_secret_kept')
                    : localize('com_ui_tars_mcp_oidc_secret_public')
                }
              />
            </div>
            <div>
              <FieldLabel
                htmlFor="tars-mcp-oidc-scope"
                label={localize('com_ui_tars_mcp_oidc_scope')}
                help={localize('com_ui_tars_mcp_oidc_scope_help')}
                portalElement={dialogElement}
              />
              <Input
                id="tars-mcp-oidc-scope"
                className="mt-1"
                value={form.auth.oidcScope}
                onChange={(e) => setAuth('oidcScope', e.target.value)}
                placeholder={localize('com_ui_tars_mcp_oidc_scope_auto')}
              />
            </div>
            <div>
              <FieldLabel
                htmlFor="tars-mcp-oidc-audience"
                label={localize('com_ui_tars_mcp_oidc_audience')}
                help={localize('com_ui_tars_mcp_oidc_audience_help')}
                portalElement={dialogElement}
              />
              <Input
                id="tars-mcp-oidc-audience"
                className="mt-1"
                value={form.auth.oidcAudience}
                onChange={(e) => setAuth('oidcAudience', e.target.value)}
              />
            </div>
          </div>
          {!isExternal && (
            <div>
              <FieldLabel
                htmlFor="tars-mcp-oidc-redirect-uris"
                label={localize('com_ui_tars_mcp_oidc_redirect_uris')}
                help={localize('com_ui_tars_mcp_oidc_redirect_uris_help')}
                portalElement={dialogElement}
              />
              <textarea
                id="tars-mcp-oidc-redirect-uris"
                rows={2}
                value={form.auth.oidcRedirectUris}
                onChange={(e) => setAuth('oidcRedirectUris', e.target.value)}
                placeholder="https://tars.example.com/mcp/oauth/callback"
                className={textareaClass}
              />
            </div>
          )}
        </div>
      )}
      {form.auth.type === 'basic' && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{localize('com_ui_tars_mcp_auth_username')}</Label>
            <Input
              className="mt-1"
              value={form.auth.username}
              onChange={(e) => setAuth('username', e.target.value)}
            />
          </div>
          <div>
            <Label>{localize('com_ui_tars_mcp_auth_password')}</Label>
            <Input
              className="mt-1"
              type="password"
              value={form.auth.password}
              onChange={(e) => setAuth('password', e.target.value)}
            />
          </div>
          <p className="text-text-secondary col-span-2 text-xs">
            {localize('com_ui_tars_mcp_auth_shared_hint')}
          </p>
        </div>
      )}
      {form.auth.type === 'login' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{localize('com_ui_tars_mcp_auth_token_url')}</Label>
              <Input
                className="mt-1"
                value={form.auth.tokenUrl}
                onChange={(e) => setAuth('tokenUrl', e.target.value)}
                placeholder="/api/auth/login"
              />
            </div>
            <div>
              <Label>{localize('com_ui_tars_mcp_auth_token_field')}</Label>
              <Input
                className="mt-1"
                value={form.auth.tokenField}
                onChange={(e) => setAuth('tokenField', e.target.value)}
                placeholder="access_token"
              />
            </div>
          </div>
          <div>
            <Label>{localize('com_ui_tars_mcp_auth_credentials')}</Label>
            <textarea
              rows={4}
              value={form.auth.credentialsJson}
              onChange={(e) => setAuth('credentialsJson', e.target.value)}
              aria-label={localize('com_ui_tars_mcp_auth_credentials')}
              className={textareaClass}
            />
            <p className="text-text-secondary mt-1 text-xs">
              {localize('com_ui_tars_mcp_auth_login_hint')}
            </p>
          </div>
        </div>
      )}
    </div>
  );

  const basicTab = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="tars-mcp-name">
            {localize('com_ui_name')}
            <RequiredMark />
          </Label>
          <Input
            id="tars-mcp-name"
            className="placeholder:text-text-muted mt-1"
            aria-invalid={showValidationErrors && missing.name}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <RequiredError show={showValidationErrors && missing.name} />
        </div>
        <div>
          <Label htmlFor="tars-mcp-code">
            {localize('com_ui_tars_mcp_code')}
            <RequiredMark />
          </Label>
          <Input
            id="tars-mcp-code"
            className="placeholder:text-text-muted mt-1"
            aria-invalid={showValidationErrors && missing.code}
            value={form.code}
            onChange={(e) => set('code', e.target.value)}
            placeholder="issues"
          />
          <RequiredError show={showValidationErrors && missing.code} />
          <p className="text-text-secondary mt-1 text-xs">
            {localize('com_ui_tars_mcp_code_hint')}
          </p>
        </div>
      </div>
      <div>
        <Label htmlFor="tars-mcp-desc">{localize('com_ui_description')}</Label>
        <Input
          id="tars-mcp-desc"
          className="mt-1"
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="tars-mcp-priority">{localize('com_ui_tars_mcp_priority')}</Label>
          <Input
            id="tars-mcp-priority"
            className="mt-1"
            type="number"
            step={1}
            aria-invalid={showValidationErrors && parsePriority(form.priority) == null}
            value={form.priority}
            onChange={(e) => set('priority', e.target.value)}
            placeholder="0"
          />
        </div>
        <div>
          <Label htmlFor="tars-mcp-tags">{localize('com_ui_tars_mcp_tags')}</Label>
          <Input
            id="tars-mcp-tags"
            className="placeholder:text-text-muted mt-1"
            value={form.tags}
            onChange={(e) => set('tags', e.target.value)}
            placeholder={localize('com_ui_tars_mcp_tags_hint')}
          />
        </div>
      </div>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Label className="w-auto shrink-0">{localize('com_ui_tars_mcp_type')}</Label>
          <Dropdown
            {...dropdownSearch}
            value={form.type}
            onChange={(value) => setConnectionKind({ type: value as ServerForm['type'] })}
            disabled={isEdit}
            ariaLabel={localize('com_ui_tars_mcp_type')}
            variant="field"
            className="w-48 max-w-full"
            portalElement={dialogElement}
            options={[
              { value: 'openapi', label: localize('com_ui_tars_mcp_type_openapi') },
              { value: 'custom_api', label: localize('com_ui_tars_mcp_type_custom') },
              { value: 'external', label: localize('com_ui_tars_mcp_type_external') },
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="tars-mcp-enabled">{localize('com_ui_active')}</Label>
          <Switch
            id="tars-mcp-enabled"
            aria-label={localize('com_ui_active')}
            checked={form.enabled}
            onCheckedChange={(checked) => set('enabled', checked)}
          />
        </div>
      </div>
    </div>
  );

  const openapiNeedsBaseUrl = form.type === 'openapi' && form.auth.type === 'oidc';
  const timeoutField = (
    <div>
      <Label htmlFor="tars-mcp-timeout">{localize('com_ui_tars_mcp_timeout')}</Label>
      <Input
        id="tars-mcp-timeout"
        className="mt-1"
        inputMode="numeric"
        aria-invalid={showValidationErrors && parseTimeout(form.timeout) == null}
        value={form.timeout}
        onChange={(e) => set('timeout', e.target.value)}
        placeholder={String(DEFAULT_TIMEOUT)}
      />
    </div>
  );

  const connectionTab = (
    <div className="space-y-4">
      {form.type === 'openapi' && (
        <div className="border-border-light space-y-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="tars-mcp-openapi-url">
              {localize('com_ui_tars_mcp_openapi_url')}
              <RequiredMark />
            </Label>
            <div className="mt-1 flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id="tars-mcp-openapi-url"
                  className="placeholder:text-text-muted mt-1"
                  aria-invalid={showValidationErrors && missing.openapiUrl}
                  value={form.openapiUrl}
                  onChange={(e) => set('openapiUrl', e.target.value)}
                  placeholder="https://api.example.com/openapi.json"
                />
                <RequiredError show={showValidationErrors && missing.openapiUrl} />
              </div>
              <Button variant="outline" onClick={handleParse} disabled={parseMutation.isLoading}>
                {parseMutation.isLoading ? <Spinner /> : localize('com_ui_tars_mcp_parse')}
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="tars-mcp-base-url">
                {localize('com_ui_tars_mcp_base_url')}
                {openapiNeedsBaseUrl && <RequiredMark />}
              </Label>
              <Input
                id="tars-mcp-base-url"
                className="placeholder:text-text-muted mt-1"
                aria-invalid={showValidationErrors && missing.baseUrl}
                value={form.baseUrl}
                onChange={(e) => set('baseUrl', e.target.value)}
                placeholder={
                  openapiNeedsBaseUrl
                    ? 'https://api.example.com'
                    : localize('com_ui_tars_mcp_base_url_optional')
                }
              />
              <RequiredError show={showValidationErrors && missing.baseUrl} />
            </div>
            {timeoutField}
          </div>
          {parsed != null && <McpParsedTools spec={parsed} />}
        </div>
      )}

      {form.type === 'custom_api' && (
        <div className="border-border-light grid grid-cols-2 gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="tars-mcp-custom-base">
              {localize('com_ui_tars_mcp_base_url')}
              <RequiredMark />
            </Label>
            <Input
              id="tars-mcp-custom-base"
              className="mt-1"
              aria-invalid={showValidationErrors && missing.baseUrl}
              value={form.baseUrl}
              onChange={(e) => set('baseUrl', e.target.value)}
              placeholder="https://api.example.com"
            />
            <RequiredError show={showValidationErrors && missing.baseUrl} />
          </div>
          {timeoutField}
        </div>
      )}

      {form.type === 'external' && (
        <div className="border-border-light space-y-3 rounded-lg border p-3">
          <div className="flex items-center gap-4">
            <Label>{localize('com_ui_tars_mcp_transport')}</Label>
            <Dropdown
              {...dropdownSearch}
              value={form.transport}
              onChange={(value) => setConnectionKind({ transport: value as ExternalTransport })}
              ariaLabel={localize('com_ui_tars_mcp_transport')}
              options={[
                { value: 'streamable_http', label: localize('com_ui_tars_mcp_transport_http') },
                { value: 'stdio', label: localize('com_ui_tars_mcp_transport_stdio') },
              ]}
            />
          </div>
          {form.transport === 'streamable_http' && (
            <>
              <div>
                <Label htmlFor="tars-mcp-external-url">
                  {localize('com_ui_tars_mcp_url')}
                  <RequiredMark />
                </Label>
                <Input
                  id="tars-mcp-external-url"
                  className="mt-1"
                  aria-invalid={showValidationErrors && missing.externalUrl}
                  value={form.externalUrl}
                  onChange={(e) => set('externalUrl', e.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                />
                <RequiredError show={showValidationErrors && missing.externalUrl} />
              </div>
              {form.auth.type !== 'oidc' && (
                <div>
                  <Label htmlFor="tars-mcp-headers">
                    {localize('com_ui_tars_mcp_headers_json')}
                  </Label>
                  <textarea
                    id="tars-mcp-headers"
                    rows={4}
                    value={form.headersJson}
                    onChange={(e) => set('headersJson', e.target.value)}
                    className={textareaClass}
                    placeholder={'{\n  "X-Custom-Header": "value"\n}'}
                  />
                </div>
              )}
            </>
          )}
          {form.transport === 'stdio' && (
            <>
              <p className="bg-surface-secondary text-text-secondary rounded-lg p-2 text-xs">
                {localize('com_ui_tars_mcp_stdio_warning')}
              </p>
              <div>
                <Label htmlFor="tars-mcp-command">
                  {localize('com_ui_tars_mcp_command')}
                  <RequiredMark />
                </Label>
                <Input
                  id="tars-mcp-command"
                  className="mt-1"
                  aria-invalid={showValidationErrors && missing.command}
                  value={form.command}
                  onChange={(e) => set('command', e.target.value)}
                  placeholder="uvx"
                />
                <RequiredError show={showValidationErrors && missing.command} />
              </div>
              <div>
                <Label htmlFor="tars-mcp-args">{localize('com_ui_tars_mcp_args')}</Label>
                <textarea
                  id="tars-mcp-args"
                  rows={4}
                  value={form.argsText}
                  onChange={(e) => set('argsText', e.target.value)}
                  className={textareaClass}
                  placeholder={'mcp-server-fetch\n--option value'}
                />
                <p className="text-text-secondary mt-1 text-xs">
                  {localize('com_ui_tars_mcp_args_hint')}
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {showStaticHeaders && (
        <McpStaticHeaders value={form.headerRows} onChange={(rows) => set('headerRows', rows)} />
      )}

      {usesAuth(form) && authFields}
    </div>
  );

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        ref={setDialogElement}
        title={
          isEdit ? localize('com_ui_tars_mcp_edit_server') : localize('com_ui_tars_mcp_add_server')
        }
        showCloseButton={true}
        className="w-11/12 md:max-w-5xl"
        mainClassName="min-w-0 px-0 pb-2 pt-6"
        main={
          <div className="max-h-[65vh] overflow-y-auto pr-1">
            <Tabs value={formTab} onValueChange={(value) => setFormTab(value as FormTab)}>
              <TabsList variant="underline">
                <TabsTrigger value="basic" variant="underline">
                  {localize('com_ui_tars_mcp_tab_basic')}
                </TabsTrigger>
                <TabsTrigger value="connection" variant="underline">
                  {localize('com_ui_tars_mcp_tab_connection')}
                </TabsTrigger>
                {showToolsTab && (
                  <TabsTrigger value="tools" variant="underline">
                    {localize('com_ui_tars_mcp_tab_tools_def')}
                  </TabsTrigger>
                )}
                {showFixedValuesTab && (
                  <TabsTrigger value="fixed_values" variant="underline">
                    {localize('com_ui_tars_mcp_tab_fixed_values')}
                  </TabsTrigger>
                )}
                {showEnvTab && (
                  <TabsTrigger value="env" variant="underline">
                    {localize('com_ui_tars_mcp_tab_env')}
                  </TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="basic" className={TAB_PANEL}>
                {basicTab}
              </TabsContent>

              <TabsContent value="connection" className={TAB_PANEL}>
                {connectionTab}
              </TabsContent>

              {showToolsTab && (
                <TabsContent value="tools" className={TAB_PANEL}>
                  <McpCustomApiTools value={form.tools} onChange={(tools) => set('tools', tools)} />
                </TabsContent>
              )}

              {showFixedValuesTab && (
                <TabsContent value="fixed_values" className={TAB_PANEL}>
                  <McpOpenapiFixedValues
                    tools={openapiTools}
                    loading={loadToolsMutation.isLoading}
                    onLoadTools={handleLoadTools}
                    value={form.boundValues}
                    onChange={(bound) => set('boundValues', bound)}
                  />
                </TabsContent>
              )}

              {showEnvTab && (
                <TabsContent value="env" className={TAB_PANEL}>
                  <div>
                    <Label htmlFor="tars-mcp-env-vars">
                      {localize('com_ui_tars_mcp_env_vars_json')}
                    </Label>
                    <textarea
                      id="tars-mcp-env-vars"
                      rows={6}
                      value={form.envVarsJson}
                      onChange={(e) => set('envVarsJson', e.target.value)}
                      className={textareaClass}
                      placeholder={'{\n  "API_TOKEN": "${MY_TOKEN}"\n}'}
                    />
                  </div>
                </TabsContent>
              )}
            </Tabs>
          </div>
        }
        buttons={
          <Button variant="submit" onClick={handleSave} disabled={isSaving}>
            {isSaving ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
