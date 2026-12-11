import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  TTarsEmailChannel,
  TTarsTeamsChannel,
  TTarsTeamsUrlInfo,
  TTarsEmailTestInput,
  TTarsEmailTestResult,
  TTarsTeamsTestResult,
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationReply,
  TTarsEmailChannelInput,
  TTarsTeamsChannelInput,
  TTarsTeamsConfirmResult,
  TTarsNotificationSettings,
  TTarsNotificationRuleInput,
  TTarsScheduleNotification,
  TTarsScheduleNotificationInput,
  TTarsNotificationTemplateDetail,
  TTarsNotificationTemplateContent,
  TTarsNotificationTemplateTestInput,
  TTarsNotificationTemplateTestResult,
} from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';

type Mutation<V, T> = UseMutationResult<TTarsNotificationReply<T>, unknown, V>;

/**
 * Every write refreshes the whole page: a test records its result on the channel and the
 * cards, a rule change moves the counts beside each channel, a resend changes the records.
 * Only reading a Teams URL changes nothing.
 */
function useNotificationMutation<V, T>(
  mutate: (variables: V) => Promise<TTarsNotificationReply<T>>,
  invalidate = true,
): Mutation<V, T> {
  const queryClient = useQueryClient();
  return useMutation(mutate, {
    onSuccess: () => {
      if (invalidate) {
        queryClient.invalidateQueries([QueryKeys.tarsNotifications]);
      }
    },
  });
}

export const useUpdateTarsNotificationSettingsMutation = () =>
  useNotificationMutation<Partial<TTarsNotificationSettings>, TTarsNotificationSettings>((data) =>
    dataService.updateTarsNotificationSettings(data),
  );

export const useSetTarsNotificationEventMutation = () =>
  useNotificationMutation<{ code: string; isEnabled: boolean }, TTarsNotificationEvent>(
    ({ code, isEnabled }) => dataService.setTarsNotificationEventEnabled(code, isEnabled),
  );

export const useSaveTarsEmailChannelMutation = () =>
  useNotificationMutation<TTarsEmailChannelInput, TTarsEmailChannel & { created: boolean }>(
    (data) => dataService.saveTarsEmailChannel(data),
  );

export const useDeleteTarsEmailChannelMutation = () =>
  useNotificationMutation<void, TTarsEmailChannel>(() => dataService.deleteTarsEmailChannel());

export const useTestTarsEmailChannelMutation = () =>
  useNotificationMutation<TTarsEmailTestInput, TTarsEmailTestResult>((data) =>
    dataService.testTarsEmailChannel(data),
  );

export const useSaveTarsTeamsChannelMutation = () =>
  useNotificationMutation<{ id?: string; data: TTarsTeamsChannelInput }, TTarsTeamsChannel>(
    ({ id, data }) =>
      id != null
        ? dataService.updateTarsTeamsChannel(id, data)
        : dataService.createTarsTeamsChannel(data),
  );

export const useDeleteTarsTeamsChannelMutation = () =>
  useNotificationMutation<string, TTarsTeamsChannel>((id) =>
    dataService.deleteTarsTeamsChannel(id),
  );

export const useInspectTarsTeamsUrlMutation = () =>
  useNotificationMutation<string, TTarsTeamsUrlInfo>(
    (url) => dataService.inspectTarsTeamsUrl(url),
    false,
  );

export const useTestTarsTeamsChannelMutation = () =>
  useNotificationMutation<string, TTarsTeamsTestResult>((id) =>
    dataService.testTarsTeamsChannel(id),
  );

export const useConfirmTarsTeamsChannelMutation = () =>
  useNotificationMutation<{ id: string; code: string }, TTarsTeamsConfirmResult>(({ id, code }) =>
    dataService.confirmTarsTeamsChannel(id, code),
  );

export const useSaveTarsNotificationRuleMutation = () =>
  useNotificationMutation<{ id?: string; data: TTarsNotificationRuleInput }, TTarsNotificationRule>(
    ({ id, data }) =>
      id != null
        ? dataService.updateTarsNotificationRule(id, data)
        : dataService.createTarsNotificationRule(data),
  );

export const useDeleteTarsNotificationRuleMutation = () =>
  useNotificationMutation<string, TTarsNotificationRule>((id) =>
    dataService.deleteTarsNotificationRule(id),
  );

export const useTestTarsNotificationTemplateMutation = () =>
  useNotificationMutation<
    { id: string; data: TTarsNotificationTemplateTestInput },
    TTarsNotificationTemplateTestResult
  >(({ id, data }) => dataService.testTarsNotificationTemplate(id, data));

export const useSaveTarsNotificationTemplateMutation = () =>
  useNotificationMutation<
    { code: string; content: TTarsNotificationTemplateContent },
    TTarsNotificationTemplateDetail
  >(({ code, content }) => dataService.saveTarsNotificationTemplate(code, content));

export const useRestoreTarsNotificationTemplateMutation = () =>
  useNotificationMutation<string, TTarsNotificationTemplateDetail>((code) =>
    dataService.restoreTarsNotificationTemplate(code),
  );

export const useResendTarsNotificationMutation = () =>
  useNotificationMutation<{ id: string; logIds?: string[] }, { count: number }>(({ id, logIds }) =>
    dataService.resendTarsNotification(id, logIds),
  );

/**
 * Saves a schedule's own rule. The reply is the schedule's settings as they now stand, so
 * it replaces the cached read; the admin page's rule list changes with it.
 */
export const useSaveTarsScheduleNotificationMutation = () => {
  const queryClient = useQueryClient();
  return useMutation<
    TTarsNotificationReply<TTarsScheduleNotification>,
    unknown,
    { scheduleId: string; data: TTarsScheduleNotificationInput }
  >(({ scheduleId, data }) => dataService.saveTarsScheduleNotification(scheduleId, data), {
    onSuccess: (reply, { scheduleId }) => {
      queryClient.setQueryData([QueryKeys.tarsScheduleNotification, scheduleId], reply);
      queryClient.invalidateQueries([QueryKeys.tarsNotifications]);
    },
  });
};
