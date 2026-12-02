import { useMemo, useRef, useState } from 'react';
import * as Select from '@ariakit/react/select';
import * as Combobox from '@ariakit/react/combobox';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  Label,
  fieldBase,
  useListEscape,
  useDialogDepth,
  usePopoverZIndex,
  disabledWithinFillClasses,
} from '@librechat/client';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** A type rather than an interface, so a list of these also passes as `Dropdown` options. */
export type PickerOption = {
  value: string;
  label: string;
};

/**
 * The first candidate that is actually readable.
 *
 * pwc_tars stores optional display names as nullable strings, so a person who
 * never set one can arrive as `''` rather than `null` — and `??` would keep
 * that empty string, leaving a blank row at the top of the list.
 */
export const pickerLabel = (...candidates: (string | null | undefined)[]): string => {
  for (const candidate of candidates) {
    if (candidate != null && candidate.trim() !== '') {
      return candidate;
    }
  }
  return '';
};

/**
 * A searchable multi-select for the admin pages.
 *
 * `MultiSelect` from `@librechat/client` has no search box, and these lists are
 * every user, group and knowledge base in the tenant. Built on the same Ariakit
 * select as `Dropdown`, so the list is placed like every other list: it opens
 * upward or shortens itself instead of running past a dialog's edge, layers over
 * the dialog, and Escape closes the list alone.
 */
export default function Picker({
  id,
  label,
  options,
  selected,
  onChange,
  placeholder,
  disabled,
  chips = false,
  single = false,
}: {
  id: string;
  /** Omit only when the caller renders its own `<Label htmlFor={id}>`. */
  label?: string;
  options: PickerOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  disabled?: boolean;
  /** Show every pick as a removable chip instead of a one-line summary. */
  chips?: boolean;
  /** At most one pick: choosing another replaces it and closes the list. */
  single?: boolean;
}) {
  const localize = useLocalize();
  const [filter, setFilter] = useState('');
  const anchorRef = useRef<HTMLDivElement>(null);
  const inDialog = useDialogDepth() > 0;
  const popoverZIndex = usePopoverZIndex();

  const combobox = Combobox.useComboboxStore({
    resetValueOnHide: true,
    value: filter,
    setValue: setFilter,
  });
  const select = Select.useSelectStore({
    combobox,
    value: single ? (selected[0] ?? '') : selected,
  });
  const open = select.useState('open');

  useListEscape(open, select.hide, () => [anchorRef.current, select.getState().popoverElement]);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle === ''
      ? options
      : options.filter((option) => option.label.toLowerCase().includes(needle));
  }, [options, filter]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const labelByValue = useMemo(
    () => new Map(options.map((option) => [option.value, option.label])),
    [options],
  );

  const toggle = (value: string) => {
    if (single) {
      onChange(selected.includes(value) ? [] : [value]);
      select.hide();
      return;
    }
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  /** One pick reads better as its own name than as a count. */
  const summarize = (): string => {
    if (selected.length === 0) {
      return placeholder;
    }
    if (selected.length === 1) {
      return labelByValue.get(selected[0]) ?? placeholder;
    }
    return localize('com_ui_tars_audit_selected_count', { 0: String(selected.length) });
  };
  const summary = summarize();
  const showChips = chips && selected.length > 0;

  /** The field's padding and the gaps between chips open the list too, as the field itself. */
  const openFromField = (event: ReactMouseEvent<HTMLElement>) => {
    if (disabled || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    select.toggle();
    select.getState().selectElement?.focus();
  };

  const renderChip = (value: string) => {
    /** A pick whose option is gone (a removed user) still shows, so it can be removed. */
    const chipLabel = labelByValue.get(value) ?? value;
    return (
      <span
        key={value}
        className="bg-surface-tertiary text-text-primary inline-flex max-w-full items-center gap-1 rounded-full py-0.5 ps-2.5 pe-1 text-xs"
      >
        <span className="truncate" title={chipLabel}>
          {chipLabel}
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-label={localize('com_ui_tars_audit_remove_option', { 0: chipLabel })}
          onClick={() => toggle(value)}
          className="text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:ring-focus-control rounded-full p-0.5 focus-visible:ring-2 focus-visible:outline-hidden"
        >
          <X className="size-3" aria-hidden />
        </button>
      </span>
    );
  };

  return (
    <div className="space-y-1.5">
      {label != null && <Label htmlFor={id}>{label}</Label>}
      <div
        ref={anchorRef}
        onMouseDown={openFromField}
        className={cn(
          fieldBase,
          'min-h-[var(--theme-field-height,2.5rem)] cursor-pointer items-center gap-2 bg-transparent py-1.5',
          'has-[:focus-visible]:ring-focus-control has-[:focus-visible]:ring-2',
          disabled && ['cursor-not-allowed opacity-50', disabledWithinFillClasses],
        )}
      >
        <div
          onMouseDown={openFromField}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        >
          {showChips && (
            <span id={`${id}-picks`} className="contents">
              {selected.map(renderChip)}
            </span>
          )}
          <Select.Select
            store={select}
            id={id}
            disabled={disabled}
            aria-describedby={showChips ? `${id}-picks` : undefined}
            className={cn(
              'flex min-h-6 cursor-pointer items-center bg-transparent text-start outline-hidden disabled:cursor-not-allowed',
              /* Beside chips the trigger takes only the room left on their last line, so it never
                 wraps onto a blank line of its own; the field around it still opens the list. */
              showChips ? 'min-w-0 flex-[1_1_0%]' : 'min-w-16 flex-1',
            )}
          >
            {!showChips && (
              <span
                className={cn('block truncate', selected.length === 0 && 'text-text-secondary')}
                title={selected.length > 0 ? summary : undefined}
              >
                {summary}
              </span>
            )}
          </Select.Select>
        </div>
        {selected.length > 0 && !disabled && (
          <button
            type="button"
            aria-label={localize('com_ui_clear')}
            onClick={() => onChange([])}
            className="text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:ring-focus-control shrink-0 rounded p-0.5 focus-visible:ring-2 focus-visible:outline-hidden"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
        <ChevronDown
          className="text-text-secondary pointer-events-none size-4 shrink-0"
          aria-hidden
        />
      </div>

      <Select.SelectPopover
        store={select}
        unmountOnHide
        /* A modal dialog traps focus inside its own DOM, so inside one the list
           renders in place, as `Dropdown` does. */
        portal={!inDialog}
        getAnchorRect={() => anchorRef.current?.getBoundingClientRect() ?? null}
        gutter={4}
        /* Short enough to open below a field low in a dialog rather than flip over its title. */
        style={{
          zIndex: inDialog ? popoverZIndex : undefined,
          maxHeight: 'min(18rem, var(--popover-available-height, 100dvh))',
        }}
        data-variant="field"
        wrapperProps={{ className: 'popover-field-wrapper' }}
        className="popover-ui [pointer-events:auto] z-40 text-sm"
      >
        <div className="sticky -top-2 z-10 -mx-2 -mt-2 mb-1 bg-inherit px-2 pt-2 pb-1.5">
          <div className="relative">
            <Search
              className="text-text-tertiary size-theme-icon pointer-events-none absolute inset-s-2 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <Combobox.Combobox
              store={combobox}
              autoSelect
              placeholder={localize('com_ui_tars_audit_search_placeholder')}
              aria-label={localize('com_ui_tars_audit_search_placeholder')}
              className="border-border-control text-text-primary placeholder:text-field-placeholder w-full rounded-lg border bg-inherit py-1.5 ps-8 pe-2 text-sm focus:outline-hidden"
            />
          </div>
        </div>
        <Combobox.ComboboxList
          store={combobox}
          aria-multiselectable={!single}
          className="flex flex-col"
        >
          {visible.map((option) => {
            const checked = selectedSet.has(option.value);
            return (
              <Combobox.ComboboxItem
                key={option.value}
                value={option.value}
                setValueOnClick={false}
                hideOnClick={false}
                onClick={() => toggle(option.value)}
                className="select-item"
                render={
                  <Select.SelectItem
                    value={option.value}
                    setValueOnClick={false}
                    hideOnClick={false}
                  />
                }
              >
                {!single && (
                  <span
                    aria-hidden
                    className={cn(
                      'size-theme-checkbox rounded-theme-checkbox flex shrink-0 items-center justify-center border',
                      checked
                        ? 'bg-surface-submit text-text-on-status border-transparent'
                        : 'border-border-xheavy',
                    )}
                  >
                    {checked && <Check className="size-3" />}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate" title={option.label}>
                  {option.label}
                </span>
                {single && checked && (
                  <Check className="text-text-primary size-4 shrink-0" aria-hidden />
                )}
              </Combobox.ComboboxItem>
            );
          })}
        </Combobox.ComboboxList>
        {visible.length === 0 && (
          <div className="text-text-secondary px-2 py-6 text-center text-sm" aria-hidden="true">
            {localize('com_ui_no_results_found')}
          </div>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {visible.length === 0 ? localize('com_ui_no_results_found') : ''}
        </div>
      </Select.SelectPopover>
    </div>
  );
}
