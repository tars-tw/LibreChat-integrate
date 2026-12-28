import { memo, useRef, useState, useEffect } from 'react';
import { useRecoilState } from 'recoil';
import { TerminalSquareIcon } from 'lucide-react';
import { Alert, ESide, Button, InfoHoverCard } from '@librechat/client';
import {
  Constants,
  Permissions,
  EToolResources,
  PermissionTypes,
  mergeFileConfig,
  isCustomFileType,
  defaultAgentCapabilities,
  DEFAULT_EXTENSION_PREVIEW_TOKENS,
} from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import {
  useLocalize,
  useHasAccess,
  useAuthContext,
  useGetAgentsConfig,
  useAgentCapabilities,
  useAgentToolPermissions,
} from '~/hooks';
import { useGetFileConfig } from '~/data-provider';
import { ephemeralAgentByConvoId } from '~/store';
import { getUploadToolAllowances } from '~/utils';
import { isEphemeralAgent } from '~/common';

/** Measurement data runs shorter per token than prose, so this errs toward staying quiet. */
const CHARS_PER_TOKEN = 4;

/** What code execution would add: a way to read the file at all, or the rest of a long one. */
type CodeNeed = 'required' | 'helpful';

/** Why this chat cannot run code. */
type CodeBlock = 'capability' | 'role' | 'agent';

const BLOCK_REASONS = {
  capability: 'com_ui_tars_extension_no_code_capability',
  role: 'com_ui_tars_extension_no_code_role',
  agent: 'com_ui_tars_extension_no_code_agent',
} as const satisfies Record<CodeBlock, string>;

const NEED_TEXTS = {
  blocked: {
    required: 'com_ui_tars_extension_no_code_read',
    helpful: 'com_ui_tars_extension_no_code_full',
  },
  on: {
    required: 'com_ui_tars_extension_code_on_read',
    helpful: 'com_ui_tars_extension_code_on_full',
  },
  off: {
    required: 'com_ui_tars_extension_needs_code',
    helpful: 'com_ui_tars_extension_full_data',
  },
} as const satisfies Record<string, Record<CodeNeed, string>>;

function getCodeNeed(file: ExtendedFile, previewTokens: number): CodeNeed | null {
  if (file.text) {
    return file.text.length > previewTokens * CHARS_PER_TOKEN ? 'helpful' : null;
  }
  /* A file attached from the library or restored from a draft arrives without its text, so only
   * one uploaded just now is known to have none. */
  return file.file ? 'required' : 'helpful';
}

interface NeedyFile {
  id: string;
  name: string;
  need: CodeNeed;
}

interface ExtensionNoticeProps {
  files: Map<string, ExtendedFile>;
  agentId?: string | null;
  conversationId?: string | null;
}

/** Turns code execution on for the attached admin-defined formats that need it, and says so above
 * the composer, or warns that this chat cannot run code. */
function ExtensionNotice({ files, agentId, conversationId }: ExtensionNoticeProps) {
  const customFiles = Array.from(files.values()).filter(
    (file) => file.progress >= 1 && isCustomFileType(file.type),
  );
  return customFiles.length > 0 ? (
    <Gate files={customFiles} agentId={agentId} convoKey={conversationId ?? Constants.NEW_CONVO} />
  ) : null;
}

function Gate({
  files,
  agentId,
  convoKey,
}: {
  files: ExtendedFile[];
  agentId?: string | null;
  convoKey: string;
}) {
  const { user, roles } = useAuthContext();
  const { data: fileConfig } = useGetFileConfig({ select: (data) => mergeFileConfig(data) });
  const { agentsConfig, endpointsConfig } = useGetAgentsConfig();
  const { codeEnabled } = useAgentCapabilities(
    agentsConfig?.capabilities ?? defaultAgentCapabilities,
  );
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const { tools } = useAgentToolPermissions(agentId);
  const isSavedAgent = agentId != null && agentId !== '' && !isEphemeralAgent(agentId);

  const previewTokens = fileConfig?.extensionPreviewTokens ?? DEFAULT_EXTENSION_PREVIEW_TOKENS;
  const needy: NeedyFile[] = [];
  for (const file of files) {
    const need = getCodeNeed(file, previewTokens);
    if (need) {
      needy.push({ id: file.file_id, name: file.filename ?? file.file?.name ?? '', need });
    }
  }

  /** Until these are read, "not allowed" and "not known yet" look the same. */
  const isAccessKnown =
    endpointsConfig != null &&
    user?.role != null &&
    roles?.[user.role] != null &&
    (!isSavedAgent || tools != null);
  if (needy.length === 0 || !isAccessKnown) {
    return null;
  }

  let block: CodeBlock | null = null;
  if (!codeEnabled) {
    block = 'capability';
  } else if (!canRunCode) {
    block = 'role';
  } else if (!getUploadToolAllowances(agentId, tools).codeAllowedByAgent) {
    block = 'agent';
  }
  if (block) {
    return <Blocked files={needy} block={block} />;
  }
  /* A saved agent that has the tool always runs it; the chat has no switch for it. */
  return isSavedAgent ? null : <CodeSwitch key={convoKey} files={needy} convoKey={convoKey} />;
}

function useNeedLines(files: NeedyFile[], state: keyof typeof NEED_TEXTS): string[] {
  const localize = useLocalize();
  const separator = localize('com_ui_tars_audit_trace_list_separator');
  return (['required', 'helpful'] as const).flatMap((need) => {
    const names = files.filter((file) => file.need === need).map((file) => file.name);
    return names.length > 0
      ? [localize(NEED_TEXTS[state][need], { files: names.join(separator) })]
      : [];
  });
}

function Blocked({ files, block }: { files: NeedyFile[]; block: CodeBlock }) {
  const localize = useLocalize();
  const lines = useNeedLines(files, 'blocked');
  return (
    <Alert variant="warning" className="mb-1 break-words">
      {lines.map((line) => (
        <p key={line} className="font-medium">
          {line}
        </p>
      ))}
      <p>{localize(BLOCK_REASONS[block])}</p>
    </Alert>
  );
}

/**
 * Turns the chat's code execution switch on once for each attached file, so turning it off again
 * sticks until another file is attached. A replayed turn keeps the switches it was sent with.
 */
function useAutoCode(files: NeedyFile[], convoKey: string) {
  const [ephemeralAgent, setEphemeralAgent] = useRecoilState(ephemeralAgentByConvoId(convoKey));
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const [isAuto, setIsAuto] = useState(false);
  const isOn = ephemeralAgent?.[EToolResources.execute_code] === true;
  const isReplay = ephemeralAgent?.tars_replay_of != null;
  const hasNewFile = files.some((file) => !seen.has(file.id));

  useEffect(() => {
    if (!hasNewFile) {
      return;
    }
    setSeen(new Set(files.map((file) => file.id)));
    if (isOn || isReplay) {
      return;
    }
    setIsAuto(true);
    setEphemeralAgent((prev) => ({ ...prev, [EToolResources.execute_code]: true }));
  }, [files, hasNewFile, isOn, isReplay, setEphemeralAgent]);

  /** Once turned off, it is the user's to turn on again, here or in the tools menu. */
  const wasOn = useRef(isOn);
  useEffect(() => {
    if (wasOn.current && !isOn) {
      setIsAuto(false);
    }
    wasOn.current = isOn;
  }, [isOn]);

  /** A new chat's switches are what the next new chat starts with. The message has taken its copy
   * by the time its files leave the composer, so what was turned on for them ends there. */
  useEffect(() => {
    if (!isAuto || convoKey !== Constants.NEW_CONVO) {
      return;
    }
    return () => setEphemeralAgent((prev) => ({ ...prev, [EToolResources.execute_code]: false }));
  }, [isAuto, convoKey, setEphemeralAgent]);

  return {
    isOn,
    isAuto,
    isPending: !isOn && !isReplay && (hasNewFile || isAuto),
    turnOn: () => setEphemeralAgent((prev) => ({ ...prev, [EToolResources.execute_code]: true })),
  };
}

function CodeSwitch({ files, convoKey }: { files: NeedyFile[]; convoKey: string }) {
  const localize = useLocalize();
  const { isOn, isAuto, isPending, turnOn } = useAutoCode(files, convoKey);
  const lines = useNeedLines(files, isOn ? 'on' : 'off');

  if (isPending || (isOn && !isAuto)) {
    return null;
  }

  return (
    <div role="status" className="mb-1 flex w-full items-center gap-2 ps-3 pe-1 text-xs">
      <TerminalSquareIcon className="text-text-secondary size-4 shrink-0" aria-hidden />
      <div className="text-text-secondary min-w-0 flex-1 space-y-0.5 py-1.5 break-words">
        {isOn && (
          <p className="text-text-primary font-medium">
            {localize('com_ui_tars_extension_code_on')}
          </p>
        )}
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <InfoHoverCard
        side={ESide.Top}
        text={localize(
          isOn ? 'com_ui_tars_extension_code_on_help' : 'com_ui_tars_extension_code_help',
        )}
        label={localize('com_ui_tars_field_help', { field: localize('com_ui_run_code') })}
      />
      {!isOn && (
        <Button type="button" size="sm" variant="outline" onClick={turnOn}>
          {localize('com_ui_tars_extension_enable_code')}
        </Button>
      )}
    </div>
  );
}

export default memo(ExtensionNotice);
