import { isAxiosError } from 'axios';
import type { AxiosResponse } from 'axios';
import type {
  AgentChannel,
  ActivateAgentChannel,
  SlackChannelManifest,
  SlackAppPage,
  SlackAppRegistration,
  ConfigureSlackApp,
  SlackWorkspaceStatus,
  SlackBotManagers,
  SlackBotManager,
  SlackWorkspaceConnect,
  SlackWorkspaceDetail,
  SlackWorkspaceRoutePage,
  SlackWorkspaceRouteStatus,
  SetSlackWorkspaceRoute,
  SlackChannelOptions,
  SlackWorkspaceRoutes,
  AssignSlackWorkspaceRoute,
  RemoveSlackWorkspaceRoute,
} from './types/channels';
import type {
  ConnectionInstallRequest,
  ConnectionBindRequest,
  ConnectionMarkRequest,
  ConnectionRemoved,
  ConnectionInstall,
  AdminConnections,
  ConnectionChoicesResponse,
  EventSetupAccess,
  AdminConnection,
  ConnectionUsage,
  EventSourceCreateRequest,
  ConnectionTokenRequest,
  EventSourceSecret,
  EventSources,
  EventSource,
} from './types/connections';
import type {
  SubscriptionCreateInput,
  SubscriptionUpdateInput,
  SubscriptionsResponse,
  SubscriptionGrantStates,
  SubscriptionRunsResponse,
  SubscriptionTestRequest,
  SubscriptionRunRequest,
  SubscriptionRunQueued,
  ManualSubscriptionRun,
  SubscriptionTestResult,
  EventActivityPage,
  Subscription,
} from './types/subscriptions';
import type {
  DiscordApplicationsPage,
  ConfigureDiscordApplication,
  DiscordApplicationSummary,
  DiscordRegistrationStatus,
  DiscordGuildsPage,
  DiscordAgentBindingsPage,
  DiscordBindingTarget,
  DiscordBindingChange,
  DiscordBindingStatus,
  DiscordGuildSummary,
} from './types/discord';
import type {
  TIntegrationList,
  IntegrationAccount,
  IntegrationFeature,
  IntegrationProvider,
  TIntegrationDisconnect,
  TIntegrationConnectStart,
} from './types/integrations';
import type {
  TInsightsParams,
  TInsightsResponse,
  TInsightsAccessResponse,
  TInsightsConversationsParams,
  TInsightsConversationsResponse,
} from './types/insights';
import type {
  UsageComparison,
  ToolFixes,
  ToolResultsPage,
  ToolResultsParams,
  UsageSection,
  UsagePeriod,
  UsageDetail,
  UsagePage,
  UsageKind,
} from './types/usage';
import type {
  ChannelIdentityClient,
  ChannelIdentityResult,
  PersonalChannelLink,
  ChannelLinkRevocation,
  ChannelConsentView,
} from './types/channelIdentity';
import type {
  ChannelProviderLinksPage,
  ChannelLinkProvider,
  ChannelLinksRevoked,
  ChannelLinksSummary,
  ChannelLinkRevoked,
} from './types/providerLinks';
import type {
  ResponseReviewView,
  ResponseCancelReceipt,
  ResponseReviewDecision,
  ResponseReviewDecisionReceipt,
} from './types/responseReview';
import type {
  TTracePage,
  TTracePageParams,
  TTraceAvailability,
  TTraceRecordParams,
  TTraceRecordDetail,
} from './types/traces';
import type {
  TPublishListingRequest,
  TPublishVersionRequest,
  TPublishPreview,
  TPublishListingResponse,
} from './marketplace';
import type {
  DeadLetterDismissed,
  DeadLetterRequeued,
  DeadLetterParams,
  DeadLetterPage,
} from './types/dead';
import type {
  TTarsMemory,
  TTarsToolMemorySettingsPayload,
  TTarsToolMemorySettingsUpdate,
} from './tars';
import type { TFileExtensionList, TSaveFileExtensionsRequest } from './extensions';
import type { CodeSetupAttempt, CodeSetupApprovalRequest } from './codeSetup';
import type { PlaygroundChange, PlaygroundState } from './playground';
import type { RunGrantView, ConfirmRunGrant } from './types/runGrant';
import type { HandoffDraft, HandoffProposal } from './handoff';
import type { CodeWorkspaceSelection } from './code/workspace';
import type { WatchesResponse } from './types/watches';
import type * as mod from './marketplaceModeration';
import type * as inst from './marketplaceInstall';
import type { TFileConfig } from './file-config';
import type * as l from './marketplaceRead';
import type * as tl from './types/tools';
import type * as t from './types';
import {
  responseReviewDecisionReceiptSchema,
  responseCancelReceiptSchema,
} from './types/responseReview';
import { handoffProposalSchema, handoffConfirmationSchema, handoffReceiptSchema } from './handoff';
import { parseAppRevision, reportAppRevision, APP_REVISION_HEADER } from './revision';
import { codeSetupAttemptSchema, codeSetupApprovalRequestSchema } from './codeSetup';
import { TOOL_CALL_PREVIEWS_PARAM, TOOL_CALL_PREVIEWS_VERSION } from './previews';
import * as permissions from './accessPermissions';
import { getUserTimezone } from './createPayload';
import { setClientLimits } from './clientLimits';
import { legacyFileListPage } from './file-list';
import { failSecretRequest } from './secret';
import * as endpoints from './api-endpoints';
import { uploadEventStream } from './upload';
import * as mcp from './types/mcpServers';
import * as qt from './types/queuedTurns';
import * as sch from './types/schedules';
import * as m from './types/mutations';
import * as ex from './types/exhibits';
import * as ag from './types/agents';
import * as q from './types/queries';
import * as sk from './types/skills';
import * as f from './types/files';
import * as config from './config';
import request from './request';
import * as s from './schemas';
import * as r from './roles';

export async function proposeHandoff(draft: HandoffDraft): Promise<HandoffProposal> {
  return handoffProposalSchema.parse(await request.post(endpoints.handoffProposals(), draft));
}

export async function confirmHandoff(approval: { id: string; input: string }) {
  // A confirmation may already have copied or started. Never replay the POST.
  return handoffConfirmationSchema.parse(
    await request.post(endpoints.handoffConfirmations(), approval, { _retry: true }),
  );
}

export async function getHandoffReceipt(id: string, signal?: AbortSignal) {
  return handoffReceiptSchema.parse(await request.get(endpoints.handoffReceipt(id), { signal }));
}

export function listAgentChannels(agentId: string): Promise<AgentChannel[]> {
  return request.get(endpoints.agentChannels(agentId));
}

export function getResponseReview(responseId: string): Promise<ResponseReviewView> {
  return request.get(endpoints.responseReview(responseId));
}

export async function cancelOwnerResponse(responseId: string): Promise<ResponseCancelReceipt> {
  const body: unknown = await request.post(endpoints.responseCancel(responseId), {});
  const receipt = responseCancelReceiptSchema.safeParse(body);
  if (!receipt.success || receipt.data.id !== responseId)
    throw new Error('Response cancellation acknowledgement is unavailable');
  return receipt.data;
}

export async function submitResponseReviewDecision(
  responseId: string,
  decision: ResponseReviewDecision,
): Promise<ResponseReviewDecisionReceipt> {
  const body: unknown = await request.post(endpoints.responseReview(responseId), decision);
  const receipt = responseReviewDecisionReceiptSchema.safeParse(body);
  if (
    !receipt.success ||
    receipt.data.responseId !== responseId ||
    receipt.data.actionId !== decision.actionId
  )
    throw new Error('Response decision acknowledgement is unavailable');
  return receipt.data;
}

export function createAgentChannel(
  agentId: string,
  credentialMode: AgentChannel['credentialMode'] = 'shared',
  threadContext?: AgentChannel['threadContext'],
): Promise<AgentChannel> {
  return request.post(endpoints.agentChannels(agentId), {
    type: 'slack',
    credentialMode,
    threadContext,
  });
}

export function getAgentChannelManifest(
  agentId: string,
  channelId: string,
): Promise<SlackChannelManifest> {
  return request.get(`${endpoints.agentChannels(agentId, channelId)}/manifest`);
}

/** Axios failures retain serialized secrets, so nothing of them may escape. */
function channelCredentialFailure(): never {
  throw new Error('Channel credential update failed');
}

export function activateAgentChannel(
  agentId: string,
  channelId: string,
  input: ActivateAgentChannel,
): Promise<AgentChannel> {
  return request
    .patch(endpoints.agentChannels(agentId, channelId), input)
    .catch(channelCredentialFailure);
}

export function disableAgentChannel(agentId: string, channelId: string): Promise<AgentChannel> {
  return request.patch(endpoints.agentChannels(agentId, channelId), { status: 'disabled' });
}

export function changeAgentChannelMode(
  agentId: string,
  channelId: string,
  credentialMode: AgentChannel['credentialMode'],
  revision: string,
): Promise<AgentChannel> {
  return request.patch(endpoints.agentChannels(agentId, channelId), { credentialMode, revision });
}

export function setAgentChannelThreadContext(
  agentId: string,
  channelId: string,
  threadContext: NonNullable<AgentChannel['threadContext']>,
): Promise<AgentChannel> {
  return request.patch(endpoints.agentChannels(agentId, channelId), { threadContext });
}

export function deleteAgentChannel(agentId: string, channelId: string): Promise<void> {
  return request.delete(endpoints.agentChannels(agentId, channelId));
}

export function createWorkspaceAgentChannel(
  agentId: string,
  workspaceId: string,
  threadContext?: AgentChannel['threadContext'],
): Promise<AgentChannel> {
  return request.post(`${endpoints.agentChannels(agentId)}/workspace-connections`, {
    workspaceId,
    threadContext,
  });
}

export function getAgentChannelWorkspaceRoutes(
  agentId: string,
  channelId: string,
  cursor?: string,
): Promise<SlackWorkspaceRoutePage> {
  return request.get(
    `${endpoints.agentChannels(agentId, channelId)}/workspace-routes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
}

export function getAgentChannelWorkspaceTarget(
  agentId: string,
  channelId: string,
  externalChannelId?: string,
): Promise<SlackWorkspaceRouteStatus> {
  return request.get(
    `${endpoints.agentChannels(agentId, channelId)}/workspace-routes?target=${encodeURIComponent(externalChannelId || 'default')}`,
  );
}

export function setAgentChannelWorkspaceRoute(
  agentId: string,
  channelId: string,
  input: SetSlackWorkspaceRoute,
): Promise<AgentChannel> {
  return request.post(`${endpoints.agentChannels(agentId, channelId)}/workspace-routes`, input);
}

export function removeAgentChannelWorkspaceRoute(
  agentId: string,
  channelId: string,
  input: { externalChannelId?: string; expectedRevision: string },
): Promise<void> {
  return request.deleteWithOptions(
    `${endpoints.agentChannels(agentId, channelId)}/workspace-routes`,
    { data: input },
  );
}

export function getSlackWorkspaces(cursor?: string): Promise<SlackWorkspaceStatus> {
  return request.get(
    `${endpoints.slackWorkspaces()}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
}

export function getSlackBotManagers(workspaceId: string): Promise<SlackBotManagers> {
  return request.get(`${endpoints.slackWorkspaces()}/${encodeURIComponent(workspaceId)}/managers`);
}

export function searchSlackBotManagers(
  workspaceId: string,
  query: string,
): Promise<SlackBotManager[]> {
  return request.get(
    `${endpoints.slackWorkspaces()}/${encodeURIComponent(workspaceId)}/managers/search?q=${encodeURIComponent(query)}`,
  );
}

export function setSlackBotManagers(
  workspaceId: string,
  revision: string,
  userIds: string[],
): Promise<{ revision: string }> {
  return request.put(`${endpoints.slackWorkspaces()}/${encodeURIComponent(workspaceId)}/managers`, {
    revision,
    userIds,
  });
}

export function getSlackWorkspace(workspaceId: string): Promise<SlackWorkspaceDetail> {
  return request.get(endpoints.slackWorkspaces(workspaceId));
}

export function getSlackApps(cursor?: string): Promise<SlackAppPage> {
  return request.get(
    `${endpoints.slackWorkspaces()}/apps${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
}

export function configureSlackApp(input: ConfigureSlackApp): Promise<SlackAppRegistration> {
  return request.put(`${endpoints.slackWorkspaces()}/apps`, input).catch(channelCredentialFailure);
}

/** Tells LibreChat that a Slack app is being created, so that it answers Slack's address check. */
export function openSlackSetup(): Promise<void> {
  return request.post(`${endpoints.slackWorkspaces()}/apps/setup`);
}

export function removeSlackApp(appId: string, revision: string): Promise<void> {
  return request.post(`${endpoints.slackWorkspaces()}/apps/${encodeURIComponent(appId)}/remove`, {
    revision,
  });
}

export function getDiscordApplications(cursor?: string): Promise<DiscordApplicationsPage> {
  return request.get(
    endpoints.discordApplications() + (cursor ? '?' + new URLSearchParams({ cursor }) : ''),
  );
}
export function configureDiscordApplication(
  input: ConfigureDiscordApplication,
): Promise<DiscordApplicationSummary> {
  return request.put(endpoints.discordApplications(), input);
}
export function removeDiscordApplication(
  applicationId: string,
  revision: string,
): Promise<{ applicationId: string }> {
  return request.deleteWithOptions(
    endpoints.discordApplications() + '/' + encodeURIComponent(applicationId),
    {
      data: { revision },
    },
  );
}
export function getDiscordCommands(
  applicationId: string,
  revision: string,
): Promise<DiscordRegistrationStatus> {
  return request.get(
    endpoints.discordCommands(applicationId) + '?' + new URLSearchParams({ revision }),
  );
}
export function registerDiscordCommands(
  applicationId: string,
  revision: string,
): Promise<DiscordRegistrationStatus> {
  return request.post(endpoints.discordCommands(applicationId), { revision });
}

export function getDiscordAgentBindings(
  agentId: string,
  cursor?: string,
): Promise<DiscordAgentBindingsPage> {
  return request.get(
    endpoints.discordAgentBindings(agentId) + (cursor ? '?' + new URLSearchParams({ cursor }) : ''),
  );
}
export function getDiscordBinding(
  agentId: string,
  target: DiscordBindingTarget,
  inspect = false,
): Promise<DiscordBindingStatus> {
  return request.get(
    endpoints.discordBinding(agentId) +
      '?' +
      new URLSearchParams({ ...target, ...(inspect && { inspect: 'true' }) }),
  );
}
export function assignDiscordBinding(
  agentId: string,
  change: DiscordBindingChange,
): Promise<{ revision: string }> {
  return request.put(endpoints.discordBinding(agentId), change);
}
export function removeDiscordBinding(
  agentId: string,
  change: DiscordBindingChange & { expectedRevision: string },
): Promise<{ revision: string }> {
  return request.deleteWithOptions(endpoints.discordBinding(agentId), { data: change });
}

export function getDiscordGuilds(cursor?: string): Promise<DiscordGuildsPage> {
  return request.get(
    endpoints.discordGuilds() + (cursor ? '?' + new URLSearchParams({ cursor }) : ''),
  );
}
export function disconnectDiscordGuild(
  installationId: string,
  revision: string,
): Promise<DiscordGuildSummary> {
  return request.deleteWithOptions(endpoints.discordGuilds(installationId), { data: { revision } });
}

export function connectDiscordGuild(input: {
  applicationId: string;
  returning?: { id: string; tenantId?: string };
  installationId?: string;
}): Promise<{ url: string; flowId: string; expiresInSeconds: number }> {
  return request.post(endpoints.discordConnect(), input);
}

/** Ends an authorization the browser never opened, so its flow and cookie go now. */
export function cancelDiscordConnect(flowId: string): Promise<void> {
  return request.delete(endpoints.discordAttempt(flowId));
}

export function connectSlackWorkspace(
  workspaceId?: string,
  appId?: string,
): Promise<SlackWorkspaceConnect> {
  return request.post(`${endpoints.slackWorkspaces()}/connect`, { workspaceId, appId });
}

export function disconnectSlackWorkspace(workspaceId: string, revision: string): Promise<void> {
  return request.deleteWithOptions(endpoints.slackWorkspaces(workspaceId), { data: { revision } });
}

export function removeSlackWorkspace(workspaceId: string, revision: string): Promise<void> {
  return request.post(`${endpoints.slackWorkspaces(workspaceId)}/remove`, { revision });
}

export function getSlackWorkspaceChannels(
  workspaceId: string,
  query?: string,
): Promise<SlackChannelOptions> {
  return request.get(
    `${endpoints.slackWorkspaces(workspaceId)}/channels${query ? `?q=${encodeURIComponent(query)}` : ''}`,
  );
}

export function sendSlackWorkspaceTest(workspaceId: string): Promise<void> {
  return request.post(`${endpoints.slackWorkspaces(workspaceId)}/test`, {});
}

export function getSlackWorkspaceRoutes(
  workspaceId: string,
  cursor?: string,
): Promise<SlackWorkspaceRoutes> {
  return request.get(
    `${endpoints.slackWorkspaces(workspaceId)}/routes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
}

export function assignSlackWorkspaceRoute(
  workspaceId: string,
  input: AssignSlackWorkspaceRoute,
): Promise<{ revision: string }> {
  return request.put(`${endpoints.slackWorkspaces(workspaceId)}/routes`, input);
}

export function removeSlackWorkspaceRoute(
  workspaceId: string,
  input: RemoveSlackWorkspaceRoute,
): Promise<void> {
  return request.deleteWithOptions(`${endpoints.slackWorkspaces(workspaceId)}/routes`, {
    data: input,
  });
}

export function cancelSlackWorkspaceInstall(flowId: string): Promise<void> {
  return request.delete(`${endpoints.slackWorkspaces()}/attempts/${encodeURIComponent(flowId)}`);
}

export const channelIdentityClient: ChannelIdentityClient = {
  preview: (ticket): Promise<ChannelIdentityResult<ChannelConsentView>> =>
    request.post(`${endpoints.apiBaseUrl()}/api/channels/links/preview`, { ticket }),
  accept: ({ ticket, expectedRevision }): Promise<ChannelIdentityResult<ChannelConsentView>> =>
    request.post(`${endpoints.apiBaseUrl()}/api/channels/links/accept`, {
      ticket,
      revision: expectedRevision,
    }),
  list: (): Promise<PersonalChannelLink[]> =>
    request.get(`${endpoints.apiBaseUrl()}/api/channels/links`),
  revoke: (linkId, revision): Promise<ChannelIdentityResult<ChannelLinkRevocation>> =>
    request.deleteWithOptions(
      `${endpoints.apiBaseUrl()}/api/channels/links/${encodeURIComponent(linkId)}`,
      { data: { revision } },
    ),
};

export function getChannelLinksSummary(): Promise<ChannelLinksSummary> {
  return request.get(endpoints.channelLinksSummary());
}

export function getChannelProviderLinks(
  provider: ChannelLinkProvider,
  cursor?: string,
  limit?: number,
): Promise<ChannelProviderLinksPage> {
  const query = new URLSearchParams();
  if (cursor) query.set('cursor', cursor);
  if (limit != null) query.set('limit', String(limit));
  const search = query.toString();
  return request.get(endpoints.channelProviderLinks(provider) + (search ? '?' + search : ''));
}

export function revokeChannelProviderLink(
  provider: ChannelLinkProvider,
  linkId: string,
  revision: string,
): Promise<ChannelLinkRevoked> {
  return request.deleteWithOptions(endpoints.channelProviderLinks(provider, linkId), {
    data: { revision },
  });
}

export function revokeChannelProviderLinks(
  provider: ChannelLinkProvider,
  expectedActiveCount: number,
): Promise<ChannelLinksRevoked> {
  return request.deleteWithOptions(endpoints.channelProviderLinks(provider), {
    data: { expectedActiveCount },
  });
}

function insightsQuery(
  params:
    | TInsightsConversationsParams
    | UsageComparison
    | ToolResultsParams
    | (UsagePeriod & { kind: UsageKind; itemId: string }),
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      value.forEach((item) => query.append(key, String(item)));
    } else if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  }
  const suffix = query.toString();
  return suffix ? `?${suffix}` : '';
}

export function getItemUsage(
  kind: UsageKind,
  itemId: string,
  period: UsagePeriod,
): Promise<UsageDetail> {
  return request.get(`${endpoints.usage()}/item${insightsQuery({ kind, itemId, ...period })}`);
}

export function getUsageComparison(params: UsageComparison): Promise<UsagePage> {
  return request.get(`${endpoints.usage()}/comparison${insightsQuery(params)}`);
}

export function getUsageSections(period: UsagePeriod): Promise<UsageSection[]> {
  return request.get(`${endpoints.usage()}/sections${insightsQuery(period)}`);
}

export function getToolResults(params: ToolResultsParams): Promise<ToolResultsPage> {
  return request.get(`${endpoints.usage()}/tools${insightsQuery(params)}`);
}

export function getToolFixes(period: UsagePeriod): Promise<ToolFixes> {
  return request.get(`${endpoints.usage()}/fixes${insightsQuery(period)}`);
}

export function getInsights(params: TInsightsParams = {}): Promise<TInsightsResponse> {
  return request.get(`${endpoints.insights()}${insightsQuery(params)}`);
}

export function getInsightsConversations(
  params: TInsightsConversationsParams = {},
): Promise<TInsightsConversationsResponse> {
  return request.get(`${endpoints.insightsConversations()}${insightsQuery(params)}`);
}

export function getInsightsAccess(): Promise<TInsightsAccessResponse> {
  return request.get(endpoints.insightsAccess());
}

export function getConversationTraceAvailability(
  conversationId: string,
): Promise<TTraceAvailability> {
  return request.get(endpoints.conversationTraceAvailability(conversationId));
}

export function getConversationTraceRecords(
  { conversationId, cursor }: TTracePageParams,
  signal?: AbortSignal,
): Promise<TTracePage> {
  return request.get(
    endpoints.conversationTraceRecords(conversationId, cursor),
    signal ? { signal } : undefined,
  );
}

export function getConversationTraceRecord(
  { conversationId, recordId, messageId, sourceId }: TTraceRecordParams,
  signal?: AbortSignal,
): Promise<TTraceRecordDetail> {
  return request.get(
    endpoints.conversationTraceRecord(conversationId, recordId, messageId, sourceId),
    signal ? { signal } : undefined,
  );
}

export function getLangfuseConnection(): Promise<t.TLangfuseConnectionStatus> {
  return request.get(endpoints.adminLangfuseConnection());
}

export function updateLangfuseConnection(
  payload: t.TUpdateLangfuseConnectionRequest,
): Promise<t.TLangfuseConnectionStatus> {
  return request.put(endpoints.adminLangfuseConnection(), payload);
}

export function testLangfuseConnection(
  payload: t.TLangfuseConnectionTestRequest,
): Promise<t.TLangfuseConnectionTestResponse> {
  return request.post(endpoints.adminLangfuseConnectionTest(), payload);
}

export function getLangfuseSessionLink(
  conversationId: string,
): Promise<t.TLangfuseSessionLinkResponse> {
  return request.get(endpoints.adminLangfuseSessionLink(conversationId));
}

export function updateLangfusePromptSync(
  payload: t.TUpdateLangfusePromptSyncRequest,
): Promise<t.TLangfuseConnectionStatus> {
  return request.put(endpoints.adminLangfusePromptSync(), payload);
}

export function getLangfusePrompts(
  params: t.TLangfusePromptListParams = {},
): Promise<t.TLangfusePromptListResponse> {
  return request.get(endpoints.adminLangfusePrompts(params));
}

export function getLangfusePrompt(
  params: t.TLangfusePromptGetParams,
): Promise<t.TLangfusePromptGetResponse> {
  return request.get(endpoints.adminLangfusePrompt(params.name, params.version));
}

export function syncLangfusePrompts(): Promise<t.TLangfusePromptSyncResult> {
  return request.post(endpoints.adminLangfuseSyncPrompts(), {});
}

export function revokeUserKey(name: string): Promise<unknown> {
  return request.delete(endpoints.revokeUserKey(name));
}

export function revokeAllUserKeys(): Promise<unknown> {
  return request.delete(endpoints.revokeAllUserKeys());
}

export function deleteUser(payload?: t.TDeleteUserRequest): Promise<unknown> {
  return request.deleteWithOptions(endpoints.deleteUser(), { data: payload });
}

function parseCodeSetupAttempt(attemptId: string, data: unknown): CodeSetupAttempt {
  const attempt = codeSetupAttemptSchema.parse(data);
  if (attempt.attemptId !== attemptId) {
    throw new Error('Code setup response does not match the requested attempt');
  }
  return attempt;
}

export async function getCodeSetupAttempt(attemptId: string): Promise<CodeSetupAttempt> {
  return parseCodeSetupAttempt(attemptId, await request.get(endpoints.codeSetupAttempt(attemptId)));
}

export async function approveCodeSetupAttempt(
  attemptId: string,
  payload: CodeSetupApprovalRequest,
): Promise<CodeSetupAttempt> {
  return parseCodeSetupAttempt(
    attemptId,
    await request.post(
      endpoints.codeSetupApprove(attemptId),
      codeSetupApprovalRequestSchema.parse(payload),
    ),
  );
}

export async function denyCodeSetupAttempt(attemptId: string): Promise<CodeSetupAttempt> {
  return parseCodeSetupAttempt(
    attemptId,
    await request.post(endpoints.codeSetupDeny(attemptId), {}),
  );
}

export function getCodeEnvironments(): Promise<t.TCodeEnvironmentsResponse> {
  return request.get(endpoints.codeEnvironments());
}

export function getCodeEnvironmentStatus(id: string): Promise<t.TCodeEnvironmentStatusResponse> {
  return request.get(endpoints.codeEnvironmentStatus(id));
}

export function moveConversationCodeEnvironment({
  conversationId,
  from,
  to,
}: t.TCodeEnvironmentMoveRequest): Promise<t.TCodeEnvironmentMoveResponse> {
  return request.patch(endpoints.codeEnvironmentConversationDecision(conversationId), {
    from,
    to,
  });
}

export function pairCodeEnvironment(payload: {
  name: string;
  controlPlaneId: string;
}): Promise<t.TCodeEnvironmentPairingResponse> {
  return request.post(endpoints.codeEnvironmentPairings(), payload);
}

export function deleteCodeEnvironment(
  id: string,
): Promise<{ environment: t.TCodeEnvironmentSummary }> {
  return request.delete(endpoints.codeEnvironmentById(id));
}

export function updateCodeEnvironmentSettings({
  id,
  settings,
}: {
  id: string;
  settings: config.CodeEnvironmentUserSettings;
}): Promise<{ environment: t.TCodeEnvironmentSummary }> {
  return request.patch(endpoints.codeEnvironmentSettings(id), { settings });
}

export function getFavorites(): Promise<q.TUserFavorite[]> {
  return request.get(`${endpoints.apiBaseUrl()}/api/user/settings/favorites`);
}

export function updateFavorites(favorites: q.TUserFavorite[]): Promise<q.TUserFavorite[]> {
  return request.post(`${endpoints.apiBaseUrl()}/api/user/settings/favorites`, {
    favorites,
  });
}

/** Combined Pinned-section display order: favorite and pinned-chat entry keys interleaved. */
export function getPinnedOrder(): Promise<string[]> {
  return request.get(endpoints.pinnedOrder());
}

export function updatePinnedOrder(pinnedOrder: string[]): Promise<string[]> {
  return request.post(endpoints.pinnedOrder(), { pinnedOrder });
}

/** Tool favorites — starred marketplace items (builtins, tools, MCP servers, skills). */
export function getToolFavorites(): Promise<q.TToolFavorite[]> {
  return request.get(endpoints.toolFavorites());
}

export function addToolFavorite(favorite: q.TToolFavorite): Promise<q.TToolFavorite> {
  return request.put(endpoints.toolFavorite(favorite.itemType, favorite.itemId));
}

export function removeToolFavorite(favorite: q.TToolFavorite): Promise<{ ok: boolean }> {
  return request.delete(endpoints.toolFavorite(favorite.itemType, favorite.itemId));
}

/** Per-user skill active/inactive overrides. */
export function getSkillStates(): Promise<sk.TSkillStatesResponse> {
  return request.get(endpoints.skillStates());
}

export function updateSkillStates(
  skillStates: sk.TSkillStatesResponse,
): Promise<sk.TSkillStatesResponse> {
  return request.post(endpoints.skillStates(), { skillStates });
}

export function getSharedMessages(shareId: string): Promise<t.TSharedMessagesResponse> {
  return request.get(endpoints.shareMessages(shareId));
}

export function getSharedStartupConfig(shareId: string): Promise<config.TSharedLinkStartupConfig> {
  return request.get(endpoints.sharedStartupConfig(shareId));
}

export const listSharedLinks = async (
  params: q.SharedLinksListParams,
): Promise<q.SharedLinksResponse> => {
  const { pageSize, sortBy, sortDirection, search, cursor } = params;

  return request.get(endpoints.getSharedLinks(pageSize, sortBy, sortDirection, search, cursor));
};

export function getSharedWithMe(): Promise<q.SharedWithMeResponse> {
  return request.get(endpoints.sharedWithMe());
}

export function getSharedLink(
  conversationId: string,
  signal?: AbortSignal,
): Promise<t.TSharedLinkGetResponse> {
  return request.get(endpoints.getSharedLink(conversationId), signal ? { signal } : undefined);
}

export function createSharedLink(
  conversationId: string,
  targetMessageId?: string,
  choices?: t.TSharedLinkChoices,
): Promise<t.TSharedLinkResponse> {
  return request.post(endpoints.createSharedLink(conversationId), { targetMessageId, ...choices });
}

export function updateSharedLink(
  shareId: string,
  targetMessageId?: string,
  choices?: t.TSharedLinkChoices,
): Promise<t.TSharedLinkResponse> {
  return request.patch(endpoints.updateSharedLink(shareId), { targetMessageId, ...choices });
}

export function deleteSharedLink(shareId: string): Promise<m.TDeleteSharedLinkResponse> {
  return request.delete(endpoints.shareMessages(shareId));
}

export function updateUserKey(payload: t.TUpdateUserKeyRequest) {
  const { value } = payload;
  if (!value) {
    throw new Error('value is required');
  }

  return request.put(endpoints.keys(), payload);
}

export function getAgentApiKeys(): Promise<t.TAgentApiKeyListResponse> {
  return request.get(endpoints.apiKeys());
}

export function getApiKeyAgents(): Promise<t.TApiKeyAgentsResponse> {
  return request.get(endpoints.apiKeyAgents());
}

export function createAgentApiKey(
  payload: t.TAgentApiKeyCreateRequest,
): Promise<t.TAgentApiKeyCreateResponse> {
  return request.post(endpoints.apiKeys(), payload);
}

export function deleteAgentApiKey(id: string): Promise<void> {
  return request.delete(endpoints.apiKeyById(id));
}

export function getPresets(): Promise<s.TPreset[]> {
  return request.get(endpoints.presets());
}

export function createPreset(payload: s.TPreset): Promise<s.TPreset> {
  return request.post(endpoints.presets(), payload);
}

export function updatePreset(payload: s.TPresetUpdate): Promise<s.TPreset> {
  return request.post(endpoints.presets(), payload);
}

export function deletePreset(arg: s.TPreset | undefined): Promise<m.PresetDeleteResponse> {
  return request.post(endpoints.deletePreset(), arg);
}

export function getSearchEnabled(): Promise<boolean> {
  return request.get(endpoints.searchEnabled());
}

export function getUser(): Promise<t.TUser> {
  return request.get(endpoints.user());
}

export function updateDisplayName(name: string): Promise<{ name: string }> {
  return request.patch(endpoints.userName(), { name });
}

export function updateUserPreferences(
  preferences: t.TUpdateUserPreferencesRequest,
): Promise<t.TUpdateUserPreferencesResponse> {
  return request.patch(endpoints.userPreferences(), preferences);
}

export function getUserBalance(): Promise<t.TBalanceResponse> {
  return request.get(endpoints.balance());
}

export const login = (payload: t.TLoginUser): Promise<t.TLoginResponse> => {
  return request.post(endpoints.login(), payload);
};

export const logout = (options?: { signal?: AbortSignal }): Promise<m.TLogoutResponse> => {
  return request.post(endpoints.logout(), undefined, options);
};

export const register = (payload: t.TRegisterUser) => {
  return request.post(endpoints.register(), payload);
};

export const tarsRegister = (payload: t.TTarsRegister): Promise<t.TTarsRegisterResponse> => {
  return request.post(endpoints.tarsRegister(), payload);
};

export const userKeyQuery = (name: string): Promise<t.TCheckUserKeyResponse> =>
  request.get(endpoints.userKeyQuery(name));

export const requestPasswordReset = (
  payload: t.TRequestPasswordReset,
): Promise<t.TRequestPasswordResetResponse> => {
  return request.post(endpoints.requestPasswordReset(), payload);
};

export const resetPassword = (payload: t.TResetPassword) => {
  return request.post(endpoints.resetPassword(), payload);
};

export const verifyEmail = (payload: t.TVerifyEmail): Promise<t.VerifyEmailResponse> => {
  return request.post(endpoints.verifyEmail(), payload);
};

export const requestEmailChange = (
  payload: t.TRequestEmailChange,
): Promise<t.TEmailChangeResponse> => {
  return request.post(endpoints.requestEmailChange(), payload);
};

export const confirmEmailChange = (
  payload: t.TConfirmEmailChange,
): Promise<t.TEmailChangeResponse> => {
  return request.post(endpoints.confirmEmailChange(), payload);
};

export const resendVerificationEmail = (
  payload: t.TResendVerificationEmail,
): Promise<t.VerifyEmailResponse> => {
  return request.post(endpoints.resendVerificationEmail(), payload);
};

export const updateUserPlugins = (payload: t.TUpdateUserPlugins) => {
  return request.post(endpoints.userPlugins(), payload);
};

export const reinitializeMCPServer = (serverName: string): Promise<mcp.MCPReinitializeResponse> => {
  return request.post(endpoints.mcpReinitialize(serverName));
};

export const bindMCPOAuth = (serverName: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.mcpOAuthBind(serverName));
};

export const bindActionOAuth = (actionId: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.actionOAuthBind(actionId));
};

export const getMCPConnectionStatus = (): Promise<q.MCPConnectionStatusResponse> => {
  return request.get(endpoints.mcpConnectionStatus());
};

export const getMCPAuthValues = (serverName: string): Promise<q.MCPAuthValuesResponse> => {
  return request.get(endpoints.mcpAuthValues(serverName));
};

export function cancelMCPOAuth(serverName: string): Promise<m.CancelMCPOAuthResponse> {
  return request.post(endpoints.cancelMCPOAuth(serverName), {});
}

export function getMCPOAuthStatus(flowId: string): Promise<mcp.MCPOAuthStatusResponse> {
  return request.get(endpoints.mcpOAuthStatus(flowId));
}

/* Config */

export type StartupConfigOptions = {
  context?: config.StartupConfigContext;
};

export const getStartupConfig = (
  options?: StartupConfigOptions,
): Promise<
  config.TStartupConfig & {
    mcpCustomUserVars?: Record<string, { title: string; description: string }>;
  }
> => {
  return request
    .getResponse<config.TStartupConfig>(endpoints.config(options?.context))
    .then(({ data: startupConfig, headers }) => {
      setClientLimits(startupConfig?.clientLimits);
      if (options?.context == null) {
        reportAppRevision(headers?.[APP_REVISION_HEADER], true);
      }
      return startupConfig;
    });
};

/** What the server would send now and the settings it was made from. */
export interface SettingsPeek<T> {
  data: T;
  settings?: string;
}

/** Reads a settings route to compare: nothing in the app starts using the reply. */
const peek = async <T>(url: string): Promise<SettingsPeek<T>> => {
  const { data, headers } = await request.getResponse<T>(url);
  return { data, settings: parseAppRevision(headers?.[APP_REVISION_HEADER])?.settings };
};

export const peekStartupConfig = (): Promise<SettingsPeek<config.TStartupConfig>> =>
  peek(endpoints.config());

export const peekEndpoints = (): Promise<SettingsPeek<t.TEndpointsConfig>> =>
  peek(endpoints.aiEndpoints());

export const peekModels = (): Promise<SettingsPeek<t.TModelsConfig>> => peek(endpoints.models());

export const getAIEndpoints = (): Promise<t.TEndpointsConfig> => {
  return request.get(endpoints.aiEndpoints());
};

export const getTokenConfig = async (endpoint?: string): Promise<t.TTokenConfigMap> => {
  const config = await request.get<t.TTokenConfigMap>(endpoints.tokenConfig(endpoint));
  return endpoint == null ? config : { [endpoint]: config[endpoint] ?? {} };
};

export const getReasoningCapabilities = (
  endpoint: string,
): Promise<t.TReasoningCapabilitiesResponse> => {
  return request.get(endpoints.reasoningCapabilities(endpoint));
};

export const getModels = async (endpoint?: string): Promise<t.TModelsConfig> => {
  const models = await request.get<t.TModelsConfig>(endpoints.models(endpoint));
  // Older servers ignore the selector and return the aggregate catalog.
  return endpoint == null ? models : { [endpoint]: models[endpoint] ?? [] };
};

/* MCP Tools - Decoupled from regular tools */

export const getMCPTools = (): Promise<q.MCPServersResponse> => {
  return request.get(endpoints.mcp.tools);
};

export const getVerifyAgentToolAuth = (
  params: q.VerifyToolAuthParams,
): Promise<q.VerifyToolAuthResponse> => {
  return request.get(
    endpoints.agents({
      path: `tools/${params.toolId}/auth`,
    }),
  );
};

export const callTool = <T extends m.ToolId>({
  toolId,
  toolParams,
}: {
  toolId: T;
  toolParams: m.ToolParams<T>;
}): Promise<m.ToolCallResponse> => {
  return request.post(
    endpoints.agents({
      path: `tools/${toolId}/call`,
    }),
    toolParams,
  );
};

export const resetToolApprovalGrants = (params: {
  agentId: string;
  toolName?: string;
}): Promise<{ reset: true }> => request.post(endpoints.resetToolApprovalGrants(), params);

export const getToolCalls = (params: q.GetToolCallParams): Promise<q.ToolCallResults> => {
  return request.get(
    endpoints.agents({
      path: 'tools/calls',
      options: params,
    }),
  );
};

/* Files */

export const getTrashedFiles = (
  cursorOrParams?: string | f.TrashListQueryParams,
  signal?: AbortSignal,
): Promise<f.TrashPage> => {
  const params: Record<string, string | number> = {};
  if (typeof cursorOrParams === 'string') {
    if (cursorOrParams) {
      params.cursor = cursorOrParams;
    }
  } else if (cursorOrParams) {
    for (const [key, value] of Object.entries(cursorOrParams)) {
      if (key === 'paged') {
        if (value === true) {
          params.paged = 'true';
        }
        continue;
      }
      if (value !== undefined && value !== '') {
        params[key] = value as string | number;
      }
    }
  }
  const config: { params?: Record<string, string | number>; signal?: AbortSignal } = {};
  if (Object.keys(params).length > 0) {
    config.params = params;
  }
  if (signal) {
    config.signal = signal;
  }
  return request.get(endpoints.fileTrash(), Object.keys(config).length > 0 ? config : undefined);
};
export const trashFile = (id: string): Promise<void> => request.post(endpoints.trashedFile(id));
export const restoreFile = (id: string): Promise<void> => request.post(endpoints.restoreFile(id));
async function changeFileTrash(path: string, fileIds: string[]): Promise<f.FileTrashResult> {
  try {
    return await request.post(path, { fileIds });
  } catch (error) {
    const limit =
      isAxiosError<{ maxFiles?: number }>(error) && error.response?.status === 413
        ? error.response.data?.maxFiles
        : undefined;
    if (
      typeof limit !== 'number' ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit >= fileIds.length
    ) {
      throw error;
    }
    const result: f.FileTrashResult = { changed: [], failed: [] };
    for (let index = 0; index < fileIds.length; index += limit) {
      const batch = fileIds.slice(index, index + limit);
      try {
        const response: f.FileTrashResult = await request.post(path, { fileIds: batch });
        result.changed.push(...response.changed);
        result.failed.push(...response.failed);
        if (response.lockedFiles) {
          result.lockedFiles = [...(result.lockedFiles ?? []), ...response.lockedFiles];
        }
      } catch {
        result.failed.push(...batch);
      }
    }
    return result;
  }
}

export const moveFilesToTrash = (fileIds: string[]): Promise<f.FileTrashResult> =>
  changeFileTrash(endpoints.fileTrash(), fileIds);
export const restoreTrashedFiles = (fileIds: string[]): Promise<f.FileTrashResult> =>
  changeFileTrash(endpoints.restoreTrashedFiles(), fileIds);
export const purgeFile = (id: string): Promise<void> => request.delete(endpoints.trashedFile(id));

export const getFileCatalog = (
  filter: f.FileCatalogFilter,
  cursor?: string,
  signal?: AbortSignal,
  limit?: number,
): Promise<f.FileCatalogPage> =>
  request.get(endpoints.fileCatalog(), { params: { ...filter, cursor, limit }, signal });

export const getFiles = (params?: { limit?: number }): Promise<f.TFile[]> => {
  return request.get(
    endpoints.files(),
    params?.limit != null ? { params: { limit: params.limit } } : undefined,
  );
};

export const getFilesPage = async (
  params: f.FileListQueryParams = {},
  signal?: AbortSignal,
): Promise<f.FileListPage> => {
  const query: Record<string, string | number> = { paged: 'true' };
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '' && value !== false) {
      query[key] = value === true ? 'true' : value;
    }
  }
  const url = endpoints.files();
  const page = await request.get<f.FileListPage | f.TFile[]>(url, { params: query, signal });
  if (!Array.isArray(page)) {
    return page;
  }
  if (params.cursor) {
    throw new Error('The file server did not honor the paging cursor');
  }
  // Old replicas honor limit but ignore the paging and filter parameters.
  const files =
    page.length > 0 && params.limit != null ? await request.get<f.TFile[]>(url, { signal }) : page;
  return legacyFileListPage(files, params);
};

/**
 * Poll the lifecycle of an inline file preview. Returns the smallest
 * shape needed to drive the UI:
 *   - `status` always present (defaults to `'ready'` server-side for
 *     legacy records that pre-date the field).
 *   - `text` and `textFormat` only when `status === 'ready'` and text
 *     was extracted (preserves the HTML-or-null security contract).
 *   - `previewError` only when `status === 'failed'`.
 *
 * Called from `useFilePreview`; React Query's `refetchInterval`
 * polls while `status === 'pending'` and stops on terminal status.
 */
export const getFilePreview = (fileId: string): Promise<f.TFilePreview> => {
  return request.get(endpoints.filePreview(fileId));
};

/** Preview status for a file of a shared chat, opened by its link or its project. */
export const getSharedFilePreview = (
  shareId: string,
  fileId: string,
  projectId?: string,
): Promise<f.TFilePreview> => {
  return request.get(endpoints.sharedFilePreview(shareId, fileId, projectId));
};

export const getAgentFiles = (agentId: string): Promise<f.TFile[]> => {
  return request.get(endpoints.agentFiles(agentId));
};

export const getFileConfig = (): Promise<TFileConfig> => {
  return request.get(`${endpoints.files()}/config`);
};

export const uploadImage = (
  data: FormData,
  signal?: AbortSignal | null,
  sseEnabled = false,
): Promise<f.TFileUpload> => {
  const requestConfig = signal ? { signal } : undefined;
  if (sseEnabled) {
    return uploadEventStream(endpoints.images(), data, signal);
  }
  return request.postMultiPart(endpoints.images(), data, requestConfig);
};

export const uploadFile = (
  data: FormData,
  signal?: AbortSignal | null,
  sseEnabled = false,
): Promise<f.TFileUpload> => {
  const requestConfig = signal ? { signal } : undefined;
  if (sseEnabled) {
    return uploadEventStream(endpoints.files(), data, signal);
  }
  return request.postMultiPart(endpoints.files(), data, requestConfig);
};

/**
 * Marks uploaded files as used (owner-scoped TTL touch) so the upload-window
 * TTL cannot reap attachments held in a client-side queue during a long run.
 * Best-effort: callers fire-and-forget — send-time marking is the backstop.
 */
export const markFilesUsage = (body: f.TFilesUsageBody): Promise<f.TFilesUsageResponse> => {
  return request.post(endpoints.fileUsage(), body);
};

/* actions */

export function getActions(): Promise<ag.Action[]> {
  return request.get(
    endpoints.agents({
      path: 'actions',
    }),
  );
}

/**
 * Agents
 */

export const createAgent = ({ ...data }: ag.AgentCreateParams): Promise<ag.Agent> => {
  return request.post(endpoints.agents({}), data);
};

export const getAgentById = ({ agent_id }: { agent_id: string }): Promise<ag.Agent> => {
  return request.get(
    endpoints.agents({
      path: agent_id,
    }),
  );
};

export const getExpandedAgentById = ({ agent_id }: { agent_id: string }): Promise<ag.Agent> => {
  return request.get(
    endpoints.agents({
      path: `${agent_id}/expanded`,
    }),
  );
};

export const getAgentVersions = ({ agent_id }: { agent_id: string }): Promise<ag.Agent[]> => {
  return request.get(
    endpoints.agents({
      path: `${agent_id}/versions`,
    }),
  );
};

export const updateAgent = ({
  agent_id,
  data,
}: {
  agent_id: string;
  data: ag.AgentUpdateParams;
}): Promise<ag.Agent> => {
  return request.patch(
    endpoints.agents({
      path: agent_id,
    }),
    data,
  );
};

export const duplicateAgent = ({
  agent_id,
  timeZone = getUserTimezone(),
}: m.DuplicateAgentBody): Promise<{ agent: ag.Agent; actions: ag.Action[] }> => {
  return request.post(
    endpoints.agents({
      path: `${agent_id}/duplicate`,
    }),
    { timeZone },
  );
};

export const deleteAgent = ({ agent_id }: m.DeleteAgentBody): Promise<void> => {
  return request.delete(
    endpoints.agents({
      path: agent_id,
    }),
  );
};

export const getModelSpecHandoffs = (): Promise<ag.ModelSpecHandoffTarget[]> =>
  request.get(endpoints.agents({ path: 'handoff-targets' }));

export const getA2AAgent = (id: string): Promise<ag.A2AAgentSummary> =>
  request.get(endpoints.agents({ path: `a2a/${encodeURIComponent(id)}` }));

/** With `tool`, also what one asks for that the agent does not have yet. */
export const getAgentSecrets = (agentId: string, tool?: string): Promise<ag.AgentSecretsResponse> =>
  request.get(endpoints.agentSecrets(agentId), { params: { tool } });

export const createAgentSecret = ({
  agentId,
  ...secret
}: ag.SaveAgentSecretRequest): Promise<ag.AgentSecret> =>
  request.post(endpoints.agentSecrets(agentId), secret).catch(failSecretRequest);

export const updateAgentSecret = ({
  agentId,
  name,
  ...secret
}: ag.SaveAgentSecretRequest): Promise<ag.AgentSecret> =>
  request.put(endpoints.agentSecrets(agentId, name), secret).catch(failSecretRequest);

export const deleteAgentSecret = ({ agentId, name }: ag.AgentSecretRequest): Promise<void> =>
  request.delete(endpoints.agentSecrets(agentId, name));

export const getOwnAgentSecrets = (agentId?: string): Promise<ag.OwnAgentSecretsResponse> =>
  request.get(endpoints.ownAgentSecrets(agentId));

export const saveOwnAgentSecret = ({
  agentId,
  name,
  ...secret
}: ag.SaveOwnAgentSecretRequest): Promise<ag.OwnAgentSecret> =>
  request.put(endpoints.ownAgentSecrets(agentId, name), secret).catch(failSecretRequest);

export const deleteOwnAgentSecret = ({ agentId, name }: ag.AgentSecretRequest): Promise<void> =>
  request.delete(endpoints.ownAgentSecrets(agentId, name));

export const listAgents = (params: ag.AgentListParams): Promise<ag.AgentListResponse> => {
  return request.get(
    endpoints.agents({
      options: params,
    }),
  );
};

export const revertAgentVersion = ({
  agent_id,
  version_index,
}: {
  agent_id: string;
  version_index: number;
}): Promise<ag.Agent> => request.post(endpoints.revertAgentVersion(agent_id), { version_index });

/* Marketplace */

/**
 * Get agent categories with counts for marketplace tabs
 */
export const getAgentCategories = (): Promise<t.TMarketplaceCategory[]> => {
  return request.get(endpoints.agents({ path: 'categories' }));
};

export const getTarsDomains = (): Promise<t.TTarsDomainsResponse> => {
  return request.get(endpoints.tarsDomains());
};

/** Puts a browser-side brain-list export on the pwc_tars audit trail. */
export const recordTarsDomainExport = (
  count: number,
  pageUrl: string,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsDomainsExportLog(), { count, page_url: pageUrl });
};

export const getTarsDomainPrepareData = (): Promise<t.TTarsDomainPrepareData> => {
  return request.get(endpoints.tarsDomainPrepareData());
};

export const createTarsDomain = (data: t.TTarsDomainInput): Promise<{ domain: t.TTarsDomain }> => {
  return request.post(endpoints.tarsDomains(), data);
};

export const updateTarsDomain = (
  id: string | number,
  data: t.TTarsDomainInput,
): Promise<{ domain: t.TTarsDomain }> => {
  return request.put(endpoints.tarsDomain(id), data);
};

export const deleteTarsDomain = (id: string | number): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsDomain(id));
};

export const getTarsPluginTools = (): Promise<t.TTarsPluginToolsResponse> => {
  return request.get(endpoints.tarsPluginTools());
};

export const reloadTarsPluginTools = (): Promise<t.TTarsPluginToolsResponse> => {
  return request.post(endpoints.tarsPluginToolsReload(), {});
};

export const getTarsDatabases = (): Promise<t.TTarsDatabasesResponse> => {
  return request.get(endpoints.tarsDatabases());
};

export const createTarsDatabase = (
  data: t.TTarsDatabaseInput,
): Promise<{ database: t.TTarsDatasetDatabase | null }> => {
  return request.post(endpoints.tarsDatabases(), data);
};

export const uploadTarsSqliteDatabase = (
  data: FormData,
): Promise<{ database: t.TTarsDatasetDatabase | null }> => {
  return request.postMultiPart(endpoints.tarsDatabaseSqlite(), data);
};

export const updateTarsDatabase = (
  id: string,
  data: t.TTarsDatabaseInput,
): Promise<{ database: t.TTarsDatasetDatabase | null }> => {
  return request.put(endpoints.tarsDatabase(id), data);
};

export const deleteTarsDatabase = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsDatabase(id));
};

export const testTarsDatabaseConnection = (
  data: t.TTarsDatabaseInput & { databaseId?: string },
): Promise<t.TTarsDatabaseConnectionTest> => {
  return request.post(endpoints.tarsDatabaseTest(), data);
};

export const getTarsFileSystems = (): Promise<t.TTarsFileSystemsResponse> => {
  return request.get(endpoints.tarsFileSystems());
};

export const createTarsFileSystem = (
  data: t.TTarsFileSystemInput,
): Promise<{ fileSystem: t.TTarsFileSystemSource | null }> => {
  return request.post(endpoints.tarsFileSystems(), data);
};

export const updateTarsFileSystem = (
  id: string,
  data: t.TTarsFileSystemInput,
): Promise<{ fileSystem: t.TTarsFileSystemSource | null }> => {
  return request.put(endpoints.tarsFileSystem(id), data);
};

export const deleteTarsFileSystem = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsFileSystem(id));
};

export const testTarsFileSystemConnection = (
  data: t.TTarsFileSystemTestInput,
): Promise<t.TTarsFileSystemConnectionTest> => {
  return request.post(endpoints.tarsFileSystemTest(), data);
};

export const getTarsWebsites = (): Promise<t.TTarsWebsitesResponse> => {
  return request.get(endpoints.tarsWebsites());
};

export const createTarsWebsiteSource = (
  data: t.TTarsWebsiteSourceInput,
): Promise<{ website: t.TTarsDatasetWebsite | null }> => {
  return request.post(endpoints.tarsWebsites(), data);
};

export const updateTarsWebsiteSource = (
  id: string,
  data: t.TTarsWebsiteSourceUpdate,
): Promise<{ website: t.TTarsDatasetWebsite | null; kbIdsToImport: string[] }> => {
  return request.put(endpoints.tarsWebsite(id), data);
};

export const deleteTarsWebsiteSource = (
  id: string,
  knowledgeBaseId?: string | null,
): Promise<{ success: boolean }> => {
  const query =
    knowledgeBaseId != null && knowledgeBaseId !== ''
      ? `?knowledgeBaseId=${encodeURIComponent(knowledgeBaseId)}`
      : '';
  return request.delete(`${endpoints.tarsWebsite(id)}${query}`);
};

export const getTarsSystemSettings = (): Promise<t.TTarsSystemSettings> => {
  return request.get(endpoints.tarsSystemSettings());
};

/** Public: read before authentication so the login page can prompt for a licence file. */
export const getTarsLicenseStatus = (): Promise<t.TTarsSystemSettings> => {
  return request.get(endpoints.tarsLicenseStatus());
};

export const uploadTarsSystemLogo = (data: FormData): Promise<{ success: boolean }> => {
  return request.postMultiPart(endpoints.tarsSystemLogo(), data);
};

export const removeTarsSystemLogo = (): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsSystemLogo());
};

export const importTarsLicense = (data: FormData): Promise<t.TTarsSystemSettings> => {
  return request.postMultiPart(endpoints.tarsSystemLicense(), data);
};

export const getTarsSsoConfigs = (): Promise<t.TTarsSsoConfigsResponse> => {
  return request.get(endpoints.tarsSsoConfigs());
};

export const createTarsSsoConfig = (
  data: t.TTarsLdapConfigInput,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsSsoConfigs(), data);
};

export const updateTarsSsoConfig = (
  id: string,
  data: t.TTarsLdapConfigInput,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsSsoConfig(id), data);
};

export const deleteTarsSsoConfig = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsSsoConfig(id));
};

export const testTarsSsoConnection = (
  data: { config_id?: string } & t.TTarsLdapConfigInput,
): Promise<{ message: string }> => {
  return request.post(endpoints.tarsSsoTest(), data);
};

export const getTarsLdapTree = (
  data: { config_id?: string } & t.TTarsLdapConfigInput,
): Promise<t.TTarsLdapTreeResponse> => {
  return request.post(endpoints.tarsSsoTree(), data);
};

export const getTarsSsoWhitelist = (
  data: { whitelist_users: string } & t.TTarsLdapConfigInput,
): Promise<t.TTarsWhitelistResponse> => {
  return request.post(endpoints.tarsSsoWhitelist(), data);
};

export const getTarsSsoWhitelistAccounts = (data: {
  config_id: string;
  users: string[];
}): Promise<t.TTarsWhitelistAccountsResponse> => {
  return request.post(endpoints.tarsSsoWhitelistAccounts(), data);
};

export const provisionTarsAdAccounts = (
  id: string,
  data: t.TTarsProvisionInput,
): Promise<t.TTarsProvisionResponse> => {
  return request.post(endpoints.tarsSsoProvision(id), data);
};

export const importTarsAdData = (
  id: string,
  enableUsers: boolean,
): Promise<{ message: string }> => {
  return request.post(endpoints.tarsSsoImport(id), { enableUsers });
};

export const deleteTarsAdData = (id: string): Promise<{ message: string }> => {
  return request.delete(endpoints.tarsSsoImport(id));
};

export const getTarsAdSyncSummary = (id: string): Promise<t.TTarsAdSyncSummary> => {
  return request.get(endpoints.tarsSsoSummary(id));
};

export const getTarsSyncSchedule = (id: string): Promise<t.TTarsSyncScheduleResponse> => {
  return request.get(endpoints.tarsSsoSchedule(id));
};

export const saveTarsSyncSchedule = (
  id: string,
  data: t.TTarsSyncScheduleInput,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsSsoSchedule(id), data);
};

export const deleteTarsSyncSchedule = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsSsoSchedule(id));
};

/** Multi-value filters travel as repeated params; the route re-joins them. */
const tarsActionLogParams = (query: t.TTarsActionLogQuery): string => {
  const params = new URLSearchParams();
  const append = (key: string, values?: string[]) => {
    if (values != null && values.length > 0) {
      params.set(key, values.join(','));
    }
  };
  if (query.start_date != null && query.start_date !== '') {
    params.set('start_date', query.start_date);
  }
  if (query.end_date != null && query.end_date !== '') {
    params.set('end_date', query.end_date);
  }
  append('user_ids', query.user_ids);
  append('action_types', query.action_types);
  append('modules', query.modules);
  if (query.keyword != null && query.keyword !== '') {
    params.set('keyword', query.keyword);
  }
  params.set('page', String(query.page ?? 1));
  params.set('page_size', String(query.page_size ?? 20));
  return params.toString();
};

export const getTarsOperationLogOptions = (): Promise<t.TTarsActionLogOptionsResponse> => {
  return request.get(endpoints.tarsOperationLogOptions());
};

export const getTarsOperationLogs = (
  query: t.TTarsActionLogQuery,
): Promise<t.TTarsActionLogPage> => {
  return request.get(`${endpoints.tarsOperationLogs()}?${tarsActionLogParams(query)}`);
};

export const getTarsOperationLogDetail = (logId: string): Promise<{ log: t.TTarsActionLog }> => {
  return request.get(endpoints.tarsOperationLogDetail(logId));
};

export const getTarsOperationLogsByUser = (
  userId: string,
  window: { start_date?: string; end_date?: string },
): Promise<{ logs: t.TTarsActionLog[] }> => {
  const params = new URLSearchParams();
  if (window.start_date != null && window.start_date !== '') {
    params.set('start_date', window.start_date);
  }
  if (window.end_date != null && window.end_date !== '') {
    params.set('end_date', window.end_date);
  }
  const qs = params.toString();
  const url = endpoints.tarsOperationLogsByUser(userId);
  return request.get(qs === '' ? url : `${url}?${qs}`);
};

export const getTarsAuditOptions = (): Promise<t.TTarsAuditOptionsResponse> => {
  return request.get(endpoints.tarsAuditMessageOptions());
};

export const getTarsAuditReport = (query: t.TTarsAuditQuery): Promise<t.TTarsAuditReport> => {
  return request.post(endpoints.tarsAuditMessages(), query);
};

export const getTarsAuditMessageTrace = (messageId: string): Promise<t.TTarsMessageTrace> => {
  return request.get(endpoints.tarsAuditMessageTrace(messageId));
};

/** Copies the messages an audited turn followed into a new conversation of the caller's own. */
export const createTarsReplayConversation = (
  input: t.TTarsReplayInput,
): Promise<t.TTarsReplayConversation> => {
  return request.post(endpoints.tarsAuditReplay(), input);
};

/** What is left of the conversation an audited turn followed. */
export const getTarsReplaySource = (messageId: string): Promise<t.TTarsReplaySource> => {
  return request.get(endpoints.tarsAuditReplaySource(messageId));
};

/** A file the audited message's trace names, for an auditor to open. */
export const downloadTarsAuditMemoryDocument = (
  documentId: string,
  messageId: string,
): Promise<Blob> => {
  return request.get(endpoints.tarsAuditMemoryDocument(documentId, messageId), {
    responseType: 'blob',
  });
};

/** Admin: one month of provider spend, straight from the provider's admin API. */
export const getTarsProviderUsage = (query: t.TTarsUsageQuery): Promise<t.TTarsProviderUsage> => {
  const params = new URLSearchParams({ month: query.month });
  if (query.budget != null) {
    params.set('budget', String(query.budget));
  }
  return request.get(`${endpoints.tarsProviderUsage(query.provider)}?${params.toString()}`);
};

const tarsTokenQuery = (filters: Record<string, string | boolean | undefined>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value != null && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs === '' ? '' : `?${qs}`;
};

export const getTarsTokenPrepareData = (): Promise<t.TTarsTokenPrepareData> => {
  return request.get(endpoints.tarsTokenPrepareData());
};

export const searchTarsTokenUsers = (keyword: string): Promise<t.TTarsTokenUsersResponse> => {
  return request.get(`${endpoints.tarsTokenUsers()}?q=${encodeURIComponent(keyword)}`);
};

export const getTarsTokenConfigs = (
  filters: t.TTarsTokenConfigFilters = {},
): Promise<t.TTarsTokenConfigsResponse> => {
  return request.get(`${endpoints.tarsTokenConfigs()}${tarsTokenQuery(filters)}`);
};

export const createTarsTokenConfig = (
  data: t.TTarsTokenConfigInput,
): Promise<{ config: t.TTarsTokenConfig }> => {
  return request.post(endpoints.tarsTokenConfigs(), data);
};

export const updateTarsTokenConfig = (
  id: string,
  data: t.TTarsTokenConfigInput,
): Promise<{ config: t.TTarsTokenConfig }> => {
  return request.put(endpoints.tarsTokenConfig(id), data);
};

export const deleteTarsTokenConfig = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsTokenConfig(id));
};

export const getTarsTokenQuotas = (
  filters: t.TTarsTokenQuotaFilters = {},
): Promise<t.TTarsTokenQuotasResponse> => {
  return request.get(`${endpoints.tarsTokenQuotas()}${tarsTokenQuery(filters)}`);
};

export const createTarsTokenQuota = (
  data: t.TTarsTokenQuotaInput,
): Promise<{ quota: t.TTarsTokenUserQuota }> => {
  return request.post(endpoints.tarsTokenQuotas(), data);
};

export const updateTarsTokenQuota = (
  id: string,
  data: t.TTarsTokenQuotaInput,
): Promise<{ quota: t.TTarsTokenUserQuota }> => {
  return request.put(endpoints.tarsTokenQuota(id), data);
};

export function batchSetTarsTokenQuotas(
  data: t.TTarsTokenQuotaBatchInput,
): Promise<t.TTarsTokenQuotaBatchResult> {
  return request.put(endpoints.tarsTokenQuotasBatch(), data);
}

export function batchDeleteTarsTokenQuotas(
  data: t.TTarsTokenQuotaBatchDeleteInput,
): Promise<t.TTarsTokenQuotaBatchDeleteResult> {
  return request.post(endpoints.tarsTokenQuotasBatchDelete(), data);
}

export function getTarsMyTokenQuotas(): Promise<t.TTarsMyTokenQuotasResponse> {
  return request.get(endpoints.tarsMyTokenQuotas());
}

export const deleteTarsTokenQuota = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsTokenQuota(id));
};

/** Admin: group totals plus the brain and model splits for one period. */
export const getTarsTokenReportOverview = (
  range: t.TTarsTokenReportRange & { user_group_ids?: string[] },
): Promise<t.TTarsTokenReportOverview> => {
  return request.post(endpoints.tarsTokenReportOverview(), range);
};

export const getTarsTokenReportMembers = (
  query: t.TTarsTokenReportMembersQuery,
): Promise<t.TTarsTokenReportMembersResponse> => {
  return request.post(endpoints.tarsTokenReportMembers(), query);
};

export const getTarsTokenReportUser = (
  query: t.TTarsTokenReportUserQuery,
): Promise<t.TTarsTokenReportUserResponse> => {
  return request.post(endpoints.tarsTokenReportUser(), query);
};

export const getTarsTokenReportProviders = (
  query: t.TTarsTokenReportProvidersQuery,
): Promise<t.TTarsTokenReportProvidersResponse> => {
  return request.post(endpoints.tarsTokenReportProviders(), query);
};

export const getTarsTokenReportExport = (
  range: t.TTarsTokenReportRange,
): Promise<t.TTarsTokenReportExport> => {
  return request.post(endpoints.tarsTokenReportExport(), range);
};

/** Admin: embedding token usage per group for one period. */
export const getTarsEmbeddingUsageSummary = (
  query: t.TTarsEmbeddingUsageQuery,
): Promise<t.TTarsEmbeddingUsageSummary> => {
  const { split_by, user_group_ids, user_id, ...rest } = query;
  return request.get(
    endpoints.tarsEmbeddingUsageSummary({
      ...rest,
      ...(split_by != null ? { split_by } : {}),
      ...(user_group_ids?.length ? { user_group_ids: user_group_ids.join(',') } : {}),
      ...(user_id ? { user_id } : {}),
    }),
  );
};

/** Admin: the embedding usage one chat message spent. */
export const getTarsMessageEmbeddingUsage = (
  messageId: string,
): Promise<t.TTarsMessageEmbeddingUsage> => {
  return request.get(endpoints.tarsMessageEmbeddingUsage(messageId));
};

export const getTarsTokenSystemDefaults = (): Promise<t.TTarsTokenDefaultsResponse> => {
  return request.get(endpoints.tarsTokenSystemDefaults());
};

export const updateTarsTokenSystemDefault = (
  data: t.TTarsTokenSystemDefaultInput,
): Promise<{ config: t.TTarsTokenConfig }> => {
  return request.put(endpoints.tarsTokenSystemDefaults(), data);
};

export const getTarsTickets = (): Promise<t.TTarsTicketsResponse> => {
  return request.get(endpoints.tarsTickets());
};

export const getTarsTicketOptions = (): Promise<t.TTarsTicketOptionsResponse> => {
  return request.get(endpoints.tarsTicketOptions());
};

export const getTarsTicket = (id: string): Promise<t.TTarsTicketResponse> => {
  return request.get(endpoints.tarsTicket(id));
};

export const createTarsTicket = (data: FormData): Promise<{ ticket: t.TTarsTicket }> => {
  return request.postMultiPart(endpoints.tarsTickets(), data);
};

export const updateTarsTicket = (
  id: string,
  data: FormData,
): Promise<{ ticket: t.TTarsTicket }> => {
  return request.putMultiPart(endpoints.tarsTicket(id), data);
};

export const createTarsTicketComment = (
  id: string,
  body: string,
): Promise<{ id: string | null }> => {
  return request.post(endpoints.tarsTicketComments(id), { body });
};

export const getTarsReleaseNotes = (): Promise<t.TTarsReleaseNotesResponse> => {
  return request.get(endpoints.tarsReleaseNotes());
};

/**
 * A one-time ticket the Workflow iframe trades for a Langflow session: on the user's own account,
 * or — for a pwc_tars admin passing `actAs` — on the system account or another user's workspace.
 */
export const createTarsWorkflowTicket = (
  actAs?: t.TTarsWorkflowActAs,
): Promise<t.TTarsWorkflowTicket> => {
  return request.post(endpoints.tarsWorkflowTicket(), actAs ? { actAs } : {});
};

/** A one-time code that signs the caller in to the TARS-LLM (LiteLLM) Admin UI, as its callback address. */
export const authorizeTarsLiteLLM = (
  body: t.TTarsLiteLLMAuthorizeRequest,
): Promise<t.TTarsLiteLLMAuthorizeResponse> => {
  return request.post(endpoints.tarsLiteLLMAuthorize(), body);
};

/** Admin: the workspaces they can switch into (everyone who has entered Workflow but them). */
export const getTarsWorkflowAccounts = (): Promise<t.TTarsWorkflowAccountsResponse> => {
  return request.get(endpoints.tarsWorkflowAccounts());
};

/** Who a Workflow project is shared with; for its creator, a shared owner or an admin. */
export const getTarsWorkflowShares = (
  projectId: string,
): Promise<t.TTarsWorkflowSharesResponse> => {
  return request.get(endpoints.tarsWorkflowProjectShares(projectId));
};

/** Replaces a Workflow project's whole share list. */
export const saveTarsWorkflowShares = (
  projectId: string,
  body: t.TTarsWorkflowSharesSaveRequest,
): Promise<t.TTarsWorkflowSharesResponse> => {
  return request.put(endpoints.tarsWorkflowProjectShares(projectId), body);
};

export const getTarsRoles = (): Promise<t.TTarsRolePrepareData> => {
  return request.get(endpoints.tarsRoles());
};

/** Puts a browser-side role-list export on the pwc_tars audit trail. */
export const recordTarsRoleExport = (
  count: number,
  pageUrl: string,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsRolesExportLog(), { count, page_url: pageUrl });
};

export const createTarsRole = (data: t.TTarsRoleInput): Promise<{ role: t.TTarsRoleDetail }> => {
  return request.post(endpoints.tarsRoles(), data);
};

export const updateTarsRole = (
  id: string | number,
  data: t.TTarsRoleInput,
): Promise<{ role: t.TTarsRoleDetail }> => {
  return request.put(endpoints.tarsRole(id), data);
};

export const deleteTarsRole = (id: string | number): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsRole(id));
};

export const getTarsUserGroups = (): Promise<t.TTarsGroupPrepareData> => {
  return request.get(endpoints.tarsUserGroups());
};

/** Puts a browser-side group-list export on the pwc_tars audit trail. */
export const recordTarsGroupExport = (
  count: number,
  pageUrl: string,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsUserGroupsExportLog(), { count, page_url: pageUrl });
};

export const createTarsUserGroup = (
  data: t.TTarsUserGroupInput,
): Promise<{ group: t.TTarsUserGroupWithMembers }> => {
  return request.post(endpoints.tarsUserGroups(), data);
};

export const updateTarsUserGroup = (
  id: string,
  data: t.TTarsUserGroupInput,
): Promise<{ group: t.TTarsUserGroupWithMembers }> => {
  return request.put(endpoints.tarsUserGroup(id), data);
};

export const deleteTarsUserGroup = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsUserGroup(id));
};

export const addTarsUserGroupMembers = (
  id: string,
  userIds: string[],
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsUserGroupMembers(id), { userIds });
};

export const removeTarsUserGroupMember = (
  id: string,
  userId: string,
): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsUserGroupMember(id, userId));
};

export const getTarsUsers = (): Promise<t.TTarsUsersResponse> => {
  return request.get(endpoints.tarsUsers());
};

export const sendTarsHeartbeat = (): Promise<void> => {
  return request.post(endpoints.tarsUsersHeartbeat());
};

export const getTarsUserPrepareData = (): Promise<t.TTarsUserPrepareData> => {
  return request.get(endpoints.tarsUserPrepareData());
};

export const createTarsUser = (data: t.TTarsUserInput): Promise<{ user: t.TTarsUser }> => {
  return request.post(endpoints.tarsUsers(), data);
};

export const updateTarsUser = (
  id: string,
  data: t.TTarsUserUpdate,
): Promise<{ user: t.TTarsUser }> => {
  return request.put(endpoints.tarsUser(id), data);
};

export const deleteTarsUser = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsUser(id));
};

export const bulkUpdateTarsUsers = (
  data: t.TTarsBulkUserUpdatePayload,
): Promise<t.TTarsUsersResponse> => {
  return request.put(endpoints.tarsUsersBulk(), data);
};

export const bulkDeleteTarsUsers = (
  ids: string[],
): Promise<{ success: boolean; deletedCount: number }> => {
  return request.post(endpoints.tarsUsersBulkDelete(), { ids });
};

export const resetTarsUserPassword = (
  id: string,
  password: string,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsUserResetPassword(id), { password });
};

export const unlockTarsUserLogin = (id: string): Promise<{ user: t.TTarsUser }> => {
  return request.post(endpoints.tarsUserUnlockLogin(id));
};

export const importTarsUsers = (data: FormData): Promise<t.TTarsUserImportResult> => {
  return request.postMultiPart(endpoints.tarsUsersImport(), data);
};

export const downloadTarsUserImportTemplate = (): Promise<ArrayBuffer> => {
  return request.get(endpoints.tarsUsersImportTemplate(), { responseType: 'arraybuffer' });
};

/** Puts a browser-side account-list export on the pwc_tars audit trail. */
export const recordTarsUserExport = (
  count: number,
  pageUrl: string,
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsUsersExportLog(), { count, page_url: pageUrl });
};

export const getTarsKnowledgeBases = (): Promise<t.TTarsKnowledgeBasesResponse> => {
  return request.get(endpoints.tarsKnowledgeBases());
};

export const getTarsKnowledgeBaseModels = (): Promise<t.TTarsModelOptions> => {
  return request.get(endpoints.tarsKnowledgeBaseModels());
};

export const createTarsKnowledgeBase = (
  data: t.TTarsKnowledgeBaseInput,
): Promise<{ knowledgeBase: t.TTarsKnowledgeBase }> => {
  return request.post(endpoints.tarsKnowledgeBases(), data);
};

export const updateTarsKnowledgeBase = (
  id: string,
  data: t.TTarsKnowledgeBaseUpdate,
): Promise<{ knowledgeBase: t.TTarsKnowledgeBase }> => {
  return request.put(endpoints.tarsKnowledgeBase(id), data);
};

export const deleteTarsKnowledgeBase = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsKnowledgeBase(id));
};

export const getTarsKnowledgeBaseDatasets = (id: string): Promise<t.TTarsKnowledgeBaseDatasets> => {
  return request.get(endpoints.tarsKnowledgeBaseDatasets(id));
};

export const importTarsWebsiteDataset = (
  id: string,
  data: t.TTarsWebsiteImportInput,
): Promise<{ website: t.TTarsDatasetWebsite | null }> => {
  return request.post(endpoints.tarsKnowledgeBaseWebsites(id), data);
};

export const updateTarsWebsiteDataset = (
  id: string,
  websiteId: string,
  data: { name: string; description?: string },
): Promise<{ website: t.TTarsDatasetWebsite | null }> => {
  return request.put(endpoints.tarsKnowledgeBaseWebsite(id, websiteId), data);
};

export const deleteTarsWebsiteDataset = (
  id: string,
  websiteId: string,
): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsKnowledgeBaseWebsite(id, websiteId));
};

export const getTarsSchedules = (
  knowledgeBaseId?: string,
): Promise<{ schedules: t.TTarsSchedule[] }> => {
  return request.get(endpoints.tarsSchedules(knowledgeBaseId));
};

export const getTarsScheduleLimit = (
  params: t.TTarsScheduleLimitParams,
): Promise<t.TTarsScheduleLimit> => {
  return request.get(endpoints.tarsScheduleLimit(params));
};

export const createTarsSchedule = (
  data: t.TTarsScheduleInput,
): Promise<{ schedule: t.TTarsSchedule | null }> => {
  return request.post(endpoints.tarsSchedules(), data);
};

export const updateTarsSchedule = (
  id: string,
  data: t.TTarsScheduleUpdate,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsSchedule(id), data);
};

export const deleteTarsSchedule = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsSchedule(id));
};

export const runTarsSchedule = (id: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsScheduleAction(id, 'run'), {});
};

export const stopTarsSchedule = (id: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsScheduleAction(id, 'stop'), {});
};

export const restartTarsSchedule = (id: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsScheduleAction(id, 'restart'), {});
};

export const updateTarsScheduleSyncAll = (
  id: string,
  isSyncAll: boolean,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsScheduleSyncAll(id), { isSyncAll });
};

export const getTarsWebsiteChunks = (
  id: string,
  websiteId: string,
): Promise<t.TTarsWebsiteChunkPage> => {
  return request.get(endpoints.tarsKnowledgeBaseWebsiteChunks(id, websiteId));
};

export const getTarsDatabaseTables = (
  id: string,
  databaseId: string,
): Promise<t.TTarsDatabaseTables> => {
  return request.get(endpoints.tarsKnowledgeBaseDatabaseTables(id, databaseId));
};

export const bindTarsDatabase = (
  id: string,
  databaseId: string,
  tables: string[],
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsKnowledgeBaseDatabase(id, databaseId), { tables });
};

export const unbindTarsDatabase = (
  id: string,
  databaseId: string,
): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsKnowledgeBaseDatabase(id, databaseId));
};

export const getTarsDatabasePrompt = (
  id: string,
  databaseId: string,
): Promise<t.TTarsDatabasePrompt> => {
  return request.get(endpoints.tarsKnowledgeBaseDatabasePrompt(id, databaseId));
};

export const updateTarsDatabasePrompt = (
  id: string,
  databaseId: string,
  data: { bindingId: string; tableInfo: string },
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsKnowledgeBaseDatabasePrompt(id, databaseId), data);
};

export const getTarsFileSystemSources = (
  id: string,
): Promise<{ sources: t.TTarsFileSystemSource[] }> => {
  return request.get(endpoints.tarsKnowledgeBaseFileSystems(id));
};

export const getTarsFileSystemFiles = (
  id: string,
  fsId: string,
  filter?: t.TTarsFileListingFilter,
): Promise<t.TTarsFileSystemFileListing> => {
  return request.get(endpoints.tarsKnowledgeBaseFileSystemFiles(id, fsId, filter));
};

export const getTarsFileSystemFolder = (
  id: string,
  fsId: string,
  folder?: string,
): Promise<t.TTarsFileSystemFolder> => {
  return request.get(endpoints.tarsKnowledgeBaseFileSystemFolder(id, fsId, folder));
};

export const importTarsFileSystemDataset = (
  id: string,
  fsId: string,
  data: t.TTarsFileSystemImportInput,
): Promise<t.TTarsFileSystemImportResult> => {
  return request.post(endpoints.tarsKnowledgeBaseFileSystem(id, fsId), data);
};

export const refreshTarsFileSystemDataset = (
  id: string,
  fsId: string,
  data: t.TTarsFileSystemSyncInput,
): Promise<t.TTarsFileSystemSyncResult> => {
  return request.post(endpoints.tarsKnowledgeBaseFileSystemRefresh(id, fsId), data);
};

export const rebuildTarsFileSystemDataset = (
  id: string,
  fsId: string,
  data: { associationId?: string; chunkSize?: number; overlap?: number },
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsKnowledgeBaseFileSystemRebuild(id, fsId), data);
};

export const reprocessTarsFileSystemDataset = (
  id: string,
  fsId: string,
  data: { associationId?: string } = {},
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsKnowledgeBaseFileSystemReprocess(id, fsId), data);
};

export const cancelTarsFileSystemImport = (
  id: string,
  fsId: string,
  data: { associationId: string },
): Promise<{ success: boolean }> => {
  return request.post(endpoints.tarsKnowledgeBaseFileSystemCancel(id, fsId), data);
};

export const unlinkTarsFileSystemDataset = (
  id: string,
  fsId: string,
  params: { associationId?: string } = {},
): Promise<{ success: boolean }> => {
  const suffix =
    params.associationId != null && params.associationId !== ''
      ? `?associationId=${encodeURIComponent(params.associationId)}`
      : '';
  return request.delete(`${endpoints.tarsKnowledgeBaseFileSystem(id, fsId)}${suffix}`);
};

export const batchDeleteTarsDatasets = (
  id: string,
  data: t.TTarsDatasetBatchDelete,
): Promise<{ accepted: number }> => {
  return request.post(endpoints.tarsKnowledgeBaseDatasetsBatchDelete(id), data);
};

export const setTarsDatasetLevel = (
  id: string,
  data: t.TTarsDatasetLevelInput,
): Promise<{ result: t.TTarsDatasetLevelResult }> => {
  return request.post(endpoints.tarsKnowledgeBaseDatasetsLevel(id), data);
};

export const getTarsKnowledgeBaseSecurity = (
  id: string,
): Promise<t.TTarsDataSecurityAssignmentsResponse> => {
  return request.get(endpoints.tarsKnowledgeBaseSecurity(id));
};

export const saveTarsKnowledgeBaseSecurity = (
  id: string,
  levelId: string,
  data: t.TTarsDataSecurityAssignmentSavePayload,
): Promise<{ result: t.TTarsDataSecurityAssignmentSaveResult }> => {
  return request.put(endpoints.tarsKnowledgeBaseSecurityLevel(id, levelId), data);
};

export const getTarsChatKnowledgeBases = (): Promise<t.TTarsChatKnowledgeBasesResponse> => {
  return request.get(endpoints.tarsChatKnowledgeBases());
};

export const getTarsKnowledgeBaseChatPermissions = (
  id: string,
): Promise<t.TTarsKnowledgeBaseChatAssigneesResponse> => {
  return request.get(endpoints.tarsKnowledgeBaseChatPermissions(id));
};

export const saveTarsKnowledgeBaseChatPermissions = (
  id: string,
  data: t.TTarsKnowledgeBaseChatSavePayload,
): Promise<{ result: t.TTarsKnowledgeBaseChatSaveResult }> => {
  return request.put(endpoints.tarsKnowledgeBaseChatPermissions(id), data);
};

export const getTarsKnowledgeBaseDownloadPermissions = (
  id: string,
): Promise<t.TTarsDownloadSettingsResponse> => {
  return request.get(endpoints.tarsKnowledgeBaseDownloadPermissions(id));
};

export const saveTarsKnowledgeBaseDownloadPermissions = (
  id: string,
  data: t.TTarsDownloadSavePayload,
): Promise<{ result: t.TTarsDownloadSaveResult }> => {
  return request.put(endpoints.tarsKnowledgeBaseDownloadPermissions(id), data);
};

/** Which of an answer's cited-file links the signed-in user may download now. */
export const getTarsSourceAccess = (links: string[]): Promise<t.TTarsSourceAccessResponse> => {
  return request.post(endpoints.tarsSourceAccess(), { links });
};

/** One cited file, fetched as the signed-in user; `link` is the relay link the answer carries. */
export const getTarsSourceFile = (link: string): Promise<AxiosResponse<Blob>> => {
  return request.getResponse(`${endpoints.apiBaseUrl()}${link}`, {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const getTarsKnowledgeBaseModelBindings = (
  id: string,
): Promise<t.TTarsKnowledgeBaseModelBindings> => {
  return request.get(endpoints.tarsKnowledgeBaseModelBindings(id));
};

export const updateTarsKnowledgeBaseModelBindings = (
  id: string,
  data: t.TTarsKnowledgeBaseModelUpdate,
): Promise<{ knowledgeBase: t.TTarsKnowledgeBase }> => {
  return request.put(endpoints.tarsKnowledgeBaseModelBindings(id), data);
};

export const uploadTarsKnowledgeBase = (data: FormData): Promise<Record<string, unknown>> => {
  return request.postMultiPart(endpoints.tarsKnowledgeBaseUpload(), data);
};

export const getTarsKnowledgeBaseDocuments = (id: string): Promise<t.TTarsDocumentsResponse> => {
  return request.get(endpoints.tarsKnowledgeBaseDocuments(id));
};

export const uploadTarsKnowledgeBaseDocuments = (
  id: string,
  data: FormData,
): Promise<Record<string, unknown>> => {
  return request.postMultiPart(endpoints.tarsKnowledgeBaseDocuments(id), data);
};

export const renameTarsKnowledgeBaseDocument = (
  id: string,
  docId: string,
  newFilename: string,
): Promise<{ document: t.TTarsDocument }> => {
  return request.put(endpoints.tarsKnowledgeBaseDocumentRename(id, docId), { newFilename });
};

export const deleteTarsKnowledgeBaseDocument = (
  id: string,
  docId: string,
): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsKnowledgeBaseDocument(id, docId));
};

export const reprocessTarsKnowledgeBaseDocument = (
  id: string,
  docId: string,
  data: t.TTarsDocumentReprocess,
): Promise<Record<string, unknown>> => {
  return request.post(endpoints.tarsKnowledgeBaseDocumentReprocess(id, docId), data);
};

export const retryTarsStuckDocuments = (id: string): Promise<t.TTarsRetryStuckDocumentsResult> => {
  return request.post(endpoints.tarsKnowledgeBaseDocumentsRetryStuck(id));
};

export const retryTarsStuckDocument = (
  id: string,
  docId: string,
): Promise<t.TTarsRetryStuckDocumentsResult> => {
  return request.post(endpoints.tarsKnowledgeBaseDocumentRetryStuck(id, docId));
};

export const getTarsDocumentChunks = (docId: string): Promise<t.TTarsChunksResponse> => {
  return request.get(endpoints.tarsDocumentChunks(docId));
};

export const updateTarsChunk = (
  docId: string,
  chunkId: string,
  data: { content: string },
): Promise<{ chunk: t.TTarsChunk }> => {
  return request.put(endpoints.tarsDocumentChunk(docId, chunkId), data);
};

export const setTarsChunkEnabled = (
  docId: string,
  chunkId: string,
  enabled: boolean,
): Promise<{ chunk: t.TTarsChunk }> => {
  return request.put(endpoints.tarsDocumentChunkEnabled(docId, chunkId), { enabled });
};

export const deleteTarsChunk = (docId: string, chunkId: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsDocumentChunk(docId, chunkId));
};

export const getTarsPrompts = (domainId?: string | number): Promise<t.TTarsPromptsResponse> => {
  return request.get(endpoints.tarsPrompts(domainId));
};

export const getTarsChatPrompts = (
  knowledgeBaseIds: readonly string[],
  agentId?: string | null,
): Promise<t.TTarsPromptsResponse> => {
  return request.get(endpoints.tarsChatPrompts(knowledgeBaseIds, agentId));
};

export const getTarsAgentPrompts = (agentId: string): Promise<{ prompts: t.TTarsPrompt[] }> => {
  return request.get(endpoints.tarsAgentPrompts(agentId));
};

export const getTarsKnowledgeBasePrompts = (
  knowledgeBaseId: string,
): Promise<{ prompts: t.TTarsPrompt[] }> => {
  return request.get(endpoints.tarsKnowledgeBasePrompts(knowledgeBaseId));
};

/** `agent_id` sends the prompt to that agent's routes; anything else is the generic tier. */
export const createTarsPrompt = ({
  agent_id,
  ...data
}: t.TTarsPromptInput): Promise<{ prompt: t.TTarsPrompt }> => {
  return request.post(
    agent_id ? endpoints.tarsAgentPrompts(agent_id) : endpoints.tarsPrompts(),
    data,
  );
};

export const updateTarsPrompt = (
  id: string,
  { agent_id, ...data }: t.TTarsPromptInput,
): Promise<{ prompt: t.TTarsPrompt }> => {
  return request.put(
    agent_id ? endpoints.tarsAgentPrompt(agent_id, id) : endpoints.tarsPrompt(id),
    data,
  );
};

export const renameTarsPromptCategory = ({
  agent_id,
  ...data
}: t.TTarsPromptCategoryRenameInput): Promise<t.TTarsPromptCategoryRenameResponse> => {
  return request.put(
    agent_id
      ? endpoints.tarsAgentPromptCategoryRename(agent_id)
      : endpoints.tarsPromptCategoryRename(),
    data,
  );
};

export const deleteTarsPrompt = (
  id: string,
  query?: { domainId?: string; knowledgeBaseId?: string; agentId?: string },
): Promise<{ success: boolean }> => {
  return request.delete(
    query?.agentId ? endpoints.tarsAgentPrompt(query.agentId, id) : endpoints.tarsPrompt(id, query),
  );
};

export const getTarsSysConfigs = (): Promise<t.TTarsSysConfigsResponse> => {
  return request.get(endpoints.tarsSysConfigs());
};

export const getTarsModels = (): Promise<t.TTarsModelsResponse> => {
  return request.get(endpoints.tarsModels());
};

export const getTarsModelsVersion = (): Promise<t.TTarsModelsVersionResponse> => {
  return request.get(endpoints.tarsModelsVersion());
};

export const getTarsModelProfiles = (): Promise<t.TTarsModelProfilesResponse> => {
  return request.get(endpoints.tarsModelProfiles());
};

export const getTarsLiteLLMMirror = (): Promise<t.TTarsLiteLLMMirror> => {
  return request.get(endpoints.tarsLiteLLMMirror());
};

export const runTarsLiteLLMMirror = (): Promise<t.TTarsLiteLLMMirror> => {
  return request.post(endpoints.tarsLiteLLMMirror(), {});
};

export const setTarsDefaultModel = (
  modelProfileId: string,
  isDefault: boolean,
): Promise<{ profile: t.TTarsModelProfile }> => {
  return request.put(endpoints.tarsModelProfileDefault(modelProfileId), { isDefault });
};

export const getTarsModelPermissions = (): Promise<t.TTarsModelPermissionsResponse> => {
  return request.get(endpoints.tarsModelPermissions());
};

export const getTarsModelPermission = (
  modelProfileId: string,
): Promise<t.TTarsModelAssigneesResponse> => {
  return request.get(endpoints.tarsModelPermission(modelProfileId));
};

export const saveTarsModelPermission = (
  modelProfileId: string,
  data: t.TTarsModelAccessSavePayload,
): Promise<{ result: t.TTarsModelPermissionSaveResult }> => {
  return request.put(endpoints.tarsModelPermission(modelProfileId), data);
};

export const updateTarsSysConfig = (
  data: t.TTarsSysConfigUpdate,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsSysConfigs(), data);
};

export const getTarsToolMemorySettings = (): Promise<TTarsToolMemorySettingsPayload> => {
  return request.get(endpoints.tarsToolMemorySettings());
};

export const updateTarsToolMemorySettings = (
  data: TTarsToolMemorySettingsUpdate,
): Promise<TTarsToolMemorySettingsPayload> => {
  return request.put(endpoints.tarsToolMemorySettings(), data);
};

export const getTarsFileExtensions = (): Promise<TFileExtensionList> =>
  request.get(endpoints.tarsFileExtensions());

export const saveTarsFileExtensions = (
  data: TSaveFileExtensionsRequest,
): Promise<TFileExtensionList> => request.put(endpoints.tarsFileExtensions(), data);

export const deleteTarsFileExtension = (extension: string): Promise<TFileExtensionList> =>
  request.delete(endpoints.tarsFileExtensions(extension));

export const getTarsFileDecryptionConfig = (): Promise<{ data: t.TTarsDecryptSettings }> =>
  request.get(endpoints.tarsFileDecryptionConfig());

export const saveTarsFileDecryptionConfig = (
  data: t.TTarsDecryptSettingsInput,
): Promise<{ data: t.TTarsDecryptSettings; message?: string }> =>
  request.put(endpoints.tarsFileDecryptionConfig(), data);

export const getTarsFileDecryptionVariables = (): Promise<{ data: t.TTarsDecryptVariable[] }> =>
  request.get(endpoints.tarsFileDecryptionVariables());

export const testTarsFileDecryptionHealth = (
  data: t.TTarsDecryptSettingsInput,
): Promise<{ data: t.TTarsDecryptHealthResult }> =>
  request.post(endpoints.tarsFileDecryptionTestHealth(), data);

export const testTarsFileDecryptionFile = (
  formData: FormData,
): Promise<{ data: t.TTarsDecryptTestResult }> =>
  request.postMultiPart(endpoints.tarsFileDecryptionTestDecrypt(), formData);

export const getTarsFileDecryptionLogs = (params?: {
  page?: number;
  page_size?: number;
  status?: string;
  source_channel?: string;
  search?: string;
}): Promise<{ data: t.TTarsDecryptLogPage }> =>
  request.get(endpoints.tarsFileDecryptionLogs(params));

export const getTarsFileDecryptionPolicy = (): Promise<{ data: t.TTarsDecryptPolicy }> =>
  request.get(endpoints.tarsFileDecryptionPolicy());

export const getTarsFileDecryptionUserSettings = (): Promise<{
  data: t.TTarsDecryptUserSetting;
}> => request.get(endpoints.tarsFileDecryptionUserSettings());

export const saveTarsFileDecryptionUserSettings = (
  data: t.TTarsDecryptUserSettingInput,
): Promise<{ data: t.TTarsDecryptUserSetting; message?: string }> =>
  request.put(endpoints.tarsFileDecryptionUserSettings(), data);

export const clearTarsFileDecryptionUserSettings = (): Promise<{
  data: t.TTarsDecryptUserSetting;
  message?: string;
}> => request.delete(endpoints.tarsFileDecryptionUserSettings());

/* 通知設定 — pwc_tars `/api/notification`, admin only. Every reply is `{ data, message }`. */
type NotificationReply<T> = Promise<t.TTarsNotificationReply<T>>;

export const getTarsScheduleNotification = (
  id: string,
): NotificationReply<t.TTarsScheduleNotification> =>
  request.get(endpoints.tarsScheduleNotification(id));

export const saveTarsScheduleNotification = (
  id: string,
  data: t.TTarsScheduleNotificationInput,
): NotificationReply<t.TTarsScheduleNotification> =>
  request.put(endpoints.tarsScheduleNotification(id), data);

export const getTarsScheduleNotificationOptions = (
  knowledgeBaseId: string,
): NotificationReply<t.TTarsScheduleNotificationOptions> =>
  request.get(endpoints.tarsScheduleNotificationOptions(knowledgeBaseId));

export const getTarsNotificationOverview = (): NotificationReply<t.TTarsNotificationOverview> =>
  request.get(endpoints.tarsNotificationOverview());

export const getTarsNotificationSettings = (): NotificationReply<t.TTarsNotificationSettings> =>
  request.get(endpoints.tarsNotificationSettings());

export const updateTarsNotificationSettings = (
  data: Partial<t.TTarsNotificationSettings>,
): NotificationReply<t.TTarsNotificationSettings> =>
  request.put(endpoints.tarsNotificationSettings(), data);

export const getTarsNotificationEvents = (): NotificationReply<t.TTarsNotificationEvent[]> =>
  request.get(endpoints.tarsNotificationEvents());

export const setTarsNotificationEventEnabled = (
  code: string,
  isEnabled: boolean,
): NotificationReply<t.TTarsNotificationEvent> =>
  request.put(endpoints.tarsNotificationEvent(code), { is_enabled: isEnabled });

export const getTarsNotificationChannels = (): NotificationReply<t.TTarsNotificationChannels> =>
  request.get(endpoints.tarsNotificationChannels());

export const saveTarsEmailChannel = (
  data: t.TTarsEmailChannelInput,
): NotificationReply<t.TTarsEmailChannel & { created: boolean }> =>
  request.put(endpoints.tarsNotificationEmail(), data);

export const deleteTarsEmailChannel = (): NotificationReply<t.TTarsEmailChannel> =>
  request.delete(endpoints.tarsNotificationEmail());

export const testTarsEmailChannel = (
  data: t.TTarsEmailTestInput,
): NotificationReply<t.TTarsEmailTestResult> =>
  request.post(endpoints.tarsNotificationEmailTest(), data);

export const createTarsTeamsChannel = (
  data: t.TTarsTeamsChannelInput,
): NotificationReply<t.TTarsTeamsChannel> => request.post(endpoints.tarsNotificationTeams(), data);

export const updateTarsTeamsChannel = (
  id: string,
  data: t.TTarsTeamsChannelInput,
): NotificationReply<t.TTarsTeamsChannel> => request.put(endpoints.tarsNotificationTeams(id), data);

export const deleteTarsTeamsChannel = (id: string): NotificationReply<t.TTarsTeamsChannel> =>
  request.delete(endpoints.tarsNotificationTeams(id));

export const inspectTarsTeamsUrl = (url: string): NotificationReply<t.TTarsTeamsUrlInfo> =>
  request.post(endpoints.tarsNotificationTeamsInspect(), { url });

export const testTarsTeamsChannel = (id: string): NotificationReply<t.TTarsTeamsTestResult> =>
  request.post(endpoints.tarsNotificationTeamsAction(id, 'test'), {});

export const confirmTarsTeamsChannel = (
  id: string,
  code: string,
): NotificationReply<t.TTarsTeamsConfirmResult> =>
  request.post(endpoints.tarsNotificationTeamsAction(id, 'confirm'), { code });

export const getTarsNotificationRules = (
  filter?: t.TTarsNotificationRuleFilter,
): NotificationReply<t.TTarsNotificationRule[]> =>
  request.get(endpoints.tarsNotificationRules(filter));

export const createTarsNotificationRule = (
  data: t.TTarsNotificationRuleInput,
): NotificationReply<t.TTarsNotificationRule> =>
  request.post(endpoints.tarsNotificationRules(), data);

export const updateTarsNotificationRule = (
  id: string,
  data: t.TTarsNotificationRuleInput,
): NotificationReply<t.TTarsNotificationRule> =>
  request.put(endpoints.tarsNotificationRule(id), data);

export const deleteTarsNotificationRule = (
  id: string,
): NotificationReply<t.TTarsNotificationRule> => request.delete(endpoints.tarsNotificationRule(id));

export const getTarsNotificationTemplates = (): NotificationReply<t.TTarsNotificationTemplate[]> =>
  request.get(endpoints.tarsNotificationTemplates());

export const getTarsNotificationTemplate = (
  id: string,
): NotificationReply<t.TTarsNotificationTemplateDetail> =>
  request.get(endpoints.tarsNotificationTemplate(id));

export const previewTarsNotificationTemplate = (
  id: string,
  variables?: Record<string, string | string[]>,
): NotificationReply<t.TTarsNotificationPreview> =>
  request.post(endpoints.tarsNotificationTemplateAction(id, 'preview'), { variables });

export const testTarsNotificationTemplate = (
  id: string,
  data: t.TTarsNotificationTemplateTestInput,
): NotificationReply<t.TTarsNotificationTemplateTestResult> =>
  request.post(endpoints.tarsNotificationTemplateAction(id, 'test'), data);

/** Saves an event's own template; it replaces the system one until restored. */
export const saveTarsNotificationTemplate = (
  code: string,
  content: t.TTarsNotificationTemplateContent,
): NotificationReply<t.TTarsNotificationTemplateDetail> =>
  request.put(endpoints.tarsNotificationEventTemplate(code), { content });

/** Drops an event's own template; its system template is used again. */
export const restoreTarsNotificationTemplate = (
  code: string,
): NotificationReply<t.TTarsNotificationTemplateDetail> =>
  request.delete(endpoints.tarsNotificationEventTemplate(code));

/** Renders template content being edited, unsaved, with the event's sample values. */
export const previewTarsNotificationDraft = (
  code: string,
  content: t.TTarsNotificationTemplateContent,
  variables?: Record<string, string | string[]>,
): NotificationReply<t.TTarsNotificationPreview> =>
  request.post(endpoints.tarsNotificationEventTemplatePreview(code), { content, variables });

export const getTarsNotificationDispatches = (
  filter?: t.TTarsNotificationDispatchFilter,
): NotificationReply<t.TTarsNotificationDispatchPage> =>
  request.get(endpoints.tarsNotificationDispatches(filter));

export const getTarsNotificationDispatch = (
  id: string,
): NotificationReply<t.TTarsNotificationDispatchDetail> =>
  request.get(endpoints.tarsNotificationDispatch(id));

export const resendTarsNotification = (
  id: string,
  logIds?: string[],
): NotificationReply<{ count: number }> =>
  request.post(endpoints.tarsNotificationResend(id), logIds ? { log_ids: logIds } : {});

export const getTarsNotificationLogs = (
  filter?: t.TTarsNotificationLogFilter,
): NotificationReply<t.TTarsNotificationLogPage> =>
  request.get(endpoints.tarsNotificationLogs(filter));

export const getTarsMcpServers = (): Promise<t.TTarsMcpServersResponse> => {
  return request.get(endpoints.tarsMcpAdminServers());
};

export const getTarsMcpServer = (id: string): Promise<{ server: t.TTarsMcpServer }> => {
  return request.get(endpoints.tarsMcpAdminServer(id));
};

export const createTarsMcpServer = (
  data: t.TTarsMcpServerInput,
): Promise<{ server: t.TTarsMcpServer }> => {
  return request.post(endpoints.tarsMcpAdminServers(), data);
};

export const updateTarsMcpServer = (
  id: string,
  data: Partial<t.TTarsMcpServerInput>,
): Promise<{ server: t.TTarsMcpServer }> => {
  return request.put(endpoints.tarsMcpAdminServer(id), data);
};

export const deleteTarsMcpServer = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsMcpAdminServer(id));
};

export const batchDeleteTarsMcpServers = (
  ids: string[],
): Promise<{ result: t.TTarsMcpBatchDeleteResult }> => {
  return request.post(endpoints.tarsMcpAdminServersBatchDelete(), { ids });
};

export const testTarsMcpServer = (id: string): Promise<{ result: Record<string, unknown> }> => {
  return request.post(endpoints.tarsMcpAdminServerTest(id), {});
};

export const syncTarsMcpServer = (id: string): Promise<{ result: t.TTarsMcpSyncResult }> => {
  return request.post(endpoints.tarsMcpAdminServerSync(id), {});
};

export const parseTarsMcpOpenapi = (
  data: t.TTarsMcpParseOpenapiInput,
): Promise<{ parsed: t.TTarsMcpParsedSpec }> => {
  return request.post(endpoints.tarsMcpAdminParseOpenapi(), data);
};

export const getTarsMcpDirectTools = (id: string): Promise<t.TTarsMcpDirectToolsResponse> => {
  return request.get(endpoints.tarsMcpAdminServerDirectTools(id));
};

export const updateTarsMcpDirectTools = (
  id: string,
  enabledTools: string[],
): Promise<{ enabled_tools: string[] }> => {
  return request.put(endpoints.tarsMcpAdminServerDirectTools(id), {
    enabled_tools: enabledTools,
  });
};

export const updateTarsMcpFileFields = (
  id: string,
  data: t.TTarsMcpFileFieldsUpdate,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsMcpAdminServerFileFields(id), data);
};

export const updateTarsMcpTool = (
  id: string,
  data: t.TTarsMcpToolUpdate,
): Promise<{ tool: t.TTarsMcpTool }> => {
  return request.put(endpoints.tarsMcpAdminTool(id), data);
};

export const deleteTarsMcpTool = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsMcpAdminTool(id));
};

export const getTarsMcpPermissionPrincipals =
  (): Promise<t.TTarsMcpPermissionPrincipalsResponse> => {
    return request.get(endpoints.tarsMcpAdminPermissionPrincipals());
  };

export const getTarsMcpPermissions = (
  principalType: t.TTarsMcpPrincipalType,
  principalId: string,
): Promise<t.TTarsMcpPermissionsResponse> => {
  return request.get(endpoints.tarsMcpAdminPermissions(principalType, principalId));
};

export const saveTarsMcpPermissions = (
  data: t.TTarsMcpPermissionSavePayload,
): Promise<{ result: t.TTarsMcpPermissionSaveResult }> => {
  return request.post(endpoints.tarsMcpAdminPermissionSave(), data);
};

export const deleteTarsMcpPermissions = (
  principalType: t.TTarsMcpPrincipalType,
  principalId: string,
): Promise<{ deleted: number }> => {
  return request.delete(endpoints.tarsMcpAdminPermissions(principalType, principalId));
};

export const getTarsMcpServerPermissions = (
  serverId: string,
): Promise<t.TTarsMcpServerPermissionsResponse> => {
  return request.get(endpoints.tarsMcpAdminServerPermissions(serverId));
};

export const saveTarsMcpServerPermissions = (
  data: t.TTarsMcpServerPermissionSavePayload,
): Promise<{ result: t.TTarsMcpServerPermissionSaveResult }> => {
  return request.post(endpoints.tarsMcpAdminServerPermissionSave(), data);
};

export const getTarsMcpSystemVariables = (): Promise<t.TTarsMcpSystemVariablesResponse> => {
  return request.get(endpoints.tarsMcpAdminSystemVariables());
};

export const getTarsMcpLogs = (query?: {
  conversationId?: string;
  limit?: number;
}): Promise<t.TTarsMcpLogsResponse> => {
  return request.get(endpoints.tarsMcpAdminLogs(query));
};

export const getTarsMcpUserSettings = (): Promise<t.TTarsMcpUserSettingsResponse> => {
  return request.get(endpoints.tarsMcpUserSettings());
};

export const getTarsMcpUserTools = (): Promise<t.TTarsMcpDomainToolsResponse> => {
  return request.get(endpoints.tarsMcpUserTools());
};

export const updateTarsMcpUserServer = (
  id: string,
  data: t.TTarsMcpUserServerUpdate,
): Promise<{ success: boolean }> => {
  return request.put(endpoints.tarsMcpUserServer(id), data);
};

export const saveTarsMcpUserCredentials = (
  id: string,
  credentials: Record<string, string>,
): Promise<{ result: Record<string, unknown> }> => {
  return request.put(endpoints.tarsMcpUserServerCredentials(id), { credentials });
};

export const clearTarsMcpUserCredentials = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsMcpUserServerCredentials(id));
};

export const getTarsMcpUserOAuth = (): Promise<t.TTarsMcpUserOAuthResponse> => {
  return request.get(endpoints.tarsMcpUserOAuth());
};

export const startTarsMcpUserOAuth = (id: string): Promise<t.TTarsMcpOAuthStartResponse> => {
  return request.post(endpoints.tarsMcpUserOAuthAuthorize(id), {});
};

export const completeTarsMcpUserOAuth = (data: {
  code: string;
  state: string;
}): Promise<{ result?: t.TTarsMcpOAuthStatus }> => {
  return request.post(endpoints.tarsMcpUserOAuthToken(), data);
};

export const disconnectTarsMcpUserOAuth = (id: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.tarsMcpUserOAuthServer(id));
};

/**
 * Unified marketplace agents endpoint with query string controls
 */
export const getMarketplaceAgents = (params: ag.AgentListParams): Promise<ag.AgentListResponse> => {
  return request.get(
    endpoints.agents({
      options: params,
    }),
  );
};

/* Marketplace v2 listings */

export const listListings = (params?: l.TListingListParams): Promise<l.TListingPage> =>
  request.get(endpoints.listings(params ?? {}));

export const getListing = (slug: string): Promise<l.TListingDetail> =>
  request.get(endpoints.listingBySlug(slug));

export const getPromotedListings = (): Promise<l.TPromotedListings> =>
  request.get(endpoints.promotedListings());

/* Marketplace v2 moderation */

export const getReviewQueue = (cursor?: string): Promise<mod.TReviewQueuePage> =>
  request.get(endpoints.reviewQueue(cursor));

export const getReviewVersion = (versionId: string): Promise<mod.TReviewVersion> =>
  request.get(endpoints.reviewVersionDetail(versionId));

export const getReviewVersionFile = (versionId: string, path: string): Promise<mod.TReviewFile> =>
  request.get(endpoints.reviewVersionFile(versionId, path));

export const getReportedListings = (cursor?: string): Promise<mod.TReportedPage> =>
  request.get(endpoints.reportedListings(cursor));

export const getListingReports = (id: string, cursor?: string): Promise<mod.TListingReportPage> =>
  request.get(endpoints.listingReports(id, cursor));

export const dismissListingReports = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.dismissListingReports(id));

export const restoreListing = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.restoreListing(id));

export const getListingReviews = (id: string): Promise<mod.TListingReview[]> =>
  request.get(endpoints.listingReviews(id));

export const approveListingVersion = (
  versionId: string,
  body: mod.TApproveVersionRequest = {},
): Promise<mod.TApproveVersionResponse> =>
  request.post(endpoints.reviewVersion(versionId, 'approve'), body);

export const rejectListingVersion = (
  versionId: string,
  body: mod.TRejectVersionRequest,
): Promise<{ ok: true }> => request.post(endpoints.reviewVersion(versionId, 'reject'), body);

export const unlistListing = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.unlistListing(id));

export const relistListing = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.relistListing(id));

export const promoteListing = (
  id: string,
  body: mod.TPromoteListingRequest = {},
): Promise<{ ok: true }> => request.post(endpoints.promoteListing(id), body);

export const demoteListing = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.demoteListing(id));

export const reportListing = (id: string, body: mod.TReportListingRequest): Promise<{ ok: true }> =>
  request.post(endpoints.reportListing(id), body);

export const takedownListing = (
  id: string,
  body: mod.TTakedownListingRequest,
): Promise<{ ok: true }> => request.post(endpoints.takedownListing(id), body);

export const getListingJobs = (id: string): Promise<mod.TListingJob[]> =>
  request.get(endpoints.listingJobs(id));

export const getIncompleteListingJobs = (cursor?: string): Promise<mod.TListingJobPage> =>
  request.get(endpoints.incompleteListingJobs(cursor));

export const retryListingJob = (id: string): Promise<{ ok: true }> =>
  request.post(endpoints.retryListingJob(id));

/* Marketplace v2 installs */

export const getListingInstall = (id: string): Promise<inst.TListingInstall> =>
  request.get(endpoints.listingInstall(id));

export const installListing = (
  id: string,
  body: inst.TInstallListingRequest,
): Promise<inst.TListingInstall> => request.post(endpoints.listingInstall(id), body);

export const uninstallListing = (
  id: string,
  body: inst.TUninstallListingRequest = {},
): Promise<inst.TUninstallListingResponse> =>
  request.deleteWithOptions(endpoints.listingInstall(id), { data: body });

export const updateListingInstall = (
  id: string,
  body: inst.TUpdateListingRequest = {},
): Promise<inst.TListingInstall> => request.post(endpoints.updateListingInstall(id), body);

/* Tools */

export const getAvailableAgentTools = (): Promise<s.TPlugin[]> =>
  request.get(endpoints.agents({ path: 'tools' }));

export const getAvailableTools = getAvailableAgentTools;

/* Actions */

export const updateAgentAction = (
  data: m.UpdateAgentActionVariables,
): Promise<m.UpdateAgentActionResponse> => {
  const { agent_id, ...body } = data;
  return request.post(
    endpoints.agents({
      path: `actions/${agent_id}`,
    }),
    body,
  );
};

export const deleteAgentAction = async ({
  agent_id,
  action_id,
}: m.DeleteAgentActionVariables): Promise<void> =>
  request.delete(
    endpoints.agents({
      path: `actions/${agent_id}/${action_id}`,
    }),
  );

/**
 * MCP Servers
 */

/**
 *
 * Ensure and List loaded mcp server configs from the cache Enriched with effective permissions.
 */
export const getMCPServers = async (): Promise<mcp.MCPServersListResponse> => {
  return request.get(endpoints.mcp.servers);
};

/**
 * Get a single MCP server by ID
 */
export const getMCPServer = async (serverName: string): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.get(endpoints.mcpServer(serverName));
};

/**
 * Create a new MCP server
 */
export const createMCPServer = async (
  data: mcp.MCPServerCreateParams,
): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.post(endpoints.mcp.servers, data);
};

/**
 * Update an existing MCP server
 */
export const updateMCPServer = async (
  serverName: string,
  data: mcp.MCPServerUpdateParams,
): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.patch(endpoints.mcpServer(serverName), data);
};

/**
 * Delete an MCP server
 */
export const deleteMCPServer = async (serverName: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.mcpServer(serverName));
};

/**
 * Imports a conversations file.
 *
 * @param data - The FormData containing the file to import.
 * @returns A Promise that resolves to the import start response.
 */
export const importConversationsFile = (data: FormData): Promise<t.TImportResponse> => {
  return request.postMultiPart(endpoints.importConversation(), data);
};

export const inspectConversationExport = (data: FormData): Promise<t.ConversationImportJob> =>
  request.postMultiPart(endpoints.conversationImportJobs(), data);

export const getConversationImport = (): Promise<{ job: t.ConversationImportJob | null }> =>
  request.get(endpoints.conversationImportJobs());

export const updateConversationImport = (
  id: string,
  action: t.ConversationImportAction,
): Promise<{ job: t.ConversationImportJob | null }> =>
  request.post(endpoints.conversationImportJob(id), { action });

export const uploadAvatar = (data: FormData): Promise<f.AvatarUploadResponse> => {
  return request.postMultiPart(endpoints.avatar(), data);
};

export const uploadAgentAvatar = (data: m.AgentAvatarVariables): Promise<ag.Agent> => {
  return request.postMultiPart(
    `${endpoints.images()}/agents/${data.agent_id}/avatar`,
    data.formData,
  );
};

export const getFileDownload = async (userId: string, file_id: string): Promise<AxiosResponse> => {
  return request.getResponse(`${endpoints.files()}/download/${userId}/${file_id}`, {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const getFileDownloadURL = async (
  userId: string,
  file_id: string,
): Promise<f.FileDownloadURLResponse> => {
  return request.get(`${endpoints.files()}/download-url/${userId}/${file_id}`);
};

/** Blob download for a file of a shared chat, opened by its link or its project. */
export const getSharedFileDownload = async (
  shareId: string,
  file_id: string,
  projectId?: string,
): Promise<AxiosResponse> => {
  return request.getResponse(endpoints.sharedFileDownload(shareId, file_id, projectId), {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const getCodeOutputDownload = async (url: string): Promise<AxiosResponse> => {
  return request.getResponse(url, {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const deleteFiles = async (payload: {
  files: f.BatchFile[];
  agent_id?: string;
  tool_resource?: tl.EToolResources;
}): Promise<f.DeleteFilesResponse> =>
  request.deleteWithOptions(endpoints.files(), {
    data: payload,
  });

/* Speech */

export const speechToText = (data: FormData): Promise<f.SpeechToTextResponse> => {
  return request.postMultiPart(endpoints.speechToText(), data);
};

export const textToSpeech = (data: FormData): Promise<ArrayBuffer> => {
  return request.postTTS(endpoints.textToSpeechManual(), data);
};

export const streamTextToSpeech = (data: FormData, signal: AbortSignal): Promise<Response> => {
  return request.authenticatedFetch(endpoints.textToSpeechManual(), {
    method: 'POST',
    body: data,
    signal,
  });
};

export const getVoices = (): Promise<f.VoiceResponse> => {
  return request.get(endpoints.textToSpeechVoices());
};

export const getCustomConfigSpeech = (): Promise<t.TCustomConfigSpeechResponse> => {
  return request.get(endpoints.getCustomConfigSpeech());
};

/* conversations */

/** Asks for tool-call previews in a response whose messages seed the conversation cache. */
function withToolCallPreviews(url: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${TOOL_CALL_PREVIEWS_PARAM}=${TOOL_CALL_PREVIEWS_VERSION}`;
}

export function duplicateConversation(
  payload: t.TDuplicateConvoRequest,
): Promise<t.TDuplicateConvoResponse> {
  return request.post(withToolCallPreviews(endpoints.duplicateConversation()), payload);
}

export function forkConversation(payload: t.TForkConvoRequest): Promise<t.TForkConvoResponse> {
  return request.post(withToolCallPreviews(endpoints.forkConversation()), payload);
}

export function forkSharedConversation(
  shareId: string,
  targetMessageIndex?: number,
  shareRevision?: string,
): Promise<t.TForkConvoResponse> {
  return request.post(withToolCallPreviews(endpoints.forkSharedMessages(shareId)), {
    targetMessageIndex,
    shareRevision,
  });
}

export function deleteConversation(payload: t.TDeleteConversationRequest) {
  return request.deleteWithOptions(endpoints.deleteConversation(), {
    data: { arg: payload },
  });
}

export function clearAllConversations(
  payload: t.TClearConversationsRequest = {},
): Promise<t.TDeleteConversationResponse> {
  if (!payload.trashFiles) {
    return request.delete(endpoints.deleteAllConversation());
  }
  return request.deleteWithOptions(endpoints.deleteAllConversation(), { data: { arg: payload } });
}

export const listConversations = (
  params?: q.ConversationListParams,
): Promise<q.ConversationListResponse> => {
  return request.get(endpoints.conversations(params ?? {}));
};

export function getConversationById(
  id: string,
  signal?: AbortSignal,
): Promise<s.TConversationDetail> {
  return request.get(endpoints.conversationById(id), signal ? { signal } : undefined);
}

/**
 * The conversation, or `null` when there is nothing to show for it yet, such as a chat whose
 * run started before its record was written. Answered 204 by the server rather than 404, so
 * asking about such a chat logs no failed resource load in the browser.
 */
export async function getConversationIfFound(
  id: string,
  signal?: AbortSignal,
): Promise<s.TConversationDetail | null> {
  const data: s.TConversationDetail | '' | null = await request.get(
    endpoints.conversationIfFound(id),
    signal ? { signal } : undefined,
  );
  return data != null && typeof data === 'object' ? data : null;
}

export function updateConversation(
  payload: t.TUpdateConversationRequest,
): Promise<t.TUpdateConversationResponse> {
  return request.post(endpoints.updateConversation(), { arg: payload });
}

export function archiveConversation(
  payload: t.TArchiveConversationRequest,
): Promise<t.TArchiveConversationResponse> {
  return request.post(endpoints.archiveConversation(), { arg: payload });
}

export function archiveAllConversations(): Promise<t.TArchiveAllConversationsResponse> {
  return request.post(endpoints.archiveAllConversations(), {});
}

export function listProjects(params?: q.ProjectListParams): Promise<q.ProjectListResponse> {
  return request.get(endpoints.projects(params ?? {}));
}

export function createProject(payload: t.TCreateChatProjectRequest): Promise<t.TChatProject> {
  return request.post(endpoints.projects(), payload);
}

export function getProjectById(projectId: string): Promise<t.TChatProject> {
  return request.get(endpoints.projectById(projectId));
}

export async function updateProject(
  payload: t.TUpdateChatProjectRequest,
): Promise<t.TChatProject | undefined> {
  const { projectId, ...data } = payload;
  const project: t.TChatProject | '' | undefined = await request.patch(
    endpoints.projectById(projectId),
    data,
  );
  return project || undefined;
}

export function deleteProject(projectId: string): Promise<t.TDeleteChatProjectResponse> {
  return request.delete(endpoints.projectById(projectId));
}

export function getProjectFiles(projectId: string): Promise<t.TChatProjectFile[]> {
  return request.get(endpoints.projectFiles(projectId));
}

/** A project's file, whoever added it, for anybody who can open the project. */
export function getProjectFile(projectId: string, fileId: string): Promise<AxiosResponse> {
  return request.getResponse(`${endpoints.projectFile(projectId, fileId)}?download=true`, {
    responseType: 'blob',
  });
}

export function getAvailableProjectFiles(
  projectId: string,
  params: q.ProjectAvailableFilesParams = {},
): Promise<q.ProjectAvailableFilesResponse> {
  return request.get(endpoints.projectAvailableFiles(projectId, params));
}

export function addProjectFile(payload: {
  projectId: string;
  file_id: string;
}): Promise<t.TChatProject> {
  return request.post(endpoints.projectFiles(payload.projectId), { file_id: payload.file_id });
}

export function removeProjectFile(payload: {
  projectId: string;
  file_id: string;
}): Promise<t.TChatProject> {
  return request.delete(endpoints.projectFile(payload.projectId, payload.file_id));
}

export function getProjectChatStatus(
  conversationId: string,
  targetMessageId?: string,
): Promise<t.TProjectChatStatus> {
  return request.get(endpoints.projectChatStatus(conversationId, targetMessageId));
}

export function listProjectChats(
  projectId: string,
  cursor?: string,
): Promise<t.TProjectChatListResponse> {
  return request.get(endpoints.projectChats(projectId, cursor));
}

/** Shares a chat as it is now, or brings the shared one up to date. */
export function shareProjectChat({
  projectId,
  ...payload
}: t.TShareProjectChatRequest): Promise<t.TProjectChat> {
  return request.put(endpoints.projectChats(projectId), payload);
}

export function stopProjectChat({
  projectId,
  chatId,
}: t.TStopProjectChatRequest): Promise<{ chatId: string }> {
  return request.delete(endpoints.projectChat(projectId, chatId));
}

export function getProjectChat(
  projectId: string,
  chatId: string,
): Promise<t.TProjectChatMessagesResponse> {
  return request.get(endpoints.projectChat(projectId, chatId));
}

/** Copies a shared chat into one of the reader's own, in the same project. */
export function continueProjectChat({
  projectId,
  chatId,
  ...payload
}: t.TContinueProjectChatRequest): Promise<t.TForkConvoResponse> {
  return request.post(
    withToolCallPreviews(endpoints.continueProjectChat(projectId, chatId)),
    payload,
  );
}

export function assignConversationToProject(
  payload: t.TAssignConversationToProjectRequest,
): Promise<t.TAssignConversationToProjectResponse> {
  const { conversationId, projectId } = payload;
  return request.put(endpoints.projectConversation(conversationId), {
    projectId,
  });
}

export function pinConversation(
  payload: t.TPinConversationRequest,
): Promise<t.TPinConversationResponse> {
  return request.post(endpoints.pinConversation(), { arg: payload });
}

export function markConversationSeen(
  payload: t.TMarkConversationSeenRequest,
): Promise<t.TMarkConversationSeenResponse> {
  return request.post(endpoints.markConversationSeen(), { arg: payload });
}

export function markConversationUnread(
  payload: t.TMarkConversationUnreadRequest,
): Promise<t.TMarkConversationUnreadResponse> {
  return request.post(endpoints.markConversationUnread(), { arg: payload });
}

export function genTitle(payload: m.TGenTitleRequest): Promise<m.TGenTitleResponse> {
  return request.get(endpoints.genTitle(payload.conversationId));
}

export const listMessages = (params?: q.MessagesListParams): Promise<q.MessagesListResponse> => {
  return request.get(endpoints.messages(params ?? {}));
};

export function updateMessage(payload: t.TUpdateMessageRequest): Promise<t.TUpdatedMessage> {
  const { conversationId, messageId, text, sendUnchecked } = payload;
  if (!conversationId) {
    throw new Error('conversationId is required');
  }

  return request.put(endpoints.messages({ conversationId, messageId }), {
    text,
    ...(sendUnchecked === true && { sendUnchecked }),
  });
}

export function updateMessageContent(payload: t.TUpdateMessageContent): Promise<t.TUpdatedMessage> {
  const { conversationId, messageId, index, text, sendUnchecked } = payload;
  if (!conversationId) {
    throw new Error('conversationId is required');
  }

  return request.put(endpoints.messages({ conversationId, messageId }), {
    text,
    index,
    ...(sendUnchecked === true && { sendUnchecked }),
  });
}

export const editArtifact = async ({
  messageId,
  ...params
}: m.TEditArtifactRequest): Promise<m.TEditArtifactResponse> => {
  return request.post(withToolCallPreviews(endpoints.messagesArtifacts(messageId)), params);
};

export const branchMessage = async (
  payload: m.TBranchMessageRequest,
): Promise<m.TBranchMessageResponse> => {
  return request.post(withToolCallPreviews(endpoints.messagesBranch()), payload);
};

export function getPlayground(conversationId: string): Promise<PlaygroundState> {
  return request.get(endpoints.playground(conversationId));
}

export function changePlayground(
  conversationId: string,
  change: PlaygroundChange,
): Promise<{ messageId: string }> {
  return request.post(endpoints.playground(conversationId), change);
}

export function deleteMessage(payload: {
  conversationId: string;
  messageId: string;
}): Promise<void> {
  return request.delete(
    endpoints.messages({
      conversationId: encodeURIComponent(payload.conversationId),
      messageId: encodeURIComponent(payload.messageId),
    }),
  );
}

export interface OwnerMessageText {
  canonicalText: string;
  messageId: string;
  revision: string;
  text?: string;
}

/** Private display data; never merge into ordinary message/query-cache objects. */
export function getOwnerMessageTexts(
  conversationId: string,
  messageIds: string[],
): Promise<{ messages: OwnerMessageText[] }> {
  return request.post(`${endpoints.messages({ conversationId })}/owner-text`, { messageIds });
}

/**
 * Loads a conversation's messages. `toolPreviews` asks for bounded previews of settled tool
 * calls; a caller that needs every byte (export, share, trace) leaves it off.
 */
export function getMessagesByConvoId(
  conversationId: string,
  options?: { toolPreviews?: boolean; signal?: AbortSignal },
): Promise<s.TMessage[]> {
  if (
    conversationId === config.Constants.NEW_CONVO ||
    conversationId === config.Constants.PENDING_CONVO
  ) {
    return Promise.resolve([]);
  }
  const url = endpoints.messages({ conversationId });
  return request.get(options?.toolPreviews === true ? withToolCallPreviews(url) : url, {
    signal: options?.signal,
  });
}

export function getToolCallPart(params: q.ToolCallPartParams): Promise<q.ToolCallPartResponse> {
  return request.get(endpoints.messageToolCallPart(params));
}

export function getSubagentAttachmentCalls(
  params: q.SubagentAttachmentCallsParams,
): Promise<q.SubagentAttachmentCallsResponse> {
  return request.get(endpoints.messageSubagentAttachmentCalls(params));
}

export function getMessageById(conversationId: string, messageId: string): Promise<s.TMessage[]> {
  return request.get(endpoints.messages({ conversationId, messageId }));
}

export function getParentSubagents(parentConversationId: string): Promise<t.ParentSubagentIndex> {
  return request.get(endpoints.parentSubagents(parentConversationId));
}

export function getSubagentThread(
  parentConversationId: string,
  threadId: string,
  taskId?: string,
  cursor?: string,
): Promise<t.SubagentThreadView> {
  return request.get(endpoints.subagentThread(parentConversationId, threadId, taskId, cursor));
}

/** The most rows one read of a child thread's messages asks for; the server holds the same bound. */
export const SUBAGENT_THREAD_MESSAGES_PAGE = 50;

/**
 * One page of a child thread's messages, in the shape and with the previews of a conversation
 * load: the thread's newest rows, or with `cursor` the rows before a page already read. A
 * thread can hold more than is worth reading at once, so it is read a page at a time.
 */
export async function getSubagentThreadMessages(
  parentConversationId: string,
  threadId: string,
  options?: { toolPreviews?: boolean; cursor?: string },
): Promise<t.SubagentThreadMessagesPage> {
  const url = endpoints.subagentThreadMessagesPage(parentConversationId, threadId, {
    limit: SUBAGENT_THREAD_MESSAGES_PAGE,
    cursor: options?.cursor,
  });
  const page = await request.get<s.TMessage[] | t.SubagentThreadMessagesPage>(
    options?.toolPreviews === true ? withToolCallPreviews(url) : url,
  );
  /** A server that predates paging answers with the whole thread as a list. */
  return Array.isArray(page) ? { messages: page, earlier: null } : page;
}

/** The full tool call behind a preview in a child thread; `params.conversationId` is the thread. */
export function getSubagentThreadToolCallPart(
  parentConversationId: string,
  params: q.ToolCallPartParams,
): Promise<q.ToolCallPartResponse> {
  return request.get(endpoints.subagentThreadToolCallPart(parentConversationId, params));
}

export function getSubagentTaskContent(
  parentConversationId: string,
  threadId: string,
  taskId: string,
  afterSequence?: number,
  cursor?: string,
): Promise<t.SubagentTaskContentResponse> {
  return request.get(
    endpoints.subagentTaskContent(parentConversationId, threadId, taskId, afterSequence, cursor),
  );
}

export function getSubagentControlReceipt(
  parentConversationId: string,
  threadId: string,
  taskId: string,
  invocationId: string,
): Promise<t.SubagentControlResponse> {
  return request.get(
    endpoints.subagentControlReceipt(parentConversationId, threadId, taskId, invocationId),
  );
}

export function controlSubagentTask(
  parentConversationId: string,
  threadId: string,
  body: t.SubagentControlRequest,
): Promise<t.SubagentControlResponse> {
  return request.post(endpoints.subagentControl(parentConversationId, threadId), body);
}

export function getBackgroundTasks(conversationId: string): Promise<t.BackgroundTaskIndex> {
  return request.get(endpoints.backgroundTasks(conversationId));
}

export function cancelBackgroundTasks(
  conversationId: string,
  body: t.BackgroundTaskCancelRequest,
): Promise<t.BackgroundTaskCancelResponse> {
  return request.post(endpoints.backgroundTasksCancel(conversationId), body);
}

export function getFileExclusion(conversationId: string): Promise<t.TFileExclusion> {
  return request.get(endpoints.fileExclusion(conversationId));
}

export function setFileExclusion(
  conversationId: string,
  body: t.TFileExclusionRequest,
): Promise<t.TFileExclusion> {
  return request.post(endpoints.fileExclusion(conversationId), body);
}

export function setCodeApprovalMode(
  conversationId: string,
  body: t.TCodeApprovalModeRequest,
): Promise<t.TCodeApprovalModeResponse> {
  return request.post(endpoints.codeApprovalMode(conversationId), body);
}

export function getConversationPullRequest(
  conversationId: string,
  options?: { signal?: AbortSignal },
): Promise<t.TConversationPullRequestResponse> {
  return request.get(endpoints.conversationPullRequest(conversationId), options);
}

export function getConversationPullRequests(
  conversationIds: string[],
  options?: { signal?: AbortSignal },
): Promise<t.TConversationPullRequestsResponse> {
  return request.post(endpoints.conversationPullRequests(), { conversationIds }, options);
}

export function getPullRequestConnection(): Promise<t.TPullRequestConnection> {
  return request.get(endpoints.pullRequestConnection());
}

export function getBackgroundSignIn(): Promise<t.TBackgroundSignInStatus> {
  return request.get(endpoints.backgroundSignIn());
}

export function startBackgroundSignIn(returnTo: string): Promise<{ url: string }> {
  return request.post(endpoints.backgroundSignIn(), { returnTo });
}

export function removeBackgroundSignIn(): Promise<void> {
  return request.delete(endpoints.backgroundSignIn());
}

export function connectPullRequestAccount(): Promise<t.TPullRequestConnectStart> {
  return request.get(endpoints.pullRequestConnect());
}

export function disconnectPullRequestAccount(): Promise<void> {
  return request.delete(endpoints.pullRequestDisconnect());
}

export function getIntegrations(): Promise<TIntegrationList> {
  return request.get(endpoints.integrations());
}

export function connectIntegration(
  provider: IntegrationProvider,
  params: { features: readonly IntegrationFeature[]; account?: string; privateRepos?: boolean },
): Promise<TIntegrationConnectStart> {
  return request.get(endpoints.integrationConnect(provider, params));
}

export function setIntegrationDefault(
  id: string,
  feature: IntegrationFeature,
): Promise<IntegrationAccount> {
  return request.put(endpoints.integrationDefault(id), { feature });
}

export function disconnectIntegration(id: string): Promise<TIntegrationDisconnect> {
  return request.delete(endpoints.integrationAccount(id));
}

export function getPrompt(id: string): Promise<{ prompt: t.TPrompt }> {
  return request.get(endpoints.getPrompt(id));
}

export function getPrompts(filter: t.TPromptsWithFilterRequest): Promise<t.TPrompt[]> {
  return request.get(endpoints.getPromptsWithFilters(filter));
}

export function getAllPromptGroups(): Promise<q.AllPromptGroupsResponse> {
  return request.get(endpoints.getAllPromptGroups());
}

export function getPromptGroups(
  filter: t.TPromptGroupsWithFilterRequest,
): Promise<t.PromptGroupListResponse> {
  return request.get(endpoints.getPromptGroupsWithFilters(filter));
}

export function getPromptGroup(id: string): Promise<t.TPromptGroup> {
  return request.get(endpoints.getPromptGroup(id));
}

export function resolvePromptGroup(
  id: string,
  version?: number,
): Promise<t.TResolvedPromptResponse> {
  return request.get(endpoints.resolvePromptGroup(id, version));
}

export function getPromptGroupRevisions(id: string): Promise<t.TPromptRevisionChoicesResponse> {
  return request.get(endpoints.getPromptGroupRevisions(id));
}

export function createPrompt(payload: t.TCreatePrompt): Promise<t.TCreatePromptResponse> {
  return request.post(endpoints.postPrompt(), payload);
}

export function addPromptToGroup(
  groupId: string,
  payload: t.TCreatePrompt,
): Promise<t.TCreatePromptResponse> {
  return request.post(endpoints.addPromptToGroup(groupId), payload);
}

export function updatePromptGroup(
  variables: t.TUpdatePromptGroupVariables,
): Promise<t.TUpdatePromptGroupResponse> {
  return request.patch(endpoints.updatePromptGroup(variables.id), variables.payload);
}

export function recordPromptGroupUsage(groupId: string): Promise<{ numberOfGenerations: number }> {
  return request.post(endpoints.recordPromptGroupUsage(groupId));
}

export function deletePrompt(payload: t.TDeletePromptVariables): Promise<t.TDeletePromptResponse> {
  return request.delete(endpoints.deletePrompt(payload));
}

export function makePromptProduction(id: string): Promise<t.TMakePromptProductionResponse> {
  return request.patch(endpoints.updatePromptTag(id));
}

export function updatePromptLabels(
  variables: t.TUpdatePromptLabelsRequest,
): Promise<t.TUpdatePromptLabelsResponse> {
  return request.patch(endpoints.updatePromptLabels(variables.id), variables.payload);
}

export function deletePromptGroup(id: string): Promise<t.TDeletePromptGroupResponse> {
  return request.delete(endpoints.deletePromptGroup(id));
}

export function getCategories(): Promise<t.TGetCategoriesResponse> {
  return request.get(endpoints.getCategories());
}

export function getRandomPrompts(
  variables: t.TGetRandomPromptsRequest,
): Promise<t.TGetRandomPromptsResponse> {
  return request.get(endpoints.getRandomPrompts(variables.limit, variables.skip));
}

/* Skills */

export function listSkills(params?: sk.TSkillListRequest): Promise<sk.TSkillListResponse> {
  return request.get(endpoints.listSkillsWithFilters(params ?? {}));
}

export function getSchedules(): Promise<sch.TSchedulesResponse> {
  return request.get(endpoints.schedules());
}

/** One page of the caller's runs across their schedules, newest first. */
export function getScheduleRunHistory(
  params: { before?: string; limit?: number } = {},
): Promise<sch.TScheduleRunHistory> {
  return request.get(endpoints.scheduleRuns(params));
}

export function getFixedSchedulePause(
  runId: string,
  signal?: AbortSignal,
): Promise<sch.TFixedSchedulePause> {
  return request.get(endpoints.fixedSchedulePause(runId), { signal });
}

export function getFixedScheduleStop(
  runId: string,
  signal?: AbortSignal,
): Promise<sch.TFixedScheduleStop> {
  return request.get(endpoints.fixedScheduleStop(runId), { signal });
}

export async function stopFixedSchedule(
  runId: string,
  conversationId: string,
  stopRef: string,
): Promise<void> {
  const response = await request.authenticatedFetch(endpoints.fixedScheduleStop(runId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-librechat-fixed-stop-token': stopRef },
    body: JSON.stringify({ conversationId }),
  });
  if (!response.ok) {
    throw Object.assign(new Error('Fixed schedule Stop failed'), {
      response: { status: response.status },
    });
  }
}

export function queueLiveCompaction(payload: {
  conversationId: string;
  generationCreatedAt: number;
}): Promise<{ queued: true }> {
  return request.post(endpoints.liveCompaction(), payload);
}

export async function enqueueAgentQueuedTurn(
  payload: qt.TEnqueueAgentQueuedTurnRequest,
): Promise<qt.TEnqueueAgentQueuedTurnResponse> {
  if (payload.codeApprovalMode == null && payload.reasoningOverride == null) {
    return request.post(endpoints.agentQueuedTurns(), payload);
  }
  const version = payload.reasoningOverride == null ? 2 : 3;
  const unsupported = () =>
    Object.assign(new Error(`Queued turn snapshots require protocol v${version}`), {
      response: { status: 409, data: { code: 'QUEUED_TURN_PROTOCOL_REQUIRED' } },
    });
  try {
    // The versioned URL is the capability gate. Do not preflight with a list:
    // retries must reach receipt lookup even when mutable access has changed.
    return await request.post(endpoints.agentQueuedTurns(version), payload);
  } catch (error) {
    const response = (error as { response?: { status?: number; data?: { code?: unknown } } })
      ?.response;
    const status = response?.status;
    // The local drain can replay reasoning, but cannot replay a captured approval mode.
    const code = response?.data?.code;
    const missingRoute = (status === 404 || status === 501) && typeof code !== 'string';
    const unsupportedQueue =
      status === 501 &&
      (code === 'QUEUED_TURNS_UNSUPPORTED' || code === 'QUEUED_TURN_PRIORITY_UNSUPPORTED');
    if (
      payload.codeApprovalMode != null &&
      (missingRoute || (payload.reasoningOverride != null && unsupportedQueue))
    ) {
      throw unsupported();
    }
    throw error;
  }
}

export function listAgentQueuedTurns(
  conversationId: string,
  clientRequestIds?: string[],
): Promise<qt.TListAgentQueuedTurnsResponse> {
  return request.get(endpoints.agentQueuedTurnsByConversation(conversationId, clientRequestIds));
}

export function cancelAgentQueuedTurn(
  queuedTurnId: string,
): Promise<qt.TCancelAgentQueuedTurnResponse> {
  return request.delete(endpoints.agentQueuedTurn(queuedTurnId));
}

export function getSchedule(id: string): Promise<sch.TSchedule> {
  return request.get(endpoints.schedule(id));
}

export function createSchedule(payload: sch.TCreateSchedule): Promise<sch.TSchedule> {
  return request.post(endpoints.schedules(), payload);
}

export function updateSchedule(id: string, payload: sch.TUpdateSchedule): Promise<sch.TSchedule> {
  return request.patch(endpoints.schedule(id), payload);
}

export function deleteSchedule(id: string): Promise<{ id: string }> {
  return request.delete(endpoints.schedule(id));
}

export function decideScheduleWait(
  id: string,
  payload: sch.TDecideScheduleWait,
): Promise<sch.TSchedule> {
  return request.post(endpoints.scheduleWait(id), payload);
}

export function runScheduleNow(id: string): Promise<sch.TScheduleRunNowResponse> {
  return request.post(endpoints.runSchedule(id), {});
}

export function getSkill(id: string): Promise<sk.TSkill> {
  return request.get(endpoints.getSkill(id));
}

export function createSkill(payload: sk.TCreateSkill): Promise<sk.TSkill> {
  return request.post(endpoints.skills(), payload);
}

export function updateSkill(variables: sk.TUpdateSkillVariables): Promise<sk.TUpdateSkillResponse> {
  return request.patch(endpoints.getSkill(variables.id), {
    expectedVersion: variables.expectedVersion,
    ...variables.payload,
  });
}

export function deleteSkill(id: string): Promise<sk.TDeleteSkillResponse> {
  return request.delete(endpoints.getSkill(id));
}

/* Artifact library */
export function listArtifacts(params?: ex.TArtifactListParams): Promise<ex.TArtifactList> {
  return request.get(endpoints.artifacts(params));
}

export function createArtifact(payload: ex.TCreateArtifact): Promise<ex.TArtifactDetail> {
  return request.post(endpoints.artifacts(), payload);
}

export function copyArtifact(id: string, payload: ex.TCopyArtifact): Promise<ex.TArtifactDetail> {
  return request.post(endpoints.artifactCopy(id), payload);
}

export function getArtifact(id: string): Promise<ex.TArtifactView> {
  return request.get(endpoints.artifact(id));
}

export function updateArtifact(id: string, payload: ex.TUpdateArtifact): Promise<ex.TArtifact> {
  return request.patch(endpoints.artifact(id), payload);
}

export function archiveArtifact(id: string, archived: boolean): Promise<ex.TArtifact> {
  const url = endpoints.artifactArchive(id);
  return archived ? request.post(url) : request.delete(url);
}

export function deleteArtifact(id: string): Promise<void> {
  return request.delete(endpoints.artifact(id));
}

/** The answers come line by line as they are ready, each a `TLiveLine`. */
export function runArtifactCalls(
  id: string,
  number: number,
  payload: ex.TLiveRequest,
  signal: AbortSignal,
): Promise<Response> {
  return request.authenticatedFetch(endpoints.artifactCalls(id, number), {
    signal,
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json' },
  });
}

/** What the person has to be asked before the page of this version may call anything. */
export function getArtifactQuestion(id: string, number: number): Promise<ex.TLiveQuestion> {
  return request.get(endpoints.artifactQuestion(id, number));
}

export function answerArtifactQuestion(
  id: string,
  number: number,
  payload: ex.TLiveConsent,
): Promise<ex.TLiveQuestion> {
  return request.post(endpoints.artifactQuestion(id, number), payload);
}

/** Takes back everything the person has allowed the pages of this artifact, if they are `user`. */
export function withdrawArtifactConsent(id: string, user: string): Promise<ex.TLiveWithdrawal> {
  return request.deleteWithOptions(endpoints.artifactConsent(id), { data: { user } });
}

/** Null when the artifact has no public link. */
export function getArtifactLink(id: string): Promise<ex.TArtifactLinkState> {
  return request.get(endpoints.artifactLink(id));
}

/** The places of a version that visitors would see empty, for people who may share it. */
export function getArtifactHidden(
  id: string,
  version: ex.TArtifactVersionRef,
): Promise<ex.TArtifactHiddenPlaces> {
  return request.get(endpoints.artifactHidden(id, version));
}

export function saveArtifactLink(
  id: string,
  payload: ex.TSaveArtifactLink,
): Promise<ex.TArtifactLink> {
  return request.put(endpoints.artifactLink(id), payload);
}

export function withdrawArtifactLink(id: string): Promise<{ withdrawn: boolean }> {
  return request.delete(endpoints.artifactLink(id));
}

/** Without sign-in. */
export function getPublicArtifact(linkId: string): Promise<ex.TPublicArtifact> {
  return request.get(endpoints.publicArtifact(linkId));
}

export function getChatArtifacts(
  conversationId: string,
  targetMessageId?: string,
): Promise<ex.TChatArtifacts> {
  return request.get(endpoints.chatArtifacts(conversationId, targetMessageId));
}

export function getSharedArtifact(
  shareId: string,
  artifactId: string,
  version: number,
): Promise<ex.TPublicArtifact> {
  return request.get(endpoints.sharedArtifact(shareId, artifactId, version));
}

/** Exchanges the ticket of a place in a page for what this person may see there. */
export function openArtifactEmbed(ticket: string): Promise<ex.TArtifactSlot> {
  return request.post(endpoints.artifactEmbeds(), { ticket });
}

/** The same for a visitor of the public link that shows the page. */
export function openPublicEmbed(linkId: string, ticket: string): Promise<ex.TArtifactSlot> {
  return request.post(endpoints.publicArtifactEmbeds(linkId), { ticket });
}

/** The same for a reader of the shared chat that shows it. */
export function openSharedEmbed(shareId: string, ticket: string): Promise<ex.TArtifactSlot> {
  return request.post(endpoints.sharedArtifactEmbeds(shareId), { ticket });
}

/** A check that takes this long is given up, so that the next one can ask. */
const CHECK_TIMEOUT_MS = 10_000;

export function checkPublicArtifact(
  linkId: string,
  shown: ex.TArtifactCheckRequest,
): Promise<ex.TArtifactCheck> {
  return request.post(endpoints.publicArtifactCheck(linkId), shown, { timeout: CHECK_TIMEOUT_MS });
}

export function checkSharedArtifact(
  shareId: string,
  artifactId: string,
  version: number,
  shown: ex.TArtifactCheckRequest,
): Promise<ex.TArtifactCheck> {
  return request.post(endpoints.sharedArtifactCheck(shareId, artifactId, version), shown, {
    timeout: CHECK_TIMEOUT_MS,
  });
}

export function listArtifactVersions(
  id: string,
  params?: ex.TArtifactVersionListParams,
): Promise<ex.TArtifactVersionList> {
  return request.get(endpoints.artifactVersions(id, params));
}

export function publishArtifact(
  id: string,
  payload: ex.TPublishArtifact,
): Promise<ex.TArtifactDetail> {
  return request.post(endpoints.artifactVersions(id), payload);
}

export function getArtifactVersion(id: string, number: number): Promise<ex.TArtifactDetail> {
  return request.get(endpoints.artifactVersion(id, number));
}

export function getArtifactAddress(
  id: string,
  version: ex.TArtifactVersionRef,
): Promise<ex.TArtifactAddress> {
  return request.get(endpoints.artifactView(id, version));
}

/** `null` clears the label. */
export function labelArtifactVersion(
  id: string,
  number: number,
  label: string | null,
): Promise<ex.TArtifactVersion> {
  return request.patch(endpoints.artifactVersion(id, number), { label });
}

export function reportArtifact(
  id: string,
  number: number,
  report: ex.TArtifactReport | ex.TArtifactDecline,
): Promise<void> {
  return request.post(endpoints.artifactReport(id, number), report);
}

export function saveArtifactMarkup(
  id: string,
  number: number,
  markup: ex.TArtifactMarkup,
): Promise<ex.TSavedArtifactMarkup> {
  return request.post(endpoints.artifactMarkup(id, number), markup);
}

export function getArtifactNotes(id: string): Promise<ex.TArtifactNoteList> {
  return request.get(endpoints.artifactNotes(id));
}

export function keepArtifactNotes(
  id: string,
  number: number,
  notes: ex.TKeepArtifactNotes,
): Promise<ex.TArtifactNoteList> {
  return request.post(endpoints.artifactVersionNotes(id, number), notes);
}

/** Whether notes on the artifact show who wrote them. */
export function nameArtifactNotes(id: string, isNamed: boolean): Promise<ex.TArtifact> {
  return request.put(endpoints.artifactNoteNames(id), { isNamed });
}

export function deleteArtifactNote(id: string, noteId: string): Promise<void> {
  return request.delete(endpoints.artifactNote(id, noteId));
}

export function getArtifactFile(id: string, number: number, path: string): Promise<Blob> {
  return request.get(endpoints.artifactFile(id, number, path), { responseType: 'blob' });
}

export function listSkillFiles(skillId: string): Promise<sk.TListSkillFilesResponse> {
  return request.get(endpoints.skillFiles(skillId));
}

export function uploadSkillFile(skillId: string, formData: FormData): Promise<sk.TSkillFile> {
  const relativePath = formData.get('relativePath');
  // Conditional edits use a new route: older servers must reject the request,
  // not silently ignore expectedFileId and perform an unconditional replacement.
  if (formData.has('expectedFileId') && typeof relativePath === 'string') {
    return request.postMultiPart(endpoints.skillFile(skillId, relativePath), formData);
  }
  return request.postMultiPart(endpoints.skillFiles(skillId), formData);
}

/**
 * Import a skill from a .md, .zip, or .skill file. The backend extracts the
 * archive, creates the skill from SKILL.md, and persists all additional files.
 * Single HTTP request — no client-side zip processing needed.
 */
export function importGitHubSkill(
  input: sk.GitHubSkillSource,
): Promise<sk.TSkill | sk.GitHubSkillChoices> {
  return request.post(endpoints.importGitHubSkill(), input);
}

export function importSkill(formData: FormData): Promise<sk.TSkill> {
  return request.postMultiPart(endpoints.importSkill(), formData);
}

export function getSkillFileContent(
  skillId: string,
  relativePath: string,
): Promise<sk.TSkillFileContentResponse> {
  return request.get(endpoints.skillFile(skillId, relativePath));
}

export function deleteSkillFile(
  skillId: string,
  relativePath: string,
): Promise<sk.TDeleteSkillFileResponse> {
  return request.delete(endpoints.skillFile(skillId, relativePath));
}

export function listSkillRevisions(skillId: string): Promise<sk.TSkillRevisionsResponse> {
  return request.get(endpoints.skillRevisions(skillId));
}

export function getSkillRevision(skillId: string, revisionId: string): Promise<sk.TSkillRevision> {
  return request.get(endpoints.skillRevision(skillId, revisionId));
}

/** Writes the revision's content back to the skill; resolves to the updated skill. */
export function restoreSkillRevision(
  variables: sk.TRestoreSkillRevisionVariables,
): Promise<sk.TUpdateSkillResponse> {
  return request.post(endpoints.restoreSkillRevision(variables.skillId, variables.revisionId), {
    expectedVersion: variables.expectedVersion,
  });
}

export function deleteSkillRevision(skillId: string, revisionId: string): Promise<void> {
  return request.delete(endpoints.skillRevision(skillId, revisionId));
}

export function listSkillSuggestions(skillId: string): Promise<sk.TSkillSuggestionsResponse> {
  return request.get(endpoints.skillSuggestions(skillId));
}

export function getSkillSuggestion(
  skillId: string,
  suggestionId: string,
): Promise<sk.TSkillSuggestionRecord> {
  return request.get(endpoints.skillSuggestion(skillId, suggestionId));
}

/** Applies the suggestion if the skill is still at the version it was made against. */
export function approveSkillSuggestion(
  skillId: string,
  suggestionId: string,
): Promise<sk.TUpdateSkillResponse> {
  return request.post(endpoints.approveSkillSuggestion(skillId, suggestionId), {});
}

export function dismissSkillSuggestion(skillId: string, suggestionId: string): Promise<void> {
  return request.delete(endpoints.skillSuggestion(skillId, suggestionId));
}

/* -------------------------------------------------------------------------- */
/* Skill Tree (nodes) — phase 2 backend                                       */
/* -------------------------------------------------------------------------- */
/* These were introduced by the original UI PR and are shipped as stubs in    */
/* phase 1 so the tree UI compiles. Each resolves with empty/no-op data until */
/* the backend persists a folder hierarchy. The call surface matches what the */
/* tree hooks expect so wiring real endpoints later is a one-line swap.       */

export const getSkillTree = (_skillId: string): Promise<t.TSkillTreeResponse> => {
  return Promise.resolve({ nodes: [] });
};

export const createSkillNode = (
  skillId: string,
  data: FormData | t.TCreateSkillNodeRequest,
): Promise<t.TSkillNode> => {
  const name = data instanceof FormData ? (data.get('name') as string) || 'untitled' : data.name;
  const type = data instanceof FormData ? 'file' : data.type;
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: `pending-${now}`,
    skillId,
    parentId: null,
    type,
    name,
    order: 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

export const updateSkillNode = (variables: {
  skillId: string;
  nodeId: string;
  data: t.TUpdateSkillNodeRequest;
}): Promise<t.TSkillNode> => {
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: variables.nodeId,
    skillId: variables.skillId,
    parentId: variables.data.parentId ?? null,
    type: 'file',
    name: variables.data.name ?? '',
    order: variables.data.order ?? 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

export const deleteSkillNode = (_variables: { skillId: string; nodeId: string }): Promise<void> => {
  return Promise.resolve();
};

export const getSkillNodeContent = (_variables: {
  skillId: string;
  nodeId: string;
}): Promise<{ content: string; mimeType: string }> => {
  return Promise.resolve({ content: '', mimeType: 'text/plain' });
};

export const updateSkillNodeContent = (variables: {
  skillId: string;
  nodeId: string;
  content: string;
}): Promise<t.TSkillNode> => {
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: variables.nodeId,
    skillId: variables.skillId,
    parentId: null,
    type: 'file',
    name: '',
    order: 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

export function getGitHubSkillSyncStatus(): Promise<sk.TGitHubSkillSyncStatusResponse> {
  return request.get(endpoints.adminSkillsSyncStatus());
}

export function runGitHubSkillSync(): Promise<sk.TGitHubSkillSyncManualRunResponse> {
  return request.post(endpoints.adminSkillsSyncRun());
}

export function setGitHubSkillSyncCredential(variables: {
  credentialKey: string;
  token: string;
}): Promise<sk.TGitHubSkillSyncCredentialSummary> {
  return request.put(endpoints.adminSkillsSyncCredential(variables.credentialKey), {
    token: variables.token,
  } satisfies sk.TGitHubSkillSyncCredentialUpdateRequest);
}

export function deleteGitHubSkillSyncCredential(
  credentialKey: string,
): Promise<{ credentialKey: string; deleted: boolean }> {
  return request.delete(endpoints.adminSkillsSyncCredential(credentialKey));
}

/* Dead letters of the agent trigger queue (admin) */
export function listDeadLetters(params?: DeadLetterParams): Promise<DeadLetterPage> {
  return request.get(endpoints.adminDeadLetters(params));
}

export function requeueDeadLetter(id: string): Promise<DeadLetterRequeued> {
  return request.post(endpoints.adminDeadLetterRequeue(id));
}

export function dismissDeadLetter(id: string): Promise<DeadLetterDismissed> {
  return request.delete(endpoints.adminDeadLetter(id));
}

/* Connections of agent events (admin) */
export function listEventConnections(): Promise<AdminConnections> {
  return request.get(endpoints.adminEventConnections());
}

export function installEventConnection(): Promise<ConnectionInstall> {
  return request.post(endpoints.adminEventConnectionInstall());
}

export function bindEventConnection(body: ConnectionBindRequest): Promise<AdminConnection> {
  return request.post(endpoints.adminEventConnections(), body);
}

export function markEventConnection(
  id: string,
  body: ConnectionMarkRequest,
): Promise<AdminConnection> {
  return request.patch(endpoints.adminEventConnection(id), body);
}

export function removeEventConnection(id: string): Promise<ConnectionRemoved> {
  return request.delete(endpoints.adminEventConnection(id));
}

/* Roles */
export function listRoles(): Promise<q.ListRolesResponse> {
  return request.get(`${endpoints.adminRoles()}?limit=200`);
}

export function getRole(roleName: string): Promise<r.TRole> {
  return request.get(endpoints.getRole(roleName));
}

export function updatePromptPermissions(
  variables: m.UpdatePromptPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updatePromptPermissions(variables.roleName), variables.updates);
}

export function updateAgentPermissions(
  variables: m.UpdateAgentPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateAgentPermissions(variables.roleName), variables.updates);
}

export function updateMemoryPermissions(
  variables: m.UpdateMemoryPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMemoryPermissions(variables.roleName), variables.updates);
}

export function updatePeoplePickerPermissions(
  variables: m.UpdatePeoplePickerPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(
    endpoints.updatePeoplePickerPermissions(variables.roleName),
    variables.updates,
  );
}

export function updateMCPServersPermissions(
  variables: m.UpdateMCPServersPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMCPServersPermissions(variables.roleName), variables.updates);
}

export function updateRemoteAgentsPermissions(
  variables: m.UpdateRemoteAgentsPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(
    endpoints.updateRemoteAgentsPermissions(variables.roleName),
    variables.updates,
  );
}

export function updateMarketplacePermissions(
  variables: m.UpdateMarketplacePermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMarketplacePermissions(variables.roleName), variables.updates);
}

export function updateSkillPermissions(
  variables: m.UpdateSkillPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateSkillPermissions(variables.roleName), variables.updates);
}

/* Tags */
export function getConversationTags(): Promise<t.TConversationTagsResponse> {
  return request.get(endpoints.conversationTags());
}

export function createConversationTag(
  payload: t.TConversationTagRequest,
): Promise<t.TConversationTagResponse> {
  return request.post(endpoints.conversationTags(), payload);
}

export function updateConversationTag(
  tag: string,
  payload: t.TConversationTagRequest,
): Promise<t.TConversationTagResponse> {
  return request.put(endpoints.conversationTags(tag), payload);
}
export function deleteConversationTag(tag: string): Promise<t.TConversationTagResponse> {
  return request.delete(endpoints.conversationTags(tag));
}

export function addTagToConversation(
  conversationId: string,
  payload: t.TTagConversationRequest,
): Promise<t.TTagConversationResponse> {
  return request.put(endpoints.addTagToConversation(conversationId), payload);
}
export function healthCheck(): Promise<string> {
  return request.get(endpoints.health());
}

export function getUserTerms(): Promise<t.TUserTermsResponse> {
  return request.get(endpoints.userTerms());
}

export function acceptTerms(): Promise<t.TAcceptTermsResponse> {
  return request.post(endpoints.acceptUserTerms());
}

export function getBanner(): Promise<t.TBannerResponse> {
  return request.get(endpoints.banner());
}

/** Keeps with the message that its reader finds a tool call's result fine. */
export function acceptRating(
  conversationId: string,
  messageId: string,
  payload: t.TAcceptRatingRequest,
): Promise<void> {
  return request.put(endpoints.toolRating(conversationId, messageId), payload);
}

export function updateFeedback(
  conversationId: string,
  messageId: string,
  payload: t.TUpdateFeedbackRequest,
): Promise<t.TUpdateFeedbackResponse> {
  return request.put(endpoints.feedback(conversationId, messageId), payload);
}

// 2FA
export function enableTwoFactor(payload?: t.TEnable2FARequest): Promise<t.TEnable2FAResponse> {
  return request.post(endpoints.enableTwoFactor(), payload);
}

export function enableTwoFactorSetup(
  payload: t.TEnable2FASetupRequest,
): Promise<t.TEnable2FAResponse> {
  return request.post(endpoints.enableTwoFactorSetup(), payload);
}

export function confirmTwoFactorSetup(
  payload: t.TConfirm2FASetupRequest,
): Promise<t.TConfirm2FASetupResponse> {
  return request.post(endpoints.confirmTwoFactorSetup(), payload);
}

export function acknowledgeTwoFactorSetup(
  payload: t.TAcknowledge2FASetupRequest,
): Promise<t.TAcknowledge2FASetupResponse> {
  return request.post(endpoints.acknowledgeTwoFactorSetup(), payload);
}

export function finalizeTwoFactorSetup(
  payload: t.TFinalize2FASetupRequest,
): Promise<t.TFinalize2FASetupResponse> {
  return request.post(endpoints.finalizeTwoFactorSetup(), payload);
}

export function cancelTwoFactorSetup(
  payload: t.TCancel2FASetupRequest,
): Promise<t.TCancel2FASetupResponse> {
  return request.post(endpoints.cancelTwoFactorSetup(), payload);
}

export function verifyTwoFactor(payload: t.TVerify2FARequest): Promise<t.TVerify2FAResponse> {
  return request.post(endpoints.verifyTwoFactor(), payload);
}

export function confirmTwoFactor(payload: t.TVerify2FARequest): Promise<t.TConfirm2FAResponse> {
  return request.post(endpoints.confirmTwoFactor(), payload);
}

export function disableTwoFactor(payload?: t.TDisable2FARequest): Promise<t.TDisable2FAResponse> {
  return request.post(endpoints.disableTwoFactor(), payload);
}

export function regenerateBackupCodes(
  payload?: t.TRegenerateBackupCodesRequest,
): Promise<t.TRegenerateBackupCodesResponse> {
  return request.post(endpoints.regenerateBackupCodes(), payload);
}

export function verifyTwoFactorTemp(
  payload: t.TVerify2FATempRequest,
): Promise<t.TVerify2FATempResponse> {
  return request.post(endpoints.verifyTwoFactorTemp(), payload);
}

// Passkeys (WebAuthn)
export function getPasskeys(): Promise<t.TPasskeysResponse> {
  return request.get(endpoints.passkeys());
}

export function getPasskeyRegistrationOptions(
  payload: t.TPasskeyRegistrationOptionsRequest,
): Promise<t.TPasskeyCreationOptions> {
  return request.post(endpoints.passkeyRegistrationOptions(), payload);
}

export function verifyPasskeyRegistration(
  payload: t.TVerifyPasskeyRegistrationRequest,
): Promise<t.TPasskeyResponse> {
  return request.post(endpoints.passkeyRegistrationVerify(), payload);
}

export function getPasskeyLoginOptions(): Promise<t.TPasskeyAuthenticationOptionsResponse> {
  return request.post(endpoints.passkeyLoginOptions(), {});
}

export function verifyPasskeyLogin(
  payload: t.TVerifyPasskeyLoginRequest,
): Promise<t.TLoginResponse> {
  return request.post(endpoints.passkeyLoginVerify(), payload);
}

export function renamePasskey({
  passkeyId,
  name,
}: t.TRenamePasskeyRequest): Promise<t.TPasskeyResponse> {
  return request.patch(endpoints.passkey(passkeyId), { name });
}

export function deletePasskey({
  passkeyId,
  password,
}: t.TDeletePasskeyRequest): Promise<{ message: string }> {
  return request.deleteWithOptions(endpoints.passkey(passkeyId), { data: { password } });
}

/* pwc_tars personal memory */
export const clearTarsMemories = (): Promise<{ cleared: boolean }> => {
  return request.delete(endpoints.tarsMemories());
};

export const getTarsMemories = (): Promise<{ memories: TTarsMemory[]; disabled?: boolean }> => {
  return request.get(endpoints.tarsMemories());
};

export const createTarsMemory = (content: string): Promise<{ memory: TTarsMemory }> => {
  return request.post(endpoints.tarsMemories(), { content });
};

export const updateTarsMemory = (id: string, content: string): Promise<{ memory: TTarsMemory }> => {
  return request.put(endpoints.tarsMemory(id), { content });
};

export const updateTarsMemoryPreferences = (preferences: {
  memoryAutoUpdate: boolean;
}): Promise<{ preferences: { memoryAutoUpdate: boolean } }> => {
  return request.patch(endpoints.tarsMemoryPreferences(), preferences);
};

export const deleteTarsMemory = (id: string): Promise<{ id: string }> => {
  return request.delete(endpoints.tarsMemory(id));
};

/* Memories */
export const getMemories = (): Promise<q.MemoriesResponse> => {
  return request.get(endpoints.memories());
};

export const deleteMemory = (key: string, agentId?: string): Promise<q.DeleteMemoryResponse> => {
  return request.delete(endpoints.memory(key, agentId));
};

export const deleteMemoryById = (id: string, agentId?: string): Promise<q.DeleteMemoryResponse> => {
  return request.delete(endpoints.memoryById(id, agentId));
};

export const updateMemory = (
  key: string,
  value: string,
  originalKey?: string,
  agentId?: string,
): Promise<q.UpdateMemoryResponse> => {
  return request.patch(endpoints.memory(originalKey || key, agentId), {
    key,
    value,
  });
};

export const updateMemoryById = (
  id: string,
  value: string,
  key?: string,
  agentId?: string,
): Promise<q.UpdateMemoryResponse> => {
  return request.patch(endpoints.memoryById(id, agentId), {
    value,
    ...(key ? { key } : {}),
  });
};

export const updateMemoryPreferences = (preferences: {
  memories: boolean;
}): Promise<{ updated: boolean; preferences: { memories: boolean } }> => {
  return request.patch(endpoints.memoryPreferences(), preferences);
};

export const createMemory = (data: {
  key: string;
  value: string;
  agentId?: string;
}): Promise<{ created: boolean; memory: q.TUserMemory }> => {
  return request.post(endpoints.memories(), data);
};

export function searchPrincipals(
  params: q.PrincipalSearchParams,
): Promise<q.PrincipalSearchResponse> {
  return request.get(endpoints.searchPrincipals(params));
}

export function getPrincipalDirectory(): Promise<q.PrincipalDirectoryResponse> {
  return request.get(endpoints.principalDirectory());
}

export function getAccessRoles(
  resourceType: permissions.ResourceType,
): Promise<q.AccessRolesResponse> {
  return request.get(endpoints.getAccessRoles(resourceType));
}

export function getResourcePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
): Promise<permissions.TGetResourcePermissionsResponse> {
  return request.get(endpoints.getResourcePermissions(resourceType, resourceId));
}

export function updateResourcePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
  data: permissions.TUpdateResourcePermissionsRequest,
): Promise<permissions.TUpdateResourcePermissionsResponse> {
  return request.put(endpoints.updateResourcePermissions(resourceType, resourceId), data);
}

export function getEffectivePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
): Promise<permissions.TEffectivePermissionsResponse> {
  return request.get(endpoints.getEffectivePermissions(resourceType, resourceId));
}

export function getAllEffectivePermissions(
  resourceType: permissions.ResourceType,
): Promise<permissions.TAllEffectivePermissionsResponse> {
  return request.get(endpoints.getAllEffectivePermissions(resourceType));
}

// SharePoint Graph API Token
export function downloadSharePointFile(driveId: string, itemId: string, signal: AbortSignal) {
  return request.authenticatedFetch(endpoints.sharePointDownload(driveId, itemId), { signal });
}

export function getGraphApiToken(params: q.GraphTokenParams): Promise<q.GraphTokenResponse> {
  return request.get(endpoints.graphToken(params.scopes));
}

/* Active Jobs */
export interface ActiveJobsResponse {
  activeJobIds: string[];
  /** The chats that runs without a stream the page can follow write into, with their ids. */
  answering?: Record<string, string[]>;
  /** Of the chat asked about. Absent when none was, or when it cannot be read at the moment. */
  scheduled?: sch.TScheduledChat;
}

export const getActiveJobs = (params?: { scheduled?: string }): Promise<ActiveJobsResponse> => {
  return request.get(endpoints.activeJobs(params));
};

export function getScheduleMCPConsent(id: string): Promise<RunGrantView> {
  return request.get(endpoints.scheduleMCPConsent(id));
}
export function getScheduleMCPOffer(
  agentId: string,
  options?: { scheduleId?: string; codeWorkspaces?: CodeWorkspaceSelection[] | null },
): Promise<RunGrantView> {
  return request.post(endpoints.scheduleMCPOffer(), { agent_id: agentId, ...options });
}
export function confirmScheduleMCPConsent(
  id: string,
  payload: ConfirmRunGrant,
): Promise<RunGrantView> {
  return request.post(endpoints.scheduleMCPConsent(id), payload);
}
export function revokeScheduleMCPConsent(id: string, expectedRevision: string): Promise<void> {
  return request.deleteWithOptions(endpoints.scheduleMCPConsent(id), {
    data: { expectedRevision },
  });
}

export function getApiKeyMCPConsent(id: string, agentId: string): Promise<RunGrantView> {
  return request.get(endpoints.apiKeyMCPConsent(id, agentId));
}
export function confirmApiKeyMCPConsent(
  id: string,
  agentId: string,
  payload: ConfirmRunGrant,
): Promise<RunGrantView> {
  return request.post(endpoints.apiKeyMCPConsent(id, agentId), payload);
}
export function revokeApiKeyMCPConsent(
  id: string,
  agentId: string,
  expectedRevision: string,
): Promise<void> {
  return request.deleteWithOptions(endpoints.apiKeyMCPConsent(id, agentId), {
    data: { expectedRevision },
  });
}

export function getAgentEventConnections(): Promise<ConnectionChoicesResponse> {
  return request.get(endpoints.agentEventConnections());
}
export function getAgentEventSubscriptions(agentId?: string): Promise<SubscriptionsResponse> {
  return request.get(endpoints.agentEventSubscriptions(agentId));
}
export function createAgentEventSubscription(
  payload: SubscriptionCreateInput,
): Promise<Subscription> {
  return request.post(endpoints.agentEventSubscriptions(), payload);
}
export function updateAgentEventSubscription(
  id: string,
  payload: SubscriptionUpdateInput,
): Promise<Subscription> {
  return request.patch(endpoints.agentEventSubscription(id), payload);
}
export function deleteAgentEventSubscription(id: string): Promise<void> {
  return request.delete(endpoints.agentEventSubscription(id));
}
export function getAgentEventWatches(conversationId: string): Promise<WatchesResponse> {
  return request.get(endpoints.agentEventWatches(conversationId));
}
export function getAgentEventSubscriptionWatches(subscription: string): Promise<WatchesResponse> {
  return request.get(endpoints.agentEventSubscriptionWatches(subscription));
}
export function deleteAgentEventWatch(id: string): Promise<void> {
  return request.delete(endpoints.agentEventWatch(id));
}
export function getAgentEventSubscriptionRuns(
  id: string,
  limit?: number,
): Promise<SubscriptionRunsResponse> {
  return request.get(endpoints.agentEventSubscriptionRuns(id, limit));
}
export function getAgentEventSubscriptionReceipt(
  id: string,
  key: string,
  options: { signal?: AbortSignal; timeout: number },
): Promise<ManualSubscriptionRun> {
  return request.get(endpoints.agentEventSubscriptionReceipt(id, key), options);
}
/** What the subscription's latest events did, the latest first; `before` pages further back. */
export function getAgentEventSubscriptionActivity(
  id: string,
  before?: string,
): Promise<EventActivityPage> {
  return request.get(endpoints.agentEventSubscriptionActivity(id, before));
}
/** What the latest events did across every subscription the caller owns; `before` pages back. */
export function getAgentEventActivity(before?: string): Promise<EventActivityPage> {
  return request.get(endpoints.agentEventActivity(before));
}
/** What the latest events did across the tenant's subscriptions, for whoever manages events. */
export function getAgentEventSetupActivity(before?: string): Promise<EventActivityPage> {
  return request.get(endpoints.agentEventSetupActivity(before));
}
/** Runs a sample of one event type through the subscription's rules; nothing is started. */
export function runAgentEventSubscription(
  id: string,
  body: SubscriptionRunRequest,
): Promise<SubscriptionRunQueued> {
  return request.post(endpoints.agentEventSubscriptionRun(id), body);
}

export function testAgentEventSubscription(
  id: string,
  body: SubscriptionTestRequest,
): Promise<SubscriptionTestResult> {
  return request.post(endpoints.agentEventSubscriptionTest(id), body);
}
/** The caller's event grants: what the setup surfaces may show them. */
export function getAgentEventSetupAccess(): Promise<EventSetupAccess> {
  return request.get(endpoints.agentEventSetupAccess());
}
export function getAgentEventSetupConnections(): Promise<AdminConnections> {
  return request.get(endpoints.agentEventSetupConnections());
}
export function startAgentEventInstall(
  payload: ConnectionInstallRequest = {},
): Promise<ConnectionInstall> {
  return request.post(endpoints.agentEventSetupInstall(), payload);
}
export function bindAgentEventConnection(payload: ConnectionBindRequest): Promise<AdminConnection> {
  return request.post(endpoints.agentEventSetupConnections(), payload);
}
export function markAgentEventConnection(
  id: string,
  payload: ConnectionMarkRequest,
): Promise<AdminConnection> {
  return request.patch(endpoints.agentEventSetupConnection(id), payload);
}
export function removeAgentEventConnection(id: string): Promise<ConnectionRemoved> {
  return request.delete(endpoints.agentEventSetupConnection(id));
}
export function getAgentEventConnectionUsage(id: string): Promise<ConnectionUsage> {
  return request.get(endpoints.agentEventSetupUsage(id));
}
/** Adds a GitHub token connection owned by the caller. The token is never returned. */
export function createAgentEventTokenConnection(
  payload: ConnectionTokenRequest,
): Promise<AdminConnection> {
  return request.post(endpoints.agentEventSetupTokens(), payload);
}
/** Removes a GitHub token connection the caller may delete, with the webhooks it made. */
export function removeAgentEventTokenConnection(id: string): Promise<ConnectionRemoved> {
  return request.delete(endpoints.agentEventSetupToken(id));
}
/** The tenant's webhook sources. None of them carries a secret. */
export function getAgentEventSources(): Promise<EventSources> {
  return request.get(endpoints.agentEventSetupSources());
}
/** Adds a webhook source; the answer holds its secret, the one time it is shown. */
export function createAgentEventSource(
  payload: EventSourceCreateRequest,
): Promise<EventSourceSecret> {
  return request.post(endpoints.agentEventSetupSources(), payload);
}
/** Gives a source a second secret; the answer holds it, the one time it is shown. */
export function rotateAgentEventSource(id: string): Promise<EventSourceSecret> {
  return request.post(endpoints.agentEventSetupSourceRotate(id));
}
export function retireAgentEventSource(id: string): Promise<EventSource> {
  return request.post(endpoints.agentEventSetupSourceRetire(id));
}
export function removeAgentEventSource(id: string): Promise<ConnectionRemoved> {
  return request.delete(endpoints.agentEventSetupSource(id));
}
/** The tenant's dead letters as whoever holds `read:events` sees them, outside the admin API. */
export function getAgentEventDeadLetters(params?: DeadLetterParams): Promise<DeadLetterPage> {
  return request.get(endpoints.agentEventDeadLetters(params));
}
export function requeueAgentEventDeadLetter(id: string): Promise<DeadLetterRequeued> {
  return request.post(endpoints.agentEventDeadLetterRequeue(id));
}
export function dismissAgentEventDeadLetter(id: string): Promise<DeadLetterDismissed> {
  return request.delete(endpoints.agentEventDeadLetter(id));
}
export function getAgentEventSubscriptionGrant(id: string): Promise<RunGrantView> {
  return request.get(endpoints.agentEventSubscriptionGrant(id));
}
export function getAgentEventSubscriptionOffer(agentId: string): Promise<RunGrantView> {
  return request.post(endpoints.agentEventSubscriptionOffer(), { agentId });
}
export function getAgentEventSubscriptionGrants(): Promise<SubscriptionGrantStates> {
  return request.get(endpoints.agentEventSubscriptionGrants());
}
export function confirmAgentEventSubscriptionGrant(
  id: string,
  payload: ConfirmRunGrant,
): Promise<RunGrantView> {
  return request.post(endpoints.agentEventSubscriptionGrant(id), payload);
}
export function revokeAgentEventSubscriptionGrant(
  id: string,
  expectedRevision: string,
): Promise<void> {
  return request.deleteWithOptions(endpoints.agentEventSubscriptionGrant(id), {
    data: { expectedRevision },
  });
}

export function publishListing(payload: TPublishListingRequest): Promise<TPublishListingResponse> {
  return request.post(endpoints.listingsRoot, payload);
}

export function publishListingVersion(
  listingId: string,
  payload: TPublishVersionRequest,
): Promise<TPublishListingResponse> {
  return request.post(endpoints.listingVersions(listingId), payload);
}

/** Projects and scans a source without storing anything; see `dryRun` on the publish request. */
export function previewListing(payload: TPublishListingRequest): Promise<TPublishPreview> {
  return request.post(endpoints.listingsRoot, { ...payload, dryRun: true });
}

export function previewListingVersion(
  listingId: string,
  payload: TPublishVersionRequest,
): Promise<TPublishPreview> {
  return request.post(endpoints.listingVersions(listingId), { ...payload, dryRun: true });
}
