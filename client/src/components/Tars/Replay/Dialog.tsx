import { useId, useRef, useState } from 'react';
import {
  Alert,
  Button,
  ESide,
  InfoHoverCard,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Switch,
} from '@librechat/client';
import type { TTarsReplayPicks } from 'librechat-data-provider';
import type { ReplayInclude, ReplayPlan } from './state';
import type { TranslationKeys } from '~/hooks';
import { useTarsReplaySourceQuery } from '~/data-provider';
import useDifferences from './useDifferences';
import { settingKeys } from './carried';
import { useLocalize } from '~/hooks';

const LEFT_OUT_KEYS: Record<ReplayPlan['leftOut'][number], TranslationKeys> = {
  parameters: 'com_ui_tars_replay_left_parameters',
};

/** Holds a caption's line until the original conversation is read, so the rows do not jump. */
const READING = '\u00a0';

/** One part of the turn, laid out like a row of the native role permissions dialog. */
function Choice({
  label,
  help,
  caption,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  /** How much there is, or why the switch cannot be used. */
  caption?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const captionId = useId();
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Label htmlFor={id} className="w-auto cursor-pointer text-sm font-medium">
            {label}
          </Label>
          <InfoHoverCard side={ESide.Top} text={help} />
        </div>
        {caption && (
          <p id={captionId} className="text-text-secondary mt-0.5 text-xs tabular-nums">
            {caption}
          </p>
        )}
      </div>
      <Switch
        id={id}
        aria-label={label}
        aria-describedby={caption ? captionId : undefined}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** Lets the reader choose what a replay brings along, and says what to mind, before it opens. */
export default function ReplayDialog({
  plan: traced,
  onClose,
  onConfirm,
}: {
  plan: ReplayPlan;
  onClose: () => void;
  onConfirm: (include: ReplayInclude, picks: TTarsReplayPicks) => void;
}) {
  const localize = useLocalize();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const {
    data: source,
    isError,
    isInitialLoading: reading,
  } = useTarsReplaySourceQuery(traced.messageId);
  /** The stored question says what it was sent with; the trace alone names only its skills. */
  const plan = { ...traced, picks: source?.picks ?? traced.picks };
  const differences = useDifferences(plan);
  const hasHistory = plan.history.length > 0;
  /** Everything comes along unless the reader says otherwise, to match the turn most closely. */
  const [include, setInclude] = useState<ReplayInclude>({
    history: true,
    tools: true,
    files: true,
    memory: true,
  });
  const set = (part: keyof ReplayInclude) => (checked: boolean) =>
    setInclude((current) => ({ ...current, [part]: checked }));

  const toolsGone = isError || source?.available === false;
  const history = hasHistory && include.history;
  const wantsTools = include.tools && !toolsGone;
  const tools = history && wantsTools;
  /** What switching the conversation on brings, so switching it off leaves the number alone. */
  const messageCount =
    (wantsTools ? source?.messages : source?.textMessages) || plan.history.length;
  /** An earlier message's attachment goes back on that message, so it stays behind with it. */
  const fileCount = source && source.files.question + (history ? source.files.earlier : 0);
  const files = include.files && !isError && fileCount !== 0;
  const filesCaption = () => {
    if (isError) {
      return undefined;
    }
    if (!source) {
      return READING;
    }
    if (fileCount) {
      return localize('com_ui_tars_replay_files_count', { count: fileCount });
    }
    return localize(
      source.files.earlier > 0
        ? 'com_ui_tars_replay_files_need_history'
        : 'com_ui_tars_replay_files_none',
    );
  };
  const toolsCaption = () => {
    if (toolsGone) {
      return undefined;
    }
    if (!source) {
      return READING;
    }
    return history
      ? localize('com_ui_tars_replay_tools_count', { count: source.toolCalls })
      : localize('com_ui_tars_replay_tools_need_history');
  };
  const missingFiles = source
    ? [...source.files.missing.question, ...(history ? source.files.missing.earlier : [])]
    : [];
  const separator = localize('com_ui_tars_audit_trace_list_separator');

  const warnings = [
    ...(hasHistory && toolsGone ? [localize('com_ui_tars_replay_tools_gone')] : []),
    ...(toolsGone
      ? [
          localize(
            plan.settings.agent_id
              ? 'com_ui_tars_replay_picks_gone_agent'
              : 'com_ui_tars_replay_picks_gone',
          ),
        ]
      : []),
    ...(plan.hasFiles && isError ? [localize('com_ui_tars_replay_files_unread')] : []),
    ...(include.files && missingFiles.length > 0
      ? [localize('com_ui_tars_replay_files_missing', { names: missingFiles.join(separator) })]
      : []),
    ...(plan.leftOut.length > 0
      ? [
          localize('com_ui_tars_replay_left_out', {
            items: plan.leftOut
              .map((part) => LEFT_OUT_KEYS[part])
              .filter((key): key is TranslationKeys => Boolean(key))
              .map((key) => localize(key))
              .join(separator),
          }),
        ]
      : []),
    ...differences,
  ];

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_replay_dialog_title')}
        description={localize('com_ui_tars_replay_dialog_desc')}
        showCloseButton
        className="max-w-md"
        onOpenAutoFocus={(event) => {
          /** The first control is a help button, whose card opens as soon as it has focus. */
          event.preventDefault();
          confirmRef.current?.focus();
        }}
        main={
          <div className="max-h-[65vh] space-y-4 overflow-y-auto">
            <section
              aria-label={localize('com_ui_tars_replay_include')}
              className="divide-border-light border-border-light bg-surface-secondary divide-y overflow-hidden rounded-xl border"
            >
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{localize('com_ui_tars_replay_settings')}</p>
                  <p className="text-text-secondary mt-0.5 text-xs">
                    {settingKeys(plan)
                      .map((key) => localize(key))
                      .join(separator)}
                  </p>
                </div>
                <span className="text-text-secondary shrink-0 text-xs">
                  {localize('com_ui_tars_replay_always')}
                </span>
              </div>
              {hasHistory && (
                <Choice
                  label={localize('com_ui_tars_replay_history')}
                  help={localize('com_ui_tars_replay_history_help')}
                  caption={localize('com_ui_tars_replay_history_count', { count: messageCount })}
                  checked={history}
                  onChange={set('history')}
                />
              )}
              {hasHistory && (toolsGone || source?.toolCalls !== 0) && (
                <Choice
                  label={localize('com_ui_tars_replay_tools')}
                  help={localize('com_ui_tars_replay_tools_help')}
                  caption={toolsCaption()}
                  checked={tools}
                  disabled={!history || toolsGone}
                  onChange={set('tools')}
                />
              )}
              {plan.hasFiles && (
                <Choice
                  label={localize('com_ui_tars_replay_files')}
                  help={localize('com_ui_tars_replay_files_help')}
                  caption={filesCaption()}
                  checked={files}
                  disabled={isError || fileCount === 0}
                  onChange={set('files')}
                />
              )}
              {plan.memory.length > 0 && (
                <Choice
                  label={localize('com_ui_tars_replay_memory')}
                  help={localize('com_ui_tars_replay_memory_help')}
                  caption={localize('com_ui_tars_replay_memory_count', {
                    count: plan.memory.length,
                  })}
                  checked={include.memory}
                  onChange={set('memory')}
                />
              )}
            </section>
            {warnings.length > 0 && (
              <Alert variant="warning" role="note">
                <div className="space-y-1">
                  {warnings.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </Alert>
            )}
            <p className="text-text-secondary px-1 text-xs">
              {localize('com_ui_tars_replay_note')}
            </p>
          </div>
        }
        buttons={
          <Button
            ref={confirmRef}
            variant="submit"
            /** Not `disabled`, which would drop the focus the dialog opens with. */
            aria-disabled={reading}
            onClick={() =>
              !reading &&
              onConfirm(
                { history, tools, files: plan.hasFiles && files, memory: include.memory },
                plan.picks,
              )
            }
          >
            {reading && <Spinner className="size-4" aria-hidden />}
            {localize('com_ui_tars_replay_confirm')}
          </Button>
        }
      />
    </OGDialog>
  );
}
