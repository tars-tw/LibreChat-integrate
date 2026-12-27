import { createBrowserRouter, matchRoutes, Navigate, Outlet } from 'react-router-dom';
import type { TranslationKeys } from '~/hooks';
import {
  Login,
  VerifyEmail,
  Registration,
  ResetPassword,
  TwoFactorScreen,
  TwoFactorSetupScreen,
  RequestPasswordReset,
} from '~/components/Auth';
import { OAuthSuccess, OAuthError } from '~/components/OAuth';
import AdminPlaceholder from '~/components/Admin/Placeholder';
import LangflowView from '~/components/Langflow/LangflowView';
import GatewaySignIn from '~/components/Tars/Gateway/SignIn';
import WorkflowSignIn from '~/components/Langflow/SignIn';
import { AuthContextProvider } from '~/hooks/AuthContext';
import { importWithRecovery } from '~/lib/assets/lazy';
import RouteErrorBoundary from './RouteErrorBoundary';
import { stage } from '~/components/Events/pending';
import SettingsRedirect from './SettingsRedirect';
import ChannelLinkRoute from './ChannelLinkRoute';
import StartupLayout from './Layouts/Startup';
import { codeSetupRoute } from './CodeSetup';
import LoginLayout from './Layouts/Login';
import dashboardRoutes from './Dashboard';
import WithRum from '~/lib/rum/WithRum';
import ShareEntry from './ShareEntry';
import ChatRoute from './ChatRoute';
import Moved from './Moved';
import Home from './Home';
import Root from './Root';

const AuthLayout = () => (
  <AuthContextProvider>
    <WithRum>
      <Outlet />
    </WithRum>
  </AuthContextProvider>
);

const loadInlinePromptsView = () =>
  importWithRecovery(() => import('./Prompts')).then((m) => ({
    Component: m.default,
  }));

const loadSkillsView = () =>
  importWithRecovery(() => import('./Skills')).then((m) => ({
    Component: m.default,
  }));

const loadWorkspace = () =>
  importWithRecovery(() => import('~/components/Workspace/Workspace')).then((m) => ({
    Component: m.default,
  }));

/** Insights is a sidebar section, so its page is the workspace's; the old address opens the
 *  page, or the panel beside the chat. */
const loadInsightsLink = () =>
  importWithRecovery(() => import('./InsightsLink')).then((m) => ({
    Component: m.default,
  }));

const loadProjectsView = () =>
  importWithRecovery(() => import('~/components/Projects')).then((m) => ({
    Component: m.ProjectsRoute,
  }));

const loadProjectWorkspace = () =>
  importWithRecovery(() => import('~/components/Projects')).then((m) => ({
    Component: m.ProjectWorkspaceRoute,
  }));

const loadProjectChat = () =>
  importWithRecovery(() => import('./ProjectChatRoute')).then((m) => ({ Component: m.default }));

/** These render messages (search results and reviewed conversations) or the agent marketplace,
 *  none of which a fresh chat shows, so they load when first visited; `ShareEntry` does the
 *  same for shared links. */
const loadResponseReview = () =>
  importWithRecovery(() => import('./ResponseReviewRoute')).then((m) => ({
    Component: m.default,
  }));

/** Where the provider returns after a user links an account for a pwc_tars MCP server. */
const loadTarsMcpOAuthCallback = () =>
  importWithRecovery(() => import('./TarsMcpOAuthCallback')).then((m) => ({
    Component: m.default,
  }));

/** Where a provider returns after an install; nothing of it is needed until someone connects. */
const loadEventsConnect = () =>
  importWithRecovery(() => import('./EventsConnect')).then((m) => ({ Component: m.default }));

/** Everything that runs an agent unattended: schedules and event subscriptions together. */
const loadAutomations = () =>
  importWithRecovery(() => import('./Automations')).then((m) => ({ Component: m.default }));
const loadEventsRedirect = () =>
  importWithRecovery(() => import('./Automations')).then((m) => ({
    Component: m.EventsRedirect,
  }));

const loadArtifact = () =>
  importWithRecovery(() => import('./Artifact')).then((m) => ({ Component: m.default }));

const loadLibrary = () =>
  importWithRecovery(() => import('~/components/Exhibit/library/Gate')).then((m) => ({
    Component: m.default,
  }));

/** The embedded shared view draws the transcript, so it stays off the boot path like the search route. */
const loadEmbeddedShare = () =>
  importWithRecovery(() => import('~/components/Share/ShareView')).then((m) => ({
    Component: () => <m.default embedded />,
  }));

const loadSearch = () =>
  importWithRecovery(() => import('./Search')).then((m) => ({ Component: m.default }));

/** Chooses between Marketplace v2 and the v1 page by the startup flag, so every
 *  `/workspace/marketplace` address has one owner. */
const loadMarketplace = () =>
  importWithRecovery(() => import('./MarketplaceV2')).then((m) => ({ Component: m.default }));
const loadKnowledgeBasesView = () =>
  import('~/components/Admin/Tars/Knowledge').then((m) => ({
    Component: m.KnowledgeView,
  }));

const loadKnowledgeBaseDetail = () =>
  import('~/components/Admin/Tars/Knowledge/Detail').then((m) => ({
    Component: m.KnowledgeDetailView,
  }));

const loadSystemSettingsView = () =>
  import('~/components/Admin/Tars/SystemSettings').then((m) => ({
    Component: m.SystemSettingsView,
  }));

const loadNotificationsView = () =>
  import('~/components/Admin/Tars/Notifications').then((m) => ({
    Component: m.NotificationsView,
  }));

const loadFileDecryptionView = () =>
  import('~/components/Admin/Tars/FileDecryption').then((m) => ({
    Component: m.FileDecryptionView,
  }));

const loadAuditMessagesView = () =>
  import('~/components/Admin/Tars/Audit').then((m) => ({
    Component: m.AuditView,
  }));

const loadReplayEntry = () =>
  import('~/components/Tars/Replay/Entry').then((m) => ({
    Component: m.default,
  }));

const loadAuditOperationsView = () =>
  import('~/components/Admin/Tars/Operations').then((m) => ({
    Component: m.OperationsView,
  }));

const loadIssuesView = () =>
  import('~/components/Admin/Tars/Issues').then((m) => ({
    Component: m.IssuesView,
  }));

const loadAboutView = () =>
  import('~/components/Admin/Tars/About').then((m) => ({
    Component: m.AboutView,
  }));

const loadDatabasesView = () =>
  import('~/components/Admin/Tars/Databases').then((m) => ({
    Component: m.DatabaseView,
  }));

const loadFileSystemsView = () =>
  import('~/components/Admin/Tars/FileSystems').then((m) => ({
    Component: m.FileSystemView,
  }));

const loadWebsitesView = () =>
  import('~/components/Admin/Tars/Websites').then((m) => ({
    Component: m.WebsiteView,
  }));

const loadSchedulesView = () =>
  import('~/components/Admin/Tars/Schedules').then((m) => ({
    Component: m.SchedulesView,
  }));

const loadSysConfigView = () =>
  import('~/components/Admin/Tars/SysConfig').then((m) => ({
    Component: m.SysConfigView,
  }));

const loadMcpSettingsView = () =>
  import('~/components/McpSettings').then((m) => ({
    Component: m.McpSettingsView,
  }));

const loadRolesView = () =>
  import('~/components/Admin/Tars/Roles').then((m) => ({
    Component: m.RolesView,
  }));

const loadGroupsView = () =>
  import('~/components/Admin/Tars/Groups').then((m) => ({
    Component: m.GroupsView,
  }));

const loadUsersView = () =>
  import('~/components/Admin/Tars/Users').then((m) => ({
    Component: m.UsersView,
  }));

const loadModelKeysView = () =>
  import('~/components/Admin/Tars/ModelKeys').then((m) => ({
    Component: m.ModelKeysView,
  }));

const loadModelsView = () =>
  import('~/components/Admin/Tars/Models').then((m) => ({
    Component: m.ModelsView,
  }));

const loadTokenQuotaView = () =>
  import('~/components/Admin/Tars/TokenQuota').then((m) => ({
    Component: m.TokenQuotaView,
  }));

const loadTokenQuotaSettingsView = () =>
  import('~/components/Admin/Tars/TokenQuota').then((m) => ({
    Component: m.TokenQuotaSettingsView,
  }));

const placeholderRoute = (path: string, titleKey: TranslationKeys) => ({
  path,
  element: <AdminPlaceholder titleKey={titleKey} />,
});

const baseEl = document.querySelector('base');
const baseHref = baseEl?.getAttribute('href') || '/';

const eventsConnectPath = 'events/connect/:provider?';
if (window.location.search || window.location.hash) {
  const [match] =
    matchRoutes([{ path: eventsConnectPath }], window.location.pathname, baseHref) ?? [];
  if (match != null) {
    stage(match.params.provider);
  }
}

export const router = createBrowserRouter(
  [
    {
      path: 'responses/:responseId/review',
      lazy: loadResponseReview,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: eventsConnectPath,
      lazy: loadEventsConnect,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'events',
      lazy: loadEventsRedirect,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'channels/discord/install/resume',
      lazy: () =>
        importWithRecovery(() => import('./DiscordInstall')).then((m) => ({
          Component: m.default,
        })),
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'channels/discord/result',
      lazy: () =>
        importWithRecovery(() => import('./DiscordResult')).then((m) => ({ Component: m.default })),
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'channels/link',
      element: <ChannelLinkRoute />,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'channels/link/result',
      lazy: () =>
        importWithRecovery(() => import('./ChannelLinkResult')).then((m) => ({
          Component: m.default,
        })),
      errorElement: <RouteErrorBoundary />,
    },
    {
      /** A public link of an artifact. Outside sign-in, like a shared chat. */
      path: 'share/artifact/:linkId',
      lazy: () =>
        importWithRecovery(() => import('~/components/Exhibit/public/Page')).then((m) => ({
          Component: m.default,
        })),
      errorElement: <RouteErrorBoundary />,
    },
    {
      // Must match TARS_MCP_OAUTH_CALLBACK_PATH in packages/api (the redirect URI pwc_tars allows)
      path: 'tars/mcp/oauth/callback',
      lazy: loadTarsMcpOAuthCallback,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'share/:shareId',
      element: <ShareEntry />,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'oauth',
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: 'success',
          element: <OAuthSuccess />,
        },
        {
          path: 'error',
          element: <OAuthError />,
        },
      ],
    },
    {
      path: '/',
      element: <StartupLayout />,
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: 'register',
          element: <Registration />,
        },
        {
          path: 'forgot-password',
          element: <RequestPasswordReset />,
        },
        {
          path: 'reset-password',
          element: <ResetPassword />,
        },
      ],
    },
    {
      path: 'verify',
      element: <VerifyEmail />,
      errorElement: <RouteErrorBoundary />,
    },
    {
      element: <AuthLayout />,
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          errorElement: <RouteErrorBoundary />,
          children: [
            {
              path: '/',
              element: <LoginLayout />,
              children: [
                {
                  path: 'login',
                  element: <Login />,
                },
                {
                  path: 'login/2fa',
                  element: <TwoFactorScreen />,
                },
                {
                  path: 'login/2fa/setup',
                  element: <TwoFactorSetupScreen />,
                },
              ],
            },
            dashboardRoutes,
            codeSetupRoute,
            {
              /** Fills the window like a shared link, so it sits outside the app's layout. */
              path: 'workspace/projects/:projectId/chats/:chatId',
              lazy: loadProjectChat,
            },
            {
              path: 'background-sign-in',
              lazy: () =>
                importWithRecovery(() => import('./BackgroundSignInRoute')).then((m) => ({
                  Component: m.default,
                })),
            },
            {
              path: '/',
              element: <Root />,
              children: [
                {
                  index: true,
                  element: <Home />,
                },
                {
                  path: 'c/:conversationId?',
                  element: <ChatRoute />,
                },
                {
                  path: 'search',
                  lazy: loadSearch,
                },
                {
                  path: 'a/:artifactId',
                  lazy: loadArtifact,
                },
                {
                  path: 'workspace/artifacts',
                  lazy: loadLibrary,
                },
                {
                  path: 'workspace/projects',
                  lazy: loadProjectsView,
                },
                {
                  path: 'workspace/projects/:projectId',
                  lazy: loadProjectWorkspace,
                },
                {
                  path: 'workspace/automations/activity',
                  lazy: loadAutomations,
                },
                {
                  path: 'workspace/marketplace',
                  lazy: loadMarketplace,
                },
                {
                  path: 'workspace/marketplace/l/:slug',
                  lazy: loadMarketplace,
                },
                {
                  path: 'workspace/marketplace/v2',
                  element: <Moved to="/workspace/marketplace" />,
                },
                {
                  path: 'workspace/marketplace/v2/l/:slug',
                  element: <Moved to="/workspace/marketplace/l/:slug" />,
                },
                {
                  path: 'workspace/marketplace/v2/review',
                  element: <Moved to="/workspace/marketplace/review" />,
                },
                {
                  path: 'workspace/marketplace/:category',
                  lazy: loadMarketplace,
                },
                {
                  path: 'settings/connections',
                  element: <SettingsRedirect connections />,
                },
                {
                  path: 'workspace/:section',
                  lazy: loadWorkspace,
                },
                {
                  /** A conversation shared with the user, opened from the sidebar inside the app shell. */
                  path: 'shared/:shareId',
                  lazy: loadEmbeddedShare,
                },
                {
                  path: 'workflow',
                  element: <LangflowView />,
                },
                {
                  /** Langflow opened at its own address signs its visitor in here (TARS sign-in). */
                  path: 'workflow/sign-in',
                  element: <WorkflowSignIn />,
                },
                {
                  /** Where the TARS-LLM (LiteLLM) Admin UI sends its visitor to sign in with this account. */
                  path: 'litellm/sign-in',
                  element: <GatewaySignIn />,
                },
                {
                  /** Pre-rename address, kept so bookmarks land on the Workflow view. */
                  path: 'langflow',
                  element: <Navigate to="/workflow" replace={true} />,
                },
                {
                  path: 'prompts',
                  element: <Navigate to="/prompts/new" replace={true} />,
                },
                {
                  /** TARS prompts are created/edited on this page; "new" is TarsPromptForm's create-mode sentinel. */
                  path: 'prompts/new',
                  lazy: loadInlinePromptsView,
                },
                {
                  path: 'prompts/:promptId',
                  lazy: loadInlinePromptsView,
                },
                {
                  path: 'prompts/knowledge-base/:knowledgeBaseId/new',
                  lazy: loadInlinePromptsView,
                },
                {
                  /** A saved agent's own prompts, opened from the agent builder. */
                  path: 'prompts/agent/:agentId',
                  lazy: loadInlinePromptsView,
                },
                {
                  path: 'prompts/agent/:agentId/new',
                  lazy: loadInlinePromptsView,
                },
                {
                  path: 'prompts/agent/:agentId/:promptId',
                  lazy: loadInlinePromptsView,
                },
                {
                  /** A knowledge base's own prompts, opened from its admin card. */
                  path: 'prompts/knowledge-base/:knowledgeBaseId/:promptId',
                  lazy: loadInlinePromptsView,
                },
                {
                  path: 'skills',
                  lazy: loadSkillsView,
                },
                {
                  path: 'insights',
                  lazy: loadInsightsLink,
                },
                {
                  path: 'automations',
                  element: <Moved to="/workspace/automations/activity" />,
                },
                {
                  path: 'skills/new',
                  lazy: loadSkillsView,
                },
                {
                  path: 'skills/:skillId',
                  lazy: loadSkillsView,
                },
                {
                  path: 'skills/:skillId/edit',
                  lazy: loadSkillsView,
                },
                {
                  path: 'projects',
                  element: <Moved to="/workspace/projects" />,
                },
                {
                  path: 'projects/:projectId',
                  element: <Moved to="/workspace/projects/:projectId" />,
                },
                {
                  path: 'knowledge-bases',
                  lazy: loadKnowledgeBasesView,
                },
                {
                  path: 'knowledge-bases/:kbId',
                  lazy: loadKnowledgeBaseDetail,
                },
                {
                  path: 'system-config',
                  lazy: loadSysConfigView,
                },
                {
                  path: 'mcp-settings',
                  lazy: loadMcpSettingsView,
                },
                {
                  path: 'kb-schedules',
                  lazy: loadSchedulesView,
                },
                {
                  path: 'data-sources/databases',
                  lazy: loadDatabasesView,
                },
                {
                  path: 'data-sources/documents',
                  lazy: loadFileSystemsView,
                },
                {
                  path: 'data-sources/websites',
                  lazy: loadWebsitesView,
                },
                {
                  path: 'admin/users',
                  lazy: loadUsersView,
                },
                {
                  path: 'admin/groups',
                  lazy: loadGroupsView,
                },
                {
                  path: 'admin/permissions',
                  lazy: loadRolesView,
                },
                {
                  path: 'admin/system-settings',
                  lazy: loadSystemSettingsView,
                },
                {
                  path: 'admin/models',
                  lazy: loadModelsView,
                },
                {
                  path: 'admin/model-keys',
                  lazy: loadModelKeysView,
                },
                {
                  path: 'admin/token-quotas',
                  lazy: loadTokenQuotaSettingsView,
                },
                {
                  path: 'admin/notifications',
                  lazy: loadNotificationsView,
                },
                {
                  path: 'admin/file-decryption',
                  lazy: loadFileDecryptionView,
                },
                {
                  path: 'admin/issues',
                  lazy: loadIssuesView,
                },
                {
                  path: 'admin/about',
                  lazy: loadAboutView,
                },
                {
                  path: 'audit/messages',
                  lazy: loadAuditMessagesView,
                },
                {
                  path: 'audit/replay',
                  lazy: loadReplayEntry,
                },
                {
                  path: 'audit/operations',
                  lazy: loadAuditOperationsView,
                },
                {
                  path: 'audit/tokens',
                  lazy: loadTokenQuotaView,
                },
                placeholderRoute('audit/governance', 'com_ui_tars_nav_audit_governance'),
                {
                  path: 'agents',
                  element: <Moved to="/workspace/marketplace" />,
                },
                {
                  path: 'agents/:category',
                  element: <Moved to="/workspace/marketplace/:category" />,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  { basename: baseHref },
);
