import { useMemo, useRef, useState } from 'react';
import { megabyte } from 'librechat-data-provider';
import { Upload as UploadIcon, X } from 'lucide-react';
import {
  Input,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TSkillFile } from 'librechat-data-provider';
import {
  joinPath,
  nameProblem,
  folderChoices,
  folderProblem,
} from '~/components/Skills/utils/path';
import { useUploadSkillFileMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import Folder from './Folder';
import { cn } from '~/utils';

/** The server's limit for one file of a skill. */
const MAX_FILE_MB = 10;

interface Picked {
  id: number;
  file: File;
  /** What the file will be called in the skill, which can differ from its own name. */
  name: string;
  failed: boolean;
}

/** Adds files to the skill: pick or drop them, choose their folder, and fix any name the skill
 *  cannot hold before they are sent. Files that would replace others are asked about first. */
export default function Upload({
  skillId,
  files,
  onClose,
  onUploaded,
  onFailed,
}: {
  skillId: string;
  /** The files the skill has now. */
  files: TSkillFile[];
  onClose: () => void;
  /** Called with the paths that were stored. */
  onUploaded: (paths: string[]) => void;
  /** Called when a file could not be stored, as what the skill holds may have changed. */
  onFailed: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const [folder, setFolder] = useState('');
  const [picked, setPicked] = useState<Picked[]>([]);
  const [dragging, setDragging] = useState(false);
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const upload = useUploadSkillFileMutation();

  const choices = useMemo(() => folderChoices(files), [files]);
  const stored = useMemo(() => new Map(files.map((file) => [file.relativePath, file])), [files]);

  const add = (list: FileList | null) => {
    const added = Array.from(list ?? []).map((file) => ({
      id: nextId.current++,
      file,
      name: file.name.trim().replace(/\s+/g, '-'),
      failed: false,
    }));
    setPicked((prev) => [...prev, ...added]);
  };

  const rows = picked.map((row, index) => {
    const path = joinPath(folder, row.name);
    const problem = nameProblem(folder, row.name, files);
    let error: string | null = null;
    if (row.file.size > MAX_FILE_MB * megabyte) {
      error = localize('com_ui_skill_upload_reason_file_too_large', { 0: String(MAX_FILE_MB) });
    } else if (problem != null) {
      error = localize(problem);
    } else if (picked.some((other, at) => at < index && other.name === row.name)) {
      error = localize('com_ui_skill_path_repeated');
    }
    return { ...row, path, error, replaces: stored.get(path) };
  });
  const replaced = rows.filter((row) => row.replaces != null);
  const ready =
    rows.length > 0 && folderProblem(folder) == null && rows.every((row) => row.error == null);

  const send = async () => {
    setAsking(false);
    setUploading(true);
    const done: typeof rows = [];
    for (const row of rows) {
      const formData = new FormData();
      formData.append('relativePath', row.path);
      if (row.replaces != null) {
        /* Replaces the file that was asked about, not a newer one stored meanwhile. */
        formData.append('expectedFileId', row.replaces.file_id);
      }
      formData.append('file', new File([row.file], row.name, { type: row.file.type }));
      try {
        await upload.mutateAsync({ skillId, formData });
        done.push(row);
      } catch {
        /* The row stays, marked, so it can be sent again. */
      }
    }
    setUploading(false);
    if (done.length > 0) {
      onUploaded(done.map((row) => row.path));
      showToast({
        status: 'success',
        message:
          done.length === 1
            ? localize('com_ui_skill_file_uploaded', { 0: done[0].name })
            : localize('com_ui_skill_files_uploaded', { 0: String(done.length) }),
      });
    }
    if (done.length === rows.length) {
      onClose();
      return;
    }
    const stays = new Set(done.map((row) => row.id));
    setPicked((prev) =>
      prev.filter((row) => !stays.has(row.id)).map((row) => ({ ...row, failed: true })),
    );
    onFailed();
  };

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !uploading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_skill_upload_file')}
        className="max-w-xl"
        mainClassName="min-w-0"
        cancelDisabled={uploading}
        main={
          <div className="flex flex-col gap-4">
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!uploading) {
                  add(event.dataTransfer.files);
                }
              }}
              disabled={uploading}
              className={cn(
                'text-text-secondary flex w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-3 py-5 text-sm transition-colors',
                dragging
                  ? 'border-border-heavy bg-surface-hover'
                  : 'border-border-medium hover:bg-surface-hover',
              )}
            >
              <UploadIcon className="size-6" aria-hidden="true" />
              {localize('com_ui_skill_upload_drag')}
              <span className="text-xs">
                {localize('com_ui_skill_upload_req_size', { 0: String(MAX_FILE_MB) })}
              </span>
            </button>
            <input
              ref={input}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                add(event.target.files);
                /* So that picking the same file again still counts as a change. */
                event.target.value = '';
              }}
            />
            {rows.length > 0 && (
              <ul
                aria-label={localize('com_ui_skill_files')}
                className="-m-1 flex max-h-[30vh] flex-col gap-3 overflow-y-auto p-1"
              >
                {rows.map((row) => {
                  const noteId = `skill-upload-${row.id}-note`;
                  let note = row.error;
                  if (note == null && row.failed) {
                    note = localize('com_ui_skill_file_upload_error', { 0: row.name });
                  }
                  const bad = note != null;
                  if (note == null && row.replaces != null) {
                    note = localize('com_ui_skill_file_exists');
                  }
                  return (
                    <li key={row.id} className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <Input
                          type="text"
                          autoComplete="off"
                          value={row.name}
                          disabled={uploading}
                          title={row.file.name}
                          aria-label={`${localize('com_ui_skill_file_name')} ${row.file.name}`}
                          aria-invalid={row.error != null}
                          aria-describedby={note != null ? noteId : undefined}
                          onChange={(event) => {
                            const name = event.target.value;
                            setPicked((prev) =>
                              prev.map((other) =>
                                other.id === row.id ? { ...other, name, failed: false } : other,
                              ),
                            );
                          }}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="shrink-0"
                          disabled={uploading}
                          aria-label={localize('com_ui_remove_file_named', { 0: row.name })}
                          onClick={() =>
                            setPicked((prev) => prev.filter((other) => other.id !== row.id))
                          }
                        >
                          <X className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                      {note != null && (
                        <p
                          id={noteId}
                          className={cn(
                            'text-xs',
                            bad ? 'text-status-error' : 'text-status-warning',
                          )}
                        >
                          {note}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <Folder
              id="skill-upload-folder"
              value={folder}
              choices={choices}
              disabled={uploading}
              onChange={setFolder}
            />
          </div>
        }
        buttons={
          <Button
            type="button"
            variant="submit"
            disabled={!ready || uploading}
            aria-busy={uploading}
            onClick={() => (replaced.length > 0 ? setAsking(true) : void send())}
          >
            {uploading ? (
              <Spinner className="size-4" aria-label={localize('com_ui_uploading')} />
            ) : (
              localize('com_ui_upload')
            )}
          </Button>
        }
      />
      <OGDialog open={asking} onOpenChange={setAsking}>
        <OGDialogTemplate
          title={localize('com_ui_skill_files_overwrite_title')}
          className="max-w-[28.125rem]"
          mainClassName="min-w-0"
          main={
            <div className="text-text-primary flex flex-col gap-2 text-sm">
              <p>{localize('com_ui_skill_files_overwrite_desc')}</p>
              <ul className="max-h-40 list-inside list-disc overflow-y-auto">
                {replaced.map((row) => (
                  <li key={row.id} className="wrap-anywhere">
                    {row.path}
                  </li>
                ))}
              </ul>
            </div>
          }
          buttons={
            <Button type="button" variant="destructive" onClick={() => void send()}>
              {localize('com_ui_skill_files_overwrite')}
            </Button>
          }
        />
      </OGDialog>
    </OGDialog>
  );
}
