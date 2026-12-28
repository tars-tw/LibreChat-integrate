import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Input,
  Label,
  Button,
  Switch,
  Spinner,
  Textarea,
  OGDialog,
  OGDialogTemplate,
} from '@librechat/client';
import {
  FILE_EXTENSION_SAVE_LIMIT,
  CUSTOM_EXTENSION_DESCRIPTION_MAX_LENGTH,
  CUSTOM_EXTENSION_INSTRUCTIONS_MAX_LENGTH,
} from 'librechat-data-provider';
import type { TFileExtensionEntry, TSaveFileExtensionsRequest } from 'librechat-data-provider';
import { PROBLEM_LABELS, parseExtensions } from './helpers';
import { useLocalize } from '~/hooks';
import Hint from './Hint';

interface ExtensionModalProps {
  /** The rule whose advanced settings to edit: only what the list itself cannot change. Without
   *  one the dialog adds, several extensions at a time. */
  entry: TFileExtensionEntry | null;
  existing: ReadonlySet<string>;
  isSaving: boolean;
  previewTokens: number;
  onSave: (request: TSaveFileExtensionsRequest) => void;
  onClose: () => void;
}

export default function ExtensionModal({
  entry,
  existing,
  isSaving,
  previewTokens,
  onSave,
  onClose,
}: ExtensionModalProps) {
  const localize = useLocalize();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [parse, setParse] = useState(entry?.parse ?? true);
  const [description, setDescription] = useState(entry?.description ?? '');
  const [instructions, setInstructions] = useState(entry?.instructions ?? '');

  const parsed = useMemo(
    () =>
      entry ? [{ extension: entry.extension, problem: null }] : parseExtensions(text, existing),
    [entry, text, existing],
  );
  const problems = parsed.filter((item) => item.problem != null);
  const isOverLimit = parsed.length > FILE_EXTENSION_SAVE_LIMIT;
  const canSave = parsed.length > 0 && problems.length === 0 && !isOverLimit && !isSaving;

  const save = () =>
    onSave({
      rules: parsed.map(({ extension }) => ({
        extension,
        parse,
        description: description.trim(),
        instructions: instructions.trim(),
      })),
    });

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <OGDialogTemplate
        title={
          entry
            ? localize('com_ui_tars_extensions_advanced', { extension: entry.extension })
            : localize('com_ui_tars_extensions_add')
        }
        showCloseButton={true}
        className="w-11/12 md:max-w-2xl"
        mainClassName="min-w-0"
        /* Left to itself, focus lands on the first help mark, which opens on focus. */
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          firstFieldRef.current?.focus();
        }}
        main={
          <div className="min-w-0 space-y-4">
            {!entry && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="tars-extension-names">
                    {localize('com_ui_tars_extensions_extension')}
                    <span className="text-status-error-strong"> *</span>
                  </Label>
                  <Input
                    ref={firstFieldRef}
                    id="tars-extension-names"
                    autoComplete="off"
                    spellCheck={false}
                    value={text}
                    placeholder="s1p, s2p, s3p, s4p"
                    aria-invalid={problems.length > 0 || isOverLimit}
                    aria-describedby="tars-extension-names-hint"
                    onChange={(event) => setText(event.target.value)}
                  />
                  <p id="tars-extension-names-hint" className="text-text-secondary text-xs">
                    {localize('com_ui_tars_extensions_names_hint')}
                  </p>
                  <ul className="text-status-error-strong space-y-0.5 text-xs" aria-live="polite">
                    {problems.map(({ extension, problem }) => (
                      <li key={extension}>
                        {problem && localize(PROBLEM_LABELS[problem], { extension })}
                      </li>
                    ))}
                    {isOverLimit && (
                      <li>
                        {localize('com_ui_tars_extensions_over_limit', {
                          limit: FILE_EXTENSION_SAVE_LIMIT,
                        })}
                      </li>
                    )}
                  </ul>
                </div>

                <div className="border-border-light flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <Label htmlFor="tars-extension-parse" className="w-auto">
                        {localize('com_ui_tars_extensions_parse')}
                      </Label>
                      <Hint
                        field={localize('com_ui_tars_extensions_parse')}
                        text={localize('com_ui_tars_extensions_parse_help', {
                          tokens: previewTokens.toLocaleString(),
                        })}
                      />
                    </div>
                    <p className="text-text-secondary text-xs">
                      {localize(
                        parse
                          ? 'com_ui_tars_extensions_parse_on'
                          : 'com_ui_tars_extensions_parse_off',
                      )}
                    </p>
                  </div>
                  <Switch
                    id="tars-extension-parse"
                    aria-label={localize('com_ui_tars_extensions_parse')}
                    checked={parse}
                    onCheckedChange={setParse}
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor="tars-extension-description" className="w-auto">
                  {localize('com_ui_tars_extensions_description')}
                </Label>
                <Hint
                  field={localize('com_ui_tars_extensions_description')}
                  text={localize('com_ui_tars_extensions_description_help')}
                />
              </div>
              <Input
                ref={entry ? firstFieldRef : undefined}
                id="tars-extension-description"
                maxLength={CUSTOM_EXTENSION_DESCRIPTION_MAX_LENGTH}
                value={description}
                aria-describedby="tars-extension-visibility"
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor="tars-extension-instructions" className="w-auto">
                  {localize('com_ui_tars_extensions_instructions')}
                </Label>
                <Hint
                  field={localize('com_ui_tars_extensions_instructions')}
                  text={localize('com_ui_tars_extensions_instructions_help')}
                />
              </div>
              <Textarea
                id="tars-extension-instructions"
                rows={5}
                maxLength={CUSTOM_EXTENSION_INSTRUCTIONS_MAX_LENGTH}
                value={instructions}
                placeholder={localize('com_ui_tars_extensions_instructions_placeholder')}
                aria-describedby="tars-extension-visibility"
                onChange={(event) => setInstructions(event.target.value)}
              />
            </div>

            <Alert id="tars-extension-visibility" variant="neutral" role="note">
              {localize('com_ui_tars_extensions_visibility_note')}
            </Alert>
          </div>
        }
        buttons={
          <Button variant="submit" onClick={save} disabled={!canSave}>
            {isSaving ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
