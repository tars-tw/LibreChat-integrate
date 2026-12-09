import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Link2 } from 'lucide-react';
import {
  Button,
  Switch,
  Spinner,
  Checkbox,
  OGDialog,
  OGDialogTemplate,
  chipVariants,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsMcpOAuthStatus,
  TTarsMcpUserServer,
  TTarsMcpUserTool,
} from 'librechat-data-provider';
import {
  useTarsMcpUserOAuthQuery,
  useTarsMcpUserSettingsQuery,
  useUpdateTarsMcpUserServerMutation,
  useStartTarsMcpUserOAuthMutation,
  useDisconnectTarsMcpUserOAuthMutation,
} from '~/data-provider';
import { isDirectOidcUserServer, isTarsOAuthUserServer } from './oidc';
import McpCredentialsForm from '~/components/Tars/McpCredentialsForm';
import { openTarsMcpOAuth, watchTarsMcpOAuth } from './oauthLink';
import McpPaginationControls from './McpPaginationControls';
import { useClientPagination } from './useClientPagination';
import ServerTypeBadge from './ServerTypeBadge';
import { emptyToolsKey } from './toolStatus';
import { useLocalize } from '~/hooks';

interface ToolParam {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

function describeParams(tool: TTarsMcpUserTool): ToolParam[] {
  const schema = tool.input_schema;
  if (!schema || typeof schema !== 'object') {
    return [];
  }
  const properties = (schema.properties ?? {}) as Record<
    string,
    { type?: string; description?: string }
  >;
  const required = new Set((schema.required as string[] | undefined) ?? []);
  return Object.entries(properties).map(([name, prop]) => ({
    name,
    type: prop?.type ?? 'string',
    required: required.has(name),
    description: prop?.description,
  }));
}

const EXPANDABLE_THRESHOLD = 120;

/** Long pwc_tars descriptions collapse to two lines with a show-more toggle. */
function ExpandableText({ text }: { text: string }) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > EXPANDABLE_THRESHOLD;

  return (
    <div className="mt-1">
      <p
        className={`text-text-secondary text-xs whitespace-pre-line ${
          isLong && !expanded ? 'line-clamp-2' : ''
        }`}
      >
        {text}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className="text-text-secondary hover:text-text-primary mt-0.5 text-xs font-medium underline"
        >
          {expanded ? localize('com_ui_show_less') : localize('com_ui_show_more')}
        </button>
      )}
    </div>
  );
}

interface OAuthLink {
  status?: TTarsMcpOAuthStatus;
  busy: boolean;
  connect: () => void;
  disconnect: () => void;
}

/** The connect / connected chip of a server that runs on the user's own account. */
function OAuthChip({ link, serverName }: { link: OAuthLink; serverName: string }) {
  const localize = useLocalize();
  const [confirming, setConfirming] = useState(false);
  const connected = link.status?.connected === true;
  const account = link.status?.account;
  let label = localize('com_ui_tars_mcp_oauth_connect');
  if (connected) {
    label = account
      ? localize('com_ui_tars_mcp_oauth_connected_as', { account })
      : localize('com_ui_tars_mcp_oauth_connected');
  }
  return (
    <>
      <button
        type="button"
        onClick={connected ? () => setConfirming(true) : link.connect}
        disabled={link.busy}
        title={connected ? localize('com_ui_tars_mcp_oauth_disconnect') : undefined}
        className={chipVariants({ tone: connected ? 'success' : 'warning' })}
      >
        <Link2 className="h-3 w-3" aria-hidden="true" />
        {label}
      </button>
      {confirming && (
        <OGDialog open={true} onOpenChange={setConfirming}>
          <OGDialogTemplate
            title={localize('com_ui_tars_mcp_oauth_disconnect')}
            showCloseButton={true}
            className="w-11/12 max-w-md"
            main={
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_mcp_oauth_disconnect_confirm', {
                  server: serverName,
                  account: account ?? '',
                })}
              </p>
            }
            buttons={
              <Button
                variant="destructive"
                disabled={link.busy}
                onClick={() => {
                  setConfirming(false);
                  link.disconnect();
                }}
              >
                {localize('com_ui_tars_mcp_oauth_disconnect')}
              </Button>
            }
          />
        </OGDialog>
      )}
    </>
  );
}

function ServerCard({ server, oauth }: { server: TTarsMcpUserServer; oauth?: OAuthLink }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [expanded, setExpanded] = useState(false);
  const [showCredentials, setShowCredentials] = useState(false);

  const updateMutation = useUpdateTarsMcpUserServerMutation({
    onError: (error) =>
      showToast({ message: (error as Error)?.message ?? 'Error', status: 'error' }),
  });

  const toggleServer = (enabled: boolean) =>
    updateMutation.mutate({ id: server.id, data: { is_enabled: enabled } });

  const toggleTool = (toolName: string, enabled: boolean) => {
    const toolConfig: Record<string, boolean> = {};
    for (const tool of server.tools) {
      toolConfig[tool.name] = tool.name === toolName ? enabled : tool.user_enabled;
    }
    updateMutation.mutate({ id: server.id, data: { tool_config: toolConfig } });
  };

  const needsCredentials = server.requires_user_credentials && !server.has_credentials;
  const needsOAuth = oauth != null && oauth.status?.connected !== true;

  const enableAfterFirstCredentials = () => {
    if (needsCredentials && !server.user_enabled) {
      toggleServer(true);
    }
  };

  return (
    <div className="border-border-light rounded-lg border">
      <div className="flex items-center gap-3 p-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={server.name}
          className="text-text-secondary hover:text-text-primary"
        >
          {expanded ? <ChevronDown className="icon-sm" /> : <ChevronRight className="icon-sm" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-text-primary truncate font-medium">{server.name}</span>
            <ServerTypeBadge type={server.type} />
            {(!isDirectOidcUserServer(server) || server.tools.length > 0) && (
              <span className="text-text-secondary text-xs">
                {localize('com_ui_tars_mcp_server_tool_count', { count: server.tools.length })}
              </span>
            )}
          </div>
        </div>
        {server.requires_user_credentials && (
          <button
            type="button"
            onClick={() => setShowCredentials((prev) => !prev)}
            className={chipVariants({ tone: needsCredentials ? 'warning' : 'success' })}
          >
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            {needsCredentials
              ? localize('com_ui_tars_mcp_creds_needed')
              : localize('com_ui_tars_mcp_creds_set')}
          </button>
        )}
        {oauth != null && <OAuthChip link={oauth} serverName={server.name} />}
        {/* An unlinked server cannot be switched on, but one left on (e.g. after unlinking) can go off */}
        <Switch
          checked={server.user_enabled && !needsCredentials}
          onCheckedChange={toggleServer}
          aria-label={`${server.name} ${localize('com_ui_active')}`}
          disabled={
            needsCredentials || (needsOAuth && !server.user_enabled) || updateMutation.isLoading
          }
        />
      </div>

      {server.description != null && server.description !== '' && (
        <div className="px-3 pb-2 pl-10">
          <ExpandableText text={server.description} />
        </div>
      )}

      {showCredentials && server.requires_user_credentials && (
        <div className="px-3 pb-3">
          <McpCredentialsForm server={server} onSaved={enableAfterFirstCredentials} />
        </div>
      )}

      {expanded && (
        <ul className="border-border-light space-y-1 border-t p-3">
          {server.tools.map((tool) => {
            const params = describeParams(tool);
            return (
              <li
                key={tool.id}
                className="hover:bg-surface-hover flex items-start gap-2 rounded p-1.5"
              >
                <Checkbox
                  checked={tool.user_enabled}
                  onCheckedChange={(checked) => toggleTool(tool.name, checked === true)}
                  aria-label={tool.name}
                  disabled={updateMutation.isLoading}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <span className="bg-surface-tertiary text-text-primary inline-block rounded px-1.5 py-0.5 font-mono text-xs">
                    {tool.name}
                  </span>
                  {tool.description != null && tool.description !== '' && (
                    <ExpandableText text={tool.description} />
                  )}
                  {params.length > 0 && (
                    <p className="text-text-secondary truncate text-xs">
                      {localize('com_ui_tars_mcp_params')}:{' '}
                      {params
                        .map((param) => `${param.name}${param.required ? '*' : ''} (${param.type})`)
                        .join(', ')}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
          {server.tools.length === 0 && (
            <li className="text-text-secondary text-xs">{localize(emptyToolsKey(server))}</li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * The signed-in user's own pwc_tars tool catalog: per-server and per-tool
 * toggles plus credential entry. Every pwc_tars account sees this tab; the
 * management tabs beside it are admin-only.
 */
/**
 * Account links for the servers pwc_tars runs on the user's own sign-in. The provider's page opens
 * in a popup; its callback page reports back here, and the linked server is switched on.
 */
function useOAuthLinks(servers: TTarsMcpUserServer[]) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const hasOAuth = servers.some(isTarsOAuthUserServer);
  // Focus refetch covers a browser where neither BroadcastChannel nor storage events arrive
  const { data: statuses = [], refetch } = useTarsMcpUserOAuthQuery({
    enabled: hasOAuth,
    refetchOnWindowFocus: true,
  });
  const pending = useRef<TTarsMcpUserServer | null>(null);
  const showError = (error: unknown) =>
    showToast({
      message: (error as Error)?.message || localize('com_ui_tars_mcp_oauth_failed'),
      status: 'error',
    });

  const enableServer = useUpdateTarsMcpUserServerMutation({ onError: showError });
  const start = useStartTarsMcpUserOAuthMutation({
    onSuccess: (data) => {
      const url = data.result?.authorization_url;
      if (!url) {
        showError(null);
        return;
      }
      if (openTarsMcpOAuth(url)) {
        showToast({ message: localize('com_ui_tars_mcp_oauth_popup_hint'), status: 'info' });
      }
    },
    onError: showError,
  });
  const disconnect = useDisconnectTarsMcpUserOAuthMutation({
    onSuccess: () =>
      showToast({ message: localize('com_ui_tars_mcp_oauth_disconnected'), status: 'success' }),
    onError: showError,
  });

  useEffect(
    () =>
      watchTarsMcpOAuth((notice) => {
        void refetch();
        // Only the window that started the link reports it and switches the server on
        const server = pending.current;
        if (server == null) {
          return;
        }
        pending.current = null;
        if (!notice.ok) {
          showError(new Error(notice.message));
          return;
        }
        showToast({ message: localize('com_ui_tars_mcp_oauth_linked'), status: 'success' });
        if (!server.user_enabled) {
          enableServer.mutate({ id: server.id, data: { is_enabled: true } });
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refetch],
  );

  return useMemo(() => {
    const byId = new Map(statuses.map((status) => [status.id, status]));
    const busy = start.isLoading || disconnect.isLoading;
    const links = new Map<string, OAuthLink>();
    for (const server of servers) {
      if (!isTarsOAuthUserServer(server)) {
        continue;
      }
      links.set(server.id, {
        status: byId.get(server.id),
        busy,
        connect: () => {
          pending.current = server;
          start.mutate(server.id);
        },
        disconnect: () => disconnect.mutate(server.id),
      });
    }
    return links;
  }, [servers, statuses, start, disconnect]);
}

export default function McpUserToolsTab() {
  const localize = useLocalize();
  const { data: servers = [], isLoading } = useTarsMcpUserSettingsQuery({ refetchOnMount: true });
  const oauthLinks = useOAuthLinks(servers);
  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    pageCount,
    pageItems: pageServers,
  } = useClientPagination(servers);

  return (
    <div className="space-y-4">
      {isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {!isLoading && servers.length === 0 && (
        <p className="text-text-secondary py-12 text-center text-sm">
          {localize('com_ui_tars_mcp_no_servers')}
        </p>
      )}
      {pageServers.length > 0 && (
        <div className="space-y-3">
          {pageServers.map((server) => (
            <ServerCard key={server.id} server={server} oauth={oauthLinks.get(server.id)} />
          ))}
        </div>
      )}
      {servers.length > 0 && (
        <McpPaginationControls
          labelId="tars-mcp-mytools-page-size-label"
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
}
