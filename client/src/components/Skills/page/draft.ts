import { useCallback, useRef, useState } from 'react';
import { useToastContext } from '@librechat/client';
import { QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import type { TSkillFileContentResponse } from 'librechat-data-provider';
import { useUploadSkillFileMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

type TextFile = TSkillFileContentResponse & { content: string };
type Save = (then?: () => void) => void;

/** An edit of one of the skill's files. It is saved on its own, apart from the skill's form,
 *  and only over the revision it started from. */
export function useFileDraft(skillId: string, path: string) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const queryClient = useQueryClient();
  /** The file as it was when editing began. */
  const [file, setFile] = useState<TextFile | null>(null);
  const [content, setContent] = useState('');
  const [error, setError] = useState<'conflict' | 'failed' | null>(null);
  const upload = useUploadSkillFileMutation();
  const dirty = file != null && content !== file.content;

  const start = (next: TextFile) => {
    setFile(next);
    setContent(next.content);
    setError(null);
  };
  const cancel = () => setFile(null);

  const save: Save = (then) => {
    if (file == null || upload.isLoading || error === 'conflict') {
      return;
    }
    if (!dirty || !file.fileId) {
      then?.();
      return;
    }
    const formData = new FormData();
    formData.append('relativePath', path);
    formData.append('expectedFileId', file.fileId);
    formData.append('file', new File([content], file.filename, { type: file.mimeType }));
    upload.mutate(
      { skillId, formData },
      {
        onSuccess: (saved) => {
          queryClient.setQueryData<TSkillFileContentResponse | null>(
            [QueryKeys.skillFileContent, skillId, path],
            {
              ...file,
              content,
              fileId: saved.file_id,
              bytes: new Blob([content]).size,
              filename: saved.filename,
              mimeType: saved.mimeType,
              isBinary: false,
            },
          );
          showToast({
            status: 'success',
            message: localize('com_ui_edited_file', { 0: file.filename }),
          });
          setFile(null);
          then?.();
        },
        onError: (failure: unknown) => {
          const conflict =
            (failure as { response?: { status?: number } })?.response?.status === 409;
          setError(conflict ? 'conflict' : 'failed');
          if (conflict) {
            queryClient.invalidateQueries([QueryKeys.skillFileContent, skillId, path]);
          }
          showToast({
            status: 'error',
            message: localize(
              conflict ? 'com_ui_skill_file_conflict' : 'com_ui_skill_file_save_error',
            ),
          });
        },
      },
    );
  };

  return {
    /** The text being edited, or null while the file is only shown. */
    content: file == null ? null : content,
    dirty,
    saving: upload.isLoading,
    error,
    start,
    change: setContent,
    cancel,
    save,
  };
}

/** Keeps the open file's unsaved edits from being dropped by a move away from it. */
export function useFileGuard() {
  const save = useRef<Save | null>(null);
  const [dirty, setDirty] = useState(false);
  const [next, setNext] = useState<(() => void) | null>(null);

  /** The open file says how to save its edits, or null once it has none. */
  const track = useCallback((latest: Save | null) => {
    save.current = latest;
    setDirty(latest != null);
  }, []);
  /** Goes at once, or after the save-or-discard question while there are unsaved edits. */
  const leave = useCallback((go: () => void) => {
    if (save.current == null) {
      go();
      return;
    }
    setNext(() => go);
  }, []);
  const stay = useCallback(() => setNext(null), []);
  /** Saves the edits, if there are any, then goes. */
  const saveThen = useCallback((go: () => void) => {
    if (save.current == null) {
      go();
      return;
    }
    save.current(go);
  }, []);

  return {
    dirty,
    /** Where the move being asked about goes, or null while none is. */
    next,
    track,
    leave,
    stay,
    saveThen,
  };
}

export type FileGuard = ReturnType<typeof useFileGuard>;
