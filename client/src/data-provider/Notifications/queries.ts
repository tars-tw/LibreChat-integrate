import { useQuery } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import type {
  TTarsNotificationRule,
  TTarsScheduleNotification,
  TTarsNotificationEvent,
  TTarsScheduleNotificationOptions,
  TTarsNotificationReply,
  TTarsNotificationLogPage,
  TTarsNotificationPreview,
  TTarsNotificationChannels,
  TTarsNotificationOverview,
  TTarsNotificationTemplate,
  TTarsNotificationLogFilter,
  TTarsNotificationRuleFilter,
  TTarsNotificationDispatchPage,
  TTarsNotificationDispatchFilter,
  TTarsNotificationDispatchDetail,
  TTarsNotificationTemplateDetail,
  TTarsNotificationTemplateContent,
} from 'librechat-data-provider';
import type { QueryKey, QueryObserverResult } from '@tanstack/react-query';

type Fetch<T> = () => Promise<TTarsNotificationReply<T>>;

/**
 * Every 通知設定 read hangs under `[QueryKeys.tarsNotifications]`, so one invalidation
 * after a change refreshes the cards, channels, rules and records together. The page
 * is admin-only and changes only through itself, so a focus or reconnect does not refetch.
 */
function useNotificationQuery<T>(
  key: QueryKey,
  fetch: Fetch<T>,
  options: {
    enabled?: boolean;
    keepPreviousData?: boolean;
    retry?: boolean;
    refetchInterval?: (data: T | null | undefined) => number | false;
  } = {},
): QueryObserverResult<T | null> {
  return useQuery<TTarsNotificationReply<T>, unknown, T | null>(
    [QueryKeys.tarsNotifications, ...key],
    fetch,
    {
      select: (reply) => reply.data,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      ...options,
    },
  );
}

export const useTarsNotificationOverviewQuery = () =>
  useNotificationQuery<TTarsNotificationOverview>(['overview'], () =>
    dataService.getTarsNotificationOverview(),
  );

export const useTarsNotificationEventsQuery = () =>
  useNotificationQuery<TTarsNotificationEvent[]>(['events'], () =>
    dataService.getTarsNotificationEvents(),
  );

export const useTarsNotificationChannelsQuery = () =>
  useNotificationQuery<TTarsNotificationChannels>(['channels'], () =>
    dataService.getTarsNotificationChannels(),
  );

export const useTarsNotificationRulesQuery = (filter: TTarsNotificationRuleFilter = {}) =>
  useNotificationQuery<TTarsNotificationRule[]>(['rules', filter], () =>
    dataService.getTarsNotificationRules(filter),
  );

export const useTarsNotificationTemplatesQuery = () =>
  useNotificationQuery<TTarsNotificationTemplate[]>(['templates'], () =>
    dataService.getTarsNotificationTemplates(),
  );

export const useTarsNotificationTemplateQuery = (id: string | null) =>
  useNotificationQuery<TTarsNotificationTemplateDetail>(
    ['template', id],
    () => dataService.getTarsNotificationTemplate(id ?? ''),
    { enabled: id != null },
  );

/**
 * Rendered from the template's sample values, with `variables` laid over them (to show
 * another result); a POST on pwc_tars, but it changes nothing.
 */
export const useTarsNotificationPreviewQuery = (
  id: string | null,
  variables?: Record<string, string | string[]>,
) =>
  useNotificationQuery<TTarsNotificationPreview>(
    ['preview', id, variables ?? null],
    () => dataService.previewTarsNotificationTemplate(id ?? '', variables),
    { enabled: id != null, keepPreviousData: true },
  );

/**
 * Template content being edited, rendered without saving. pwc_tars checks it on every
 * render and answers 400 with the `field` at fault, which is the editor's live check, so a
 * refusal is not retried; the last good preview stays on screen meanwhile.
 */
export const useTarsNotificationDraftPreviewQuery = (
  code: string,
  content: TTarsNotificationTemplateContent | null,
  variables?: Record<string, string | string[]>,
) =>
  useNotificationQuery<TTarsNotificationPreview>(
    ['draft-preview', code, content, variables ?? null],
    () =>
      dataService.previewTarsNotificationDraft(
        code,
        content as TTarsNotificationTemplateContent,
        variables,
      ),
    { enabled: content != null, keepPreviousData: true, retry: false },
  );

/** The lists are read again every few seconds while a row on show is still being sent. */
const RECORD_POLL_MS = 5000;

export const useTarsNotificationDispatchesQuery = (filter: TTarsNotificationDispatchFilter) =>
  useNotificationQuery<TTarsNotificationDispatchPage>(
    ['dispatches', filter],
    () => dataService.getTarsNotificationDispatches(filter),
    {
      keepPreviousData: true,
      refetchInterval: (data) =>
        data?.items.some((item) => item.status === 'pending' || item.status === 'sending')
          ? RECORD_POLL_MS
          : false,
    },
  );

/** While one is still being sent (a resend included) it is read again every few seconds. */
export const useTarsNotificationDispatchQuery = (id: string | null) =>
  useNotificationQuery<TTarsNotificationDispatchDetail>(
    ['dispatch', id],
    () => dataService.getTarsNotificationDispatch(id ?? ''),
    {
      enabled: id != null,
      refetchInterval: (data) =>
        data?.status === 'pending' || data?.status === 'sending' ? 3000 : false,
    },
  );

export const useTarsNotificationLogsQuery = (filter: TTarsNotificationLogFilter) =>
  useNotificationQuery<TTarsNotificationLogPage>(
    ['logs', filter],
    () => dataService.getTarsNotificationLogs(filter),
    {
      keepPreviousData: true,
      refetchInterval: (data) =>
        data?.items.some((item) => item.status === 'pending') ? RECORD_POLL_MS : false,
    },
  );

/**
 * A schedule's own notification settings. Open to whoever manages the schedule's knowledge
 * base, so it lives outside the admin page's key and its one-shot invalidation.
 */
export const useTarsScheduleNotificationQuery = (
  scheduleId: string,
  { enabled = true }: { enabled?: boolean } = {},
): QueryObserverResult<TTarsScheduleNotification | null> =>
  useQuery<
    TTarsNotificationReply<TTarsScheduleNotification>,
    unknown,
    TTarsScheduleNotification | null
  >(
    [QueryKeys.tarsScheduleNotification, scheduleId],
    () => dataService.getTarsScheduleNotification(scheduleId),
    {
      select: (reply) => reply.data,
      refetchOnWindowFocus: false,
      enabled: enabled && scheduleId !== '',
    },
  );

/**
 * The notification settings 新增排程 offers before the schedule exists, for the knowledge
 * base it will belong to. Open to that knowledge base's managers, like the schedule's own.
 */
export const useTarsScheduleNotificationOptionsQuery = (
  knowledgeBaseId: string,
): QueryObserverResult<TTarsScheduleNotificationOptions | null> =>
  useQuery<
    TTarsNotificationReply<TTarsScheduleNotificationOptions>,
    unknown,
    TTarsScheduleNotificationOptions | null
  >(
    [QueryKeys.tarsScheduleNotificationOptions, knowledgeBaseId],
    () => dataService.getTarsScheduleNotificationOptions(knowledgeBaseId),
    {
      select: (reply) => reply.data,
      refetchOnWindowFocus: false,
      enabled: knowledgeBaseId !== '',
    },
  );
