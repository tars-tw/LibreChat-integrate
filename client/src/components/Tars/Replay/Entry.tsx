import { useEffect, useRef } from 'react';
import { useStore } from 'jotai';
import { useRecoilCallback } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Spinner, useToastContext } from '@librechat/client';
import { QueryKeys, dataService } from 'librechat-data-provider';
import type {
  TEphemeralAgent,
  TTarsReplayFile,
  TTarsReplaySettings,
} from 'librechat-data-provider';
import type { ReplayCarried, ReplayPlan, ReplayRequest } from './state';
import { ephemeralAgentByConvoId, mcpValuesAtomFamily, mcpToolValuesAtomFamily } from '~/store';
import { handedComposerFilesFamily } from '~/store/handoff';
import { movedReplayAtom, replayAtom } from './state';
import { forgetReplay, readReplay } from './session';
import { replaySwitches } from './switches';
import { composerFiles } from './files';
import { useLocalize } from '~/hooks';
import { setDraft } from '~/utils';

const TITLE_CHARS = 60;

/**
 * Where a replay's tab opens. It first copies the turn's attachments and earlier messages to the
 * reader. With earlier messages it opens the conversation holding them, the question and its
 * attachments waiting in the composer; otherwise it hands the plan to a new chat.
 */
export default function ReplayEntry() {
  const store = useStore();
  const navigate = useNavigate();
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const started = useRef(false);
  const setSwitches = useRecoilCallback(
    ({ set }) =>
      (conversationId: string, switches: TEphemeralAgent) =>
        set(ephemeralAgentByConvoId(conversationId), switches),
    [],
  );

  useEffect(() => {
    /** Once, however often React runs this: StrictMode's remount must not cancel the only request in this tab. */
    if (started.current) {
      return;
    }
    started.current = true;

    const openNewChat = (
      plan: ReplayPlan,
      carried: ReplayCarried,
      files: TTarsReplayFile[] = [],
    ) => {
      store.set(replayAtom, { plan, carried, files });
      /** In the app, so the question is never part of a request. */
      const params = new URLSearchParams({ ...plan.settings, prompt: plan.prompt });
      navigate({ pathname: '/c/new', search: `?${params.toString()}` }, { replace: true });
    };

    const openCopy = async ({ plan, include }: ReplayRequest, memories: number) => {
      const { conversationId, messages, toolCalls, files, fileCount, missingFiles } =
        await dataService.createTarsReplayConversation({
          title: localize('com_ui_tars_replay_history_title', {
            question: plan.prompt.slice(0, TITLE_CHARS),
          }),
          replayOf: plan.messageId,
          settings: plan.settings as TTarsReplaySettings,
          messages: include.history ? plan.history : [],
          tools: include.tools,
          files: include.files,
        });
      const carried = { messages, toolCalls, files: fileCount, memories };
      if (fileCount > 0) {
        queryClient.invalidateQueries([QueryKeys.files]);
      }
      if (missingFiles.length > 0) {
        showToast({
          message: localize('com_ui_tars_replay_files_missing', {
            names: missingFiles.join(localize('com_ui_tars_audit_trace_list_separator')),
          }),
          status: 'warning',
        });
      }
      if (conversationId == null) {
        openNewChat(plan, carried, files);
        return;
      }
      if (files.length > 0) {
        store.set(handedComposerFilesFamily(conversationId), composerFiles(files));
      }
      setSwitches(conversationId, replaySwitches(plan, carried));
      store.set(mcpValuesAtomFamily(conversationId), plan.switches?.mcp ?? []);
      store.set(mcpToolValuesAtomFamily(conversationId), plan.switches?.mcp_tools ?? {});
      store.set(movedReplayAtom, { conversationId, plan, carried });
      setDraft({ id: conversationId, value: plan.prompt });
      forgetReplay();
      queryClient.invalidateQueries([QueryKeys.allConversations]);
      navigate(`/c/${conversationId}`, { replace: true });
    };

    const request = readReplay();
    if (!request) {
      showToast({ message: localize('com_ui_tars_replay_lost'), status: 'error' });
      navigate('/c/new', { replace: true });
      return;
    }
    const { plan, include } = request;
    const memories = include.memory ? plan.memory.length : 0;
    const settingsOnly = { messages: 0, toolCalls: 0, files: 0, memories };
    if (!include.history && !include.files) {
      openNewChat(plan, settingsOnly);
      return;
    }
    openCopy(request, memories).catch(() => {
      showToast({ message: localize('com_ui_tars_replay_copy_failed'), status: 'error' });
      openNewChat(plan, settingsOnly);
    });
  }, [store, navigate, localize, queryClient, showToast, setSwitches]);

  return (
    <div
      role="status"
      className="text-text-secondary flex h-full items-center justify-center gap-2 text-sm"
    >
      <Spinner className="size-4" />
      {localize('com_ui_tars_replay_preparing')}
    </div>
  );
}
