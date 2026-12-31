import { Button, Input } from '@librechat/client';
import { cleanFolder, folderProblem } from '~/components/Skills/utils/path';
import { FieldLabel } from '~/components/Workspace/Page/Field';
import { useLocalize } from '~/hooks';

/** The folder a file goes in: typed, or picked from the ones a skill has or usually has. */
export default function Folder({
  id,
  value,
  choices,
  disabled = false,
  onChange,
}: {
  id: string;
  value: string;
  choices: string[];
  disabled?: boolean;
  onChange: (folder: string) => void;
}) {
  const localize = useLocalize();
  const problem = folderProblem(value);
  const current = cleanFolder(value);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel
        htmlFor={id}
        label={localize('com_ui_skill_folder')}
        error={problem != null ? localize(problem) : undefined}
        errorId={`${id}-error`}
      />
      <Input
        id={id}
        type="text"
        autoComplete="off"
        value={value}
        disabled={disabled}
        placeholder={localize('com_ui_skill_folder_placeholder')}
        aria-invalid={problem != null}
        aria-describedby={problem != null ? `${id}-error ${id}-hint` : `${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <div
        role="group"
        aria-label={localize('com_ui_skill_folder')}
        className="flex flex-wrap gap-1.5 pt-1"
      >
        {choices.map((folder) => (
          <Button
            key={folder}
            type="button"
            variant="outline-toggle"
            size="xs"
            aria-pressed={current === folder}
            disabled={disabled}
            onClick={() => onChange(current === folder ? '' : folder)}
          >
            {folder}
          </Button>
        ))}
      </div>
      <p id={`${id}-hint`} className="text-text-secondary text-xs">
        {localize('com_ui_skill_folder_hint')}
      </p>
    </div>
  );
}
