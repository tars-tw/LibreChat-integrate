import { Plus, X } from 'lucide-react';
import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import { Button, FieldMessage, Label, TextareaAutosize } from '@librechat/client';
import type { KeyboardEvent } from 'react';
import type { ItemFlag, NewItem } from './draft';
import InlineText, { isComposing, keepInlineFocus } from './Inline';
import { profileLines } from '../validate';
import { useLocalize } from '~/hooks';
import { isTooLong } from './draft';
import { cn } from '~/utils';

const { profileMaxItemChars } = TARS_MEMORY_LIMITS;
/** A line this close to the limit shows its length, so the limit is no surprise. */
const NEAR_LIMIT = profileMaxItemChars - 20;
const INPUT_ID = 'tars-memory-profile-input';
const MESSAGE_ID = 'tars-memory-profile-message';

interface AddedProps {
  items: readonly NewItem[];
  flags: ReadonlyMap<number, ItemFlag>;
  heldLong: ReadonlySet<string>;
  input: string;
  canCommit: boolean;
  inputInvalid: boolean;
  onInputChange: (text: string) => void;
  /** Turns what the field holds, or `text` when given, into items. */
  onCommit: (text?: string) => void;
  /** Moves the newest item back into the empty field. */
  onPullBack: () => void;
  onEdit: (id: number, text: string) => void;
  onRemove: (id: number) => void;
  /** The counts line beside the label. */
  summary: string;
  over: boolean;
  /** What stops the save, under the hint. */
  error: string | null;
}

export default function Added({
  items,
  flags,
  heldLong,
  input,
  canCommit,
  inputInvalid,
  onInputChange,
  onCommit,
  onPullBack,
  onEdit,
  onRemove,
  summary,
  over,
  error,
}: AddedProps) {
  const localize = useLocalize();

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    /** Dialog's onEscapeKeyDown keeps the modal open while composing without blocking IME cancel. */
    if (isComposing(event)) {
      return;
    }
    /** Profile entries are strictly single-line, so Enter (including Shift+Enter) commits the line. */
    if (event.key === 'Enter') {
      event.preventDefault();
      onCommit();
      return;
    }
    if (event.key === 'Backspace' && input === '' && items.length > 0) {
      event.preventDefault();
      onPullBack();
    }
  };

  /** A pasted newline splits and commits immediately so every line becomes its own item. */
  const handleChange = (text: string) => {
    if (text.includes('\n')) {
      onCommit(text);
      return;
    }
    onInputChange(text);
  };

  const metaOf = (item: NewItem, flag: ItemFlag | undefined) => {
    if (flag?.exists) {
      return { danger: false, text: localize('com_ui_tars_memory_profile_exists') };
    }
    if (flag?.repeat) {
      return { danger: false, text: localize('com_ui_tars_memory_profile_repeat') };
    }
    const { length } = item.text;
    if (isTooLong(item.text, heldLong)) {
      return {
        danger: true,
        text: localize('com_ui_tars_memory_profile_too_long', {
          count: length,
          max: profileMaxItemChars,
        }),
      };
    }
    if (length >= NEAR_LIMIT) {
      return {
        danger: false,
        text: localize('com_ui_tars_memory_profile_length', {
          count: length,
          max: profileMaxItemChars,
        }),
      };
    }
    return null;
  };

  const [pendingLine] = profileLines(input);
  const inputLength =
    pendingLine != null && pendingLine.length >= NEAR_LIMIT
      ? {
          danger: isTooLong(pendingLine, heldLong),
          text: localize('com_ui_tars_memory_profile_length', {
            count: pendingLine.length,
            max: profileMaxItemChars,
          }),
        }
      : null;

  return (
    <section className="space-y-2" aria-labelledby={`${INPUT_ID}-label`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Label id={`${INPUT_ID}-label`} htmlFor={INPUT_ID} className="text-sm font-medium">
          {localize('com_ui_tars_memory_profile_new')}
        </Label>
        <span
          className={cn('text-xs', over ? 'text-text-destructive' : 'text-text-secondary')}
          aria-live="polite"
        >
          {summary}
        </span>
      </div>
      <div className="flex items-start gap-2">
        <TextareaAutosize
          id={INPUT_ID}
          variant="field"
          rows={1}
          maxRows={6}
          value={input}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={localize('com_ui_tars_memory_add_placeholder')}
          aria-labelledby={`${INPUT_ID}-label`}
          aria-describedby={MESSAGE_ID}
          aria-invalid={inputInvalid}
          className="resize-none"
        />
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          onClick={() => onCommit()}
          disabled={!canCommit}
        >
          <Plus className="size-4" aria-hidden="true" />
          {localize('com_ui_add')}
        </Button>
      </div>
      <div className="flex items-start justify-between gap-3">
        <FieldMessage
          id={MESSAGE_ID}
          message={error}
          hint={localize('com_ui_tars_memory_profile_input_hint')}
        />
        {inputLength && (
          <span
            className={cn(
              'shrink-0 text-xs leading-4',
              inputLength.danger ? 'text-text-destructive' : 'text-text-secondary',
            )}
          >
            {inputLength.text}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <ul className="space-y-1.5" aria-label={localize('com_ui_tars_memory_profile_new')}>
          {items.map((item) => {
            const flag = flags.get(item.id);
            const meta = metaOf(item, flag);
            const muted = flag?.exists || flag?.repeat;
            return (
              <li
                key={item.id}
                className={cn(
                  'bg-surface-tertiary flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
                  meta?.danger ? 'border-border-destructive' : 'border-transparent',
                )}
              >
                <div className="min-w-0 flex-1">
                  <InlineText
                    text={item.text}
                    editable
                    label={localize('com_ui_tars_memory_profile_edit_item', { text: item.text })}
                    editLabel={localize('com_ui_tars_memory_content')}
                    onCommit={(text) => onEdit(item.id, text)}
                    className={muted ? 'text-text-secondary' : 'text-text-primary'}
                  />
                  {meta && (
                    <p
                      className={cn(
                        'mt-0.5 text-xs',
                        meta.danger ? 'text-text-destructive' : 'text-text-secondary',
                      )}
                    >
                      {meta.text}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="row-action"
                  size="icon-xs"
                  className="shrink-0"
                  aria-label={localize('com_ui_tars_memory_profile_remove_item', {
                    text: item.text,
                  })}
                  onMouseDown={keepInlineFocus}
                  onClick={() => onRemove(item.id)}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
