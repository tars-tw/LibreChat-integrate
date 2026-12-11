import type { TTarsNotificationReply } from 'librechat-data-provider';
import type { TarsQuery } from './client';
import { tarsFetch } from './client';

/** pwc_tars `/api/notification/*` answers `{success, data, message}`; a failure is a 4xx/5xx. */
interface TarsNotificationEnvelope<T> {
  success: boolean;
  data?: T;
  message?: string;
}

type TarsNotificationMethod = 'get' | 'post' | 'put' | 'delete';

export interface TarsNotificationRoute {
  method: TarsNotificationMethod;
  /** Express path under `/notifications`, the same path pwc_tars serves under `/api/notification`. */
  path: string;
  /** Waits on a remote mail server or Teams workflow. */
  slow?: boolean;
}

/**
 * SMTP and Teams tests, and a template test send, wait on the remote mail server or
 * workflow. pwc_tars lets a single SMTP step wait up to 120 seconds (its
 * `MAX_SMTP_TIMEOUT`), so this follows that cap rather than being an operator setting;
 * the nginx in front allows 600.
 */
export const TARS_NOTIFICATION_SLOW_TIMEOUT_MS = 300_000;

/**
 * Every pwc_tars notification endpoint LibreChat relays. Listed rather than matched by a
 * wildcard, so a path pwc_tars adds later is not reachable until it is reviewed here.
 */
export const TARS_NOTIFICATION_ROUTES: readonly TarsNotificationRoute[] = [
  { method: 'get', path: '/overview' },
  { method: 'get', path: '/settings' },
  { method: 'put', path: '/settings' },
  { method: 'get', path: '/events' },
  { method: 'put', path: '/events/:code' },
  { method: 'put', path: '/events/:code/template' },
  { method: 'delete', path: '/events/:code/template' },
  { method: 'post', path: '/events/:code/template/preview' },
  { method: 'get', path: '/channels' },
  { method: 'put', path: '/channels/email' },
  { method: 'delete', path: '/channels/email' },
  { method: 'post', path: '/channels/email/test', slow: true },
  { method: 'post', path: '/channels/teams' },
  { method: 'post', path: '/channels/teams/inspect' },
  { method: 'put', path: '/channels/teams/:id' },
  { method: 'delete', path: '/channels/teams/:id' },
  { method: 'post', path: '/channels/teams/:id/test', slow: true },
  { method: 'post', path: '/channels/teams/:id/confirm' },
  { method: 'get', path: '/rules' },
  { method: 'post', path: '/rules' },
  { method: 'get', path: '/rules/:id' },
  { method: 'put', path: '/rules/:id' },
  { method: 'delete', path: '/rules/:id' },
  { method: 'get', path: '/templates' },
  { method: 'get', path: '/templates/:id' },
  { method: 'post', path: '/templates/:id/preview' },
  { method: 'post', path: '/templates/:id/test', slow: true },
  { method: 'get', path: '/dispatches' },
  { method: 'get', path: '/dispatches/:id' },
  { method: 'post', path: '/dispatches/:id/resend' },
  { method: 'get', path: '/logs' },
];

/** The filters pwc_tars's list endpoints read; anything else in the query is dropped. */
const QUERY_KEYS = [
  'page',
  'page_size',
  'event_code',
  'status',
  'outcome',
  'start',
  'end',
  'keyword',
  'channel_type',
  'channel_id',
  'state',
  'dispatch_id',
  'is_test',
  'scope_type',
  'scope_id',
  'knowledge_base_id',
] as const;

type RequestQuery = Record<string, string | string[] | object | undefined>;

const pickQuery = (query: RequestQuery | undefined): TarsQuery =>
  Object.fromEntries(
    QUERY_KEYS.flatMap((key) => {
      const value = query?.[key];
      return typeof value === 'string' && value !== '' ? [[key, value]] : [];
    }),
  );

const fillPath = (path: string, params: Record<string, string | undefined>): string =>
  path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name] ?? ''));

export interface TarsNotificationRelayRequest {
  /** The acting admin; pwc_tars gates every notification endpoint behind `@admin_required`. */
  tarsId: string;
  params?: Record<string, string | undefined>;
  query?: RequestQuery;
  body?: unknown;
  baseUrl?: string;
}

/**
 * Forwards one request to pwc_tars's notification API as the acting admin and hands
 * back its `data` and `message`. pwc_tars validates every field and words its errors
 * for the admin, so a 4xx reason passes through `tarsErrorReply` unchanged.
 */
export async function relayTarsNotification<T = unknown>(
  route: TarsNotificationRoute,
  { tarsId, params = {}, query, body, baseUrl }: TarsNotificationRelayRequest,
): Promise<TTarsNotificationReply<T>> {
  const reads = route.method === 'get';
  const sendsBody = route.method === 'post' || route.method === 'put';
  const response = await tarsFetch<TarsNotificationEnvelope<T>>(
    `/api/notification${fillPath(route.path, params)}`,
    {
      method: route.method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'DELETE',
      query: reads ? pickQuery(query) : undefined,
      body: sendsBody ? (body ?? {}) : undefined,
      timeoutMs: route.slow ? TARS_NOTIFICATION_SLOW_TIMEOUT_MS : undefined,
      baseUrl,
      asUser: tarsId,
    },
  );
  return { data: response?.data ?? null, message: response?.message };
}

/**
 * A schedule's own notification rule. Unlike the routes above it is not admin-only:
 * pwc_tars lets anyone who manages the schedule's knowledge base read and save it, and
 * keeps the SMTP account and Teams URLs out of what it answers.
 */
const SCHEDULE_NOTIFICATION_ROUTES: Record<'get' | 'put', TarsNotificationRoute> = {
  get: { method: 'get', path: '/schedules/:id' },
  put: { method: 'put', path: '/schedules/:id' },
};

export interface TarsScheduleNotificationRequest {
  /** The acting user; pwc_tars checks they may manage the schedule's knowledge base. */
  tarsId: string;
  scheduleId: string;
  body?: unknown;
  baseUrl?: string;
}

/** Reads or saves the notification rule scoped to one schedule. */
export function relayTarsScheduleNotification<T = unknown>(
  method: 'get' | 'put',
  { tarsId, scheduleId, body, baseUrl }: TarsScheduleNotificationRequest,
): Promise<TTarsNotificationReply<T>> {
  return relayTarsNotification<T>(SCHEDULE_NOTIFICATION_ROUTES[method], {
    tarsId,
    params: { id: scheduleId },
    body,
    baseUrl,
  });
}

const SCHEDULE_NOTIFICATION_OPTIONS_ROUTE: TarsNotificationRoute = {
  method: 'get',
  path: '/schedules/options',
};

export interface TarsScheduleNotificationOptionsRequest {
  /** The acting user; pwc_tars checks they may manage the knowledge base. */
  tarsId: string;
  knowledgeBaseId: string;
  baseUrl?: string;
}

/**
 * What a schedule's notification settings start from before the schedule exists, read by
 * the knowledge base it will belong to: the same shape, with no schedule and no rule. The
 * settings are saved through {@link relayTarsScheduleNotification} once it is created.
 */
export function relayTarsScheduleNotificationOptions<T = unknown>({
  tarsId,
  knowledgeBaseId,
  baseUrl,
}: TarsScheduleNotificationOptionsRequest): Promise<TTarsNotificationReply<T>> {
  return relayTarsNotification<T>(SCHEDULE_NOTIFICATION_OPTIONS_ROUTE, {
    tarsId,
    query: { knowledge_base_id: knowledgeBaseId },
    baseUrl,
  });
}
