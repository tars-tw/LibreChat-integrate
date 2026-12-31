import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide';
import { apiBaseUrl } from 'librechat-data-provider';
import { ChevronLeft, FileQuestion, Minimize2, Pencil, Trash2 } from 'lucide-react';
import {
  Radio,
  Button,
  Spinner,
  Textarea,
  MorphIcon,
  LiveStatus,
  OGDialogClose,
  TooltipAnchor,
  useToastContext,
} from '@librechat/client';
import type { KeyboardEvent } from 'react';
import type { FileGuard } from './draft';
import { useGetSkillFileContentQuery } from '~/data-provider';
import Leave from '~/components/Workspace/Page/Leave';
import Expand, { expandedNoteId } from './Expand';
import { useFileDraft } from './draft';
import { useLocalize } from '~/hooks';
import Preview from './Preview';
import Remove from './Remove';
import { cn } from '~/utils';

type View = 'rendered' | 'source';

const NO_KEYS = new Set<string>();
const NAME_ID = 'skill-file-name';
const INLINE_ID = 'skill-file';
const EXPANDED_ID = 'skill-file-expanded';
const editId = (fieldId: string): string => `${fieldId}-edit`;

/** A file of the skill, opened where the instructions are. The row above it names the file
 *  and holds what can be done with it, level with the instructions' own row. */
export default function File({
  skillId,
  path,
  canEdit,
  guard,
  bounded = false,
  onBack,
  onRemoved,
}: {
  skillId: string;
  path: string;
  /** Whether the file can be replaced: its author can edit and the server can do a
   *  conditional write. */
  canEdit: boolean;
  /** Told of unsaved edits, so that nothing else closes the file over them. */
  guard: FileGuard;
  /** A box with a height of its own instead of one that fills what the page leaves. */
  bounded?: boolean;
  onBack: () => void;
  /** Called once the file is deleted. */
  onRemoved: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data, isLoading, isError, isFetching, refetch } = useGetSkillFileContentQuery(
    skillId,
    path,
  );
  const viewId = useId();
  const [view, setView] = useState<View>('rendered');
  const [removing, setRemoving] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draft = useFileDraft(skillId, path);
  const editing = draft.content != null;
  const { track } = guard;
  useEffect(() => {
    track(draft.dirty ? draft.save : null);
  }, [track, draft.dirty, draft.save]);
  useEffect(() => () => track(null), [track]);

  /* The button that starts or ends an edit goes away with it, so focus follows: into the text,
     then back to Edit, in the expanded window while that is the one open. */
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (wasEditing.current === editing) {
      return;
    }
    wasEditing.current = editing;
    const fieldId = document.getElementById(EXPANDED_ID) != null ? EXPANDED_ID : INLINE_ID;
    document.getElementById(editing ? fieldId : editId(fieldId))?.focus();
  }, [editing]);

  const isMarkdown = path.endsWith('.md');
  const isImage = data?.mimeType?.startsWith('image/') ?? false;
  const isText = data != null && !data.isBinary && data.content != null;
  const editable = canEdit && isText && !!data?.fileId && !editing;
  const filename = data?.filename ?? path;
  const rawUrl = useMemo(
    () => `${apiBaseUrl()}/api/skills/${skillId}/files/${encodeURIComponent(path)}?raw=true`,
    [skillId, path],
  );
  const options = useMemo(
    () => [
      { value: 'rendered', label: localize('com_ui_skill_view_rendered') },
      { value: 'source', label: localize('com_ui_skill_view_source') },
    ],
    [localize],
  );

  const copy = async () => {
    if (copied || !data?.content) {
      return;
    }
    try {
      await navigator.clipboard.writeText(data.content);
      setCopied(true);
      showToast({ message: localize('com_ui_copied_to_clipboard'), status: 'success' });
      if (timer.current) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({ message: localize('com_ui_copy_failed'), status: 'error' });
    }
  };

  let error: string | undefined;
  if (draft.error != null) {
    error = localize(
      draft.error === 'conflict' ? 'com_ui_skill_file_conflict' : 'com_ui_skill_file_save_error',
    );
  }
  const status = draft.dirty ? localize('com_ui_unsaved_changes') : undefined;

  /** The file's text field, on the page or in the expanded window: both edit one draft. */
  const field = (fieldId: string, noteId: string) => (
    <Textarea
      id={fieldId}
      variant="code"
      value={draft.content ?? ''}
      onChange={(event) => draft.change(event.target.value)}
      onKeyDown={(event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 's') {
          event.preventDefault();
          /* This file saves on its own; the page's Save is for the skill. */
          event.stopPropagation();
          draft.save();
        }
      }}
      disabled={draft.saving}
      spellCheck={false}
      aria-label={`${localize('com_ui_edit')} ${filename}`}
      aria-invalid={error != null}
      aria-describedby={noteId}
      className="min-h-0 flex-1"
    />
  );

  const buttons = (
    <div className="flex shrink-0 items-center gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={() => guard.leave(draft.cancel)}
        disabled={draft.saving}
      >
        {localize('com_ui_cancel')}
      </Button>
      <Button
        type="button"
        onClick={() => draft.save()}
        disabled={!draft.dirty || draft.saving || draft.error === 'conflict'}
      >
        {localize(draft.saving ? 'com_ui_saving' : 'com_ui_skill_file_save')}
      </Button>
      <LiveStatus message={draft.saving ? localize('com_ui_saving') : ''} />
    </div>
  );

  /** What can be done to a file that is only shown, beside its name. */
  const controls = (fieldId: string) => (
    <>
      {isMarkdown && isText && !editing && (
        <>
          <span id={viewId} className="sr-only">
            {localize('com_ui_skill_view_mode')}
          </span>
          <Radio
            options={options}
            value={view}
            onChange={(value) => setView(value === 'source' ? 'source' : 'rendered')}
            size="sm"
            aria-labelledby={viewId}
          />
        </>
      )}
      {isText && !editing && (
        <TooltipAnchor
          description={copied ? localize('com_ui_copied') : localize('com_ui_copy')}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={localize('com_ui_copy_to_clipboard')}
              onClick={copy}
            >
              <MorphIcon icon={copied ? Check : Copy} className="size-4" />
            </Button>
          }
        />
      )}
      {canEdit && data != null && !editing && fieldId === INLINE_ID && (
        <TooltipAnchor
          description={localize('com_ui_delete')}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={localize('com_ui_skill_file_delete', { 0: filename })}
              onClick={() => setRemoving(true)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          }
        />
      )}
      {editable && data?.content != null && (
        <Button
          id={editId(fieldId)}
          type="button"
          variant="outline"
          size="xs"
          aria-label={localize('com_ui_edit')}
          onClick={() => draft.start({ ...data, content: data.content as string })}
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          <span className="max-sm:sr-only">{localize('com_ui_edit')}</span>
        </Button>
      )}
    </>
  );

  const shown = data != null && (
    <>
      {data.isBinary && isImage && (
        <img
          src={rawUrl}
          alt={data.filename}
          className="max-h-[37.5rem] max-w-full rounded-lg object-contain"
        />
      )}
      {((data.isBinary && !isImage) || (!data.isBinary && data.content == null)) && (
        <div className="text-text-secondary flex flex-col items-center justify-center gap-2 py-12">
          <FileQuestion className="size-8" aria-hidden="true" />
          {data.isBinary && <p className="text-sm">{localize('com_ui_skill_file_binary')}</p>}
          <Button asChild variant="outline" size="sm">
            <a href={rawUrl} download={data.filename}>
              {localize('com_ui_skill_file_download')}
            </a>
          </Button>
        </div>
      )}
      {isText && isMarkdown && view === 'rendered' && (
        <Preview
          content={data.content as string}
          skillId={skillId}
          path={path}
          skipKeys={NO_KEYS}
        />
      )}
      {isText && (!isMarkdown || view === 'source') && (
        <pre className="text-text-primary font-mono text-xs wrap-anywhere whitespace-pre-wrap">
          {data.content}
        </pre>
      )}
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1">
      {/* On a phone the controls take a line of their own, so the name keeps its room. */}
      <div className="flex min-h-9 items-center justify-between gap-x-3 gap-y-1 max-sm:flex-wrap">
        <div className="flex min-w-0 items-center gap-1 max-sm:w-full">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="-ms-2.5 shrink-0"
            aria-label={localize('com_ui_skill_back_to_instructions')}
            onClick={onBack}
          >
            <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            <span className="max-sm:sr-only">{localize('com_ui_skill_instructions')}</span>
          </Button>
          <span className="text-text-secondary" aria-hidden="true">
            /
          </span>
          <h3
            id={NAME_ID}
            className="text-text-primary min-w-0 truncate text-sm font-medium"
            title={path}
          >
            {filename}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1 max-sm:ms-auto">
          {controls(INLINE_ID)}
          {(isText || (data != null && isImage)) && (
            <Expand
              fieldId={EXPANDED_ID}
              labelId={NAME_ID}
              label={filename}
              tip={editing ? undefined : localize('com_ui_expand')}
              readOnly={!editing}
              error={error}
              hint={status}
              actions={
                <div className="flex shrink-0 items-center gap-1">
                  {controls(EXPANDED_ID)}
                  {editing && (
                    <TooltipAnchor
                      description={localize('com_ui_collapse')}
                      render={
                        <OGDialogClose asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={localize('com_ui_collapse')}
                          >
                            <Minimize2
                              className="text-surface-submit h-4 w-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        </OGDialogClose>
                      }
                    />
                  )}
                </div>
              }
              footer={editing ? buttons : undefined}
            >
              {editing ? (
                field(EXPANDED_ID, expandedNoteId(EXPANDED_ID))
              ) : (
                <div
                  id={EXPANDED_ID}
                  role="region"
                  aria-label={filename}
                  tabIndex={0}
                  className="border-border-control focus-visible:ring-focus-control min-h-0 flex-1 overflow-y-auto rounded-lg border px-3 py-2 focus-visible:ring-2 focus-visible:outline-hidden"
                >
                  {shown}
                </div>
              )}
            </Expand>
          )}
        </div>
      </div>
      <div
        className={cn(
          'flex min-h-40 flex-col',
          bounded ? 'h-[40vh]' : 'flex-1',
          !editing && 'border-border-control overflow-y-auto rounded-lg border px-3 py-2',
        )}
      >
        {editing && field(INLINE_ID, 'skill-file-note')}
        {!editing && isLoading && (
          <div className="flex items-center justify-center py-12">
            <Spinner tone="secondary" className="size-6" aria-label={localize('com_ui_loading')} />
          </div>
        )}
        {!editing && !isLoading && (isError || data == null) && (
          <div className="text-text-secondary flex flex-col items-center justify-center gap-2 py-12">
            <FileQuestion className="size-8" aria-hidden="true" />
            <p className="text-sm">{localize('com_ui_skill_file_load_error')}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              {localize('com_ui_retry')}
            </Button>
          </div>
        )}
        {!editing && !isLoading && shown}
      </div>
      {editing && (
        <div className="flex items-center justify-between gap-3 pt-2">
          <p
            id="skill-file-note"
            role={error != null ? 'alert' : undefined}
            className={cn(
              'min-w-0 text-xs',
              error != null ? 'text-status-error' : 'text-text-secondary',
            )}
          >
            {error ?? status}
          </p>
          {buttons}
        </div>
      )}
      <Remove
        skillId={skillId}
        path={removing ? path : null}
        onClose={() => setRemoving(false)}
        onRemoved={onRemoved}
      />
      <Leave
        open={guard.next != null}
        onOpenChange={(open) => !open && guard.stay()}
        description={localize('com_ui_skill_file_leave_desc')}
        onDiscard={() => {
          const { next } = guard;
          guard.stay();
          next?.();
        }}
        onSave={() => {
          const { next } = guard;
          guard.stay();
          draft.save(next ?? undefined);
        }}
      />
    </div>
  );
}
