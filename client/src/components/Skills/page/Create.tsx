import { useMemo, useRef, useState } from 'react';
import { inferMimeType } from 'librechat-data-provider';
import { Button, Input, Label, Spinner, Textarea, useToastContext } from '@librechat/client';
import type { TSkillFile } from 'librechat-data-provider';
import type { FormEvent } from 'react';
import {
  joinPath,
  nameProblem,
  folderChoices,
  folderProblem,
} from '~/components/Skills/utils/path';
import EditorDialog, { EditorOpener } from '~/components/Workspace/Editor/Dialog';
import { useSaveShortcut } from '~/components/Workspace/Page/guard';
import { FieldLabel } from '~/components/Workspace/Page/Field';
import { useUploadSkillFileMutation } from '~/data-provider';
import Expand, { expandedNoteId } from './Expand';
import { ErrorCard } from '~/components/ui';
import { useLocalize } from '~/hooks';
import Folder from './Folder';

const FORM_ID = 'skill-new-file';
const NAME_ID = `${FORM_ID}-name`;
const CONTENT_ID = `${FORM_ID}-content`;
const EXPANDED_ID = `${CONTENT_ID}-expanded`;

interface CreateProps {
  skillId: string;
  /** The files the skill has now. */
  files: TSkillFile[];
  onClose: () => void;
  /** Called with the path of the file once it is stored. */
  onCreated: (path: string) => void;
}

/** What is typed here is text, whatever the name says, so it is never stored as an image. */
function textType(name: string): string {
  const type = inferMimeType(name, '');
  return type === '' || type.startsWith('image/') ? 'text/plain' : type;
}

/** Writes a new file into the skill: its name with the extension, its folder and its content. */
export default function Create(props: CreateProps) {
  return (
    <EditorOpener>
      <CreateForm {...props} />
    </EditorOpener>
  );
}

function CreateForm({ skillId, files, onClose, onCreated }: CreateProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [content, setContent] = useState('');
  /** An empty name is only pointed out once it was typed in or the file was sent. */
  const [checked, setChecked] = useState(false);
  const upload = useUploadSkillFileMutation();
  const saving = upload.isLoading;
  useSaveShortcut(formRef, true, saving);

  const choices = useMemo(() => folderChoices(files), [files]);
  const filename = name.trim();
  const path = joinPath(folder, filename);
  const taken = files.some((file) => file.relativePath === path);
  const problem = taken ? 'com_ui_skill_path_clash' : nameProblem(folder, filename, files);
  const nameError = checked && problem != null ? localize(problem) : undefined;
  const ready = problem == null && folderProblem(folder) == null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    /* The dialog sits inside the skill's form, which would take this as its own save. */
    event.stopPropagation();
    setChecked(true);
    if (!ready || saving) {
      return;
    }
    const formData = new FormData();
    formData.append('relativePath', path);
    formData.append('file', new File([content], filename, { type: textType(filename) }));
    upload.mutate(
      { skillId, formData },
      {
        onSuccess: () => {
          showToast({
            status: 'success',
            message: localize('com_ui_created_file', { 0: filename }),
          });
          onCreated(path);
          onClose();
        },
      },
    );
  };

  const field = (id: string, expanded: boolean) => (
    <Textarea
      id={id}
      variant="code"
      rows={expanded ? undefined : 12}
      value={content}
      onChange={(event) => setContent(event.target.value)}
      disabled={saving}
      spellCheck={false}
      aria-label={expanded ? localize('com_ui_skill_file_content') : undefined}
      aria-describedby={expanded ? expandedNoteId(id) : undefined}
      className={expanded ? 'min-h-0 flex-1' : 'min-h-40'}
    />
  );

  return (
    <EditorDialog
      title={localize('com_ui_skill_new_file')}
      className="w-11/12 md:max-w-2xl"
      dirty={name !== '' || content !== ''}
      focusId={NAME_ID}
      leaveDescription={localize('com_ui_skill_file_leave_desc')}
      onClose={onClose}
      /* A file that is stored closes the dialog by itself. */
      onSaveAndClose={() => formRef.current?.requestSubmit()}
      main={
        <form
          ref={formRef}
          id={FORM_ID}
          noValidate={true}
          onSubmit={submit}
          aria-label={localize('com_ui_skill_new_file')}
          className="flex flex-col gap-4"
        >
          {upload.isError && (
            <ErrorCard
              message={localize('com_ui_skill_file_save_error')}
              action={{ label: localize('com_ui_retry'), type: 'submit', form: FORM_ID }}
              onDismiss={upload.reset}
            />
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <FieldLabel
              htmlFor={NAME_ID}
              label={localize('com_ui_skill_file_name')}
              required={true}
              error={nameError}
              errorId={`${NAME_ID}-error`}
            />
            <Input
              id={NAME_ID}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={name}
              disabled={saving}
              placeholder="guide.md"
              aria-required={true}
              aria-invalid={nameError != null}
              aria-describedby={
                nameError != null ? `${NAME_ID}-error ${NAME_ID}-hint` : `${NAME_ID}-hint`
              }
              onChange={(event) => {
                setName(event.target.value);
                setChecked(true);
              }}
            />
            <p id={`${NAME_ID}-hint`} className="text-text-secondary text-xs">
              {localize('com_ui_skill_file_name_hint')}
            </p>
          </div>
          <Folder
            id={`${FORM_ID}-folder`}
            value={folder}
            choices={choices}
            disabled={saving}
            onChange={setFolder}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <Label
                id={`${CONTENT_ID}-label`}
                htmlFor={CONTENT_ID}
                className="w-auto text-sm font-medium"
              >
                {localize('com_ui_skill_file_content')}
              </Label>
              <Expand
                fieldId={EXPANDED_ID}
                labelId={`${CONTENT_ID}-label`}
                label={filename === '' ? localize('com_ui_skill_file_content') : filename}
              >
                {field(EXPANDED_ID, true)}
              </Expand>
            </div>
            {field(CONTENT_ID, false)}
          </div>
        </form>
      }
      /* Holds the left side, so that Cancel sits beside Create as in the upload dialog. */
      leftButtons={<span />}
      buttons={
        <Button
          type="submit"
          form={FORM_ID}
          variant="submit"
          disabled={!ready || saving}
          aria-busy={saving}
        >
          {saving ? (
            <Spinner className="size-4" aria-label={localize('com_ui_creating')} />
          ) : (
            localize('com_ui_create')
          )}
        </Button>
      }
    />
  );
}
