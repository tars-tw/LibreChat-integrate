import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Constants } from 'librechat-data-provider';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import type { ReplayCarried, ReplayPlan } from './state';
import { ephemeralAgentByConvoId, mcpValuesAtomFamily, mcpToolValuesAtomFamily } from '~/store';
import { handedComposerFilesFamily } from '~/store/handoff';
import { useGetStartupConfig } from '~/data-provider';
import { movedReplayAtom, replayAtom } from './state';
import { holdSwitchDefaults } from './defaults';
import { replaySwitches } from './switches';
import { forgetReplay } from './session';
import { composerFiles } from './files';
import { dropPicks } from './usePicks';

const NEW_CHAT_PATH = `/c/${Constants.NEW_CONVO}`;

/**
 * Puts a replayed turn's switches on the new chat once the chat has taken its URL settings, and
 * gives the reader's own defaults back once a conversation has taken those switches over, the
 * reader leaves the new chat without sending, or the tab goes away. Returns the replay while its
 * message is still unsent, in the new chat or in the conversation its earlier messages were
 * copied to.
 */
export default function useReplay(
  conversationId: string,
  sending: boolean,
): {
  pending: { plan: ReplayPlan; carried: ReplayCarried } | null;
  activePlan: ReplayPlan | null;
  dismiss: () => void;
} {
  const store = useStore();
  const [replay, setReplay] = useAtom(replayAtom);
  const [movedReplay, setMovedReplay] = useAtom(movedReplayAtom);
  const [searchParams] = useSearchParams();
  const { data: startupConfig } = useGetStartupConfig();
  const setSwitches = useSetRecoilState(ephemeralAgentByConvoId(Constants.NEW_CONVO));
  const currentSwitches = useRecoilValue(ephemeralAgentByConvoId(conversationId));
  const mcpKey =
    (startupConfig?.modelSpecs?.list?.length ?? 0) > 0
      ? (Constants.spec_defaults_key as string)
      : (Constants.NEW_CONVO as string);
  const [servers, setServers] = useAtom(mcpValuesAtomFamily(mcpKey));
  const [serverTools, setServerTools] = useAtom(mcpToolValuesAtomFamily(mcpKey));

  const handFiles = useSetAtom(handedComposerFilesFamily(Constants.NEW_CONVO as string));

  const isNew = conversationId === Constants.NEW_CONVO;
  /** The chat drops the question from its URL as it takes the settings beside it. */
  const settled = startupConfig != null && !searchParams.has('prompt');
  useEffect(() => {
    if (!replay || replay.restore || !isNew || !settled) {
      return;
    }
    const { switches } = replay.plan;
    const restoreDefaults = holdSwitchDefaults();
    window.addEventListener('pagehide', restoreDefaults);
    if (switches) {
      setServers(switches.mcp ?? []);
      setServerTools(switches.mcp_tools ?? {});
    }
    const replayed = replaySwitches(replay.plan, replay.carried);
    setSwitches((prev) => (switches ? replayed : { ...prev, ...replayed }));
    if (replay.files.length > 0) {
      handFiles(composerFiles(replay.files));
    }
    forgetReplay();
    setReplay({
      ...replay,
      restore: () => {
        window.removeEventListener('pagehide', restoreDefaults);
        setServers(servers);
        setServerTools(serverTools);
        setSwitches(null);
        restoreDefaults();
      },
    });
  }, [
    replay,
    isNew,
    settled,
    servers,
    serverTools,
    setServers,
    setServerTools,
    setSwitches,
    setReplay,
    handFiles,
  ]);

  /** Not before the conversation holds switches of its own: it copies them from the new chat's. */
  const takenOver = !isNew && currentSwitches != null;
  /** Another conversation with nothing on its way to it: the reader left the question unsent. */
  const left = !isNew && !sending;
  const end = useCallback(
    (unsent: boolean) => {
      if (replay?.restore) {
        replay.restore();
      } else {
        forgetReplay();
      }
      if (unsent) {
        dropPicks(store, Constants.NEW_CONVO);
      }
      setReplay(null);
    },
    [replay, store, setReplay],
  );
  useEffect(() => {
    if (!replay) {
      return;
    }
    if (replay.restore ? takenOver || left : left) {
      end(left);
    }
  }, [replay, takenOver, left, end]);

  /** Leaving the chat altogether; a composer redrawn on the new chat's own page keeps its replay. */
  const leave = useRef<() => void>();
  leave.current = () => {
    if (replay && !sending && !window.location.pathname.endsWith(NEW_CHAT_PATH)) {
      end(true);
    }
  };
  useEffect(() => () => leave.current?.(), []);

  const moved = movedReplay?.conversationId === conversationId ? movedReplay : null;
  useEffect(() => {
    if (moved && sending) {
      setMovedReplay(null);
    }
  }, [moved, sending, setMovedReplay]);

  const dismiss = useCallback(() => {
    setReplay((current) => current && { ...current, dismissed: true });
    setMovedReplay((current) => current && { ...current, dismissed: true });
  }, [setReplay, setMovedReplay]);

  const active = moved ?? (replay?.restore && isNew ? replay : null);
  const waiting = replay?.restore && !replay.dismissed && isNew ? replay : null;
  const movedWaiting = moved && !moved.dismissed ? moved : null;
  return { pending: movedWaiting ?? waiting, activePlan: active?.plan ?? null, dismiss };
}
