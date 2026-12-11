import { useId, useRef, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Eye, Braces, EyeOff } from 'lucide-react';
import { Input, Label, Button, Textarea, DropdownPopup } from '@librechat/client';
import type { TTarsNotificationVariable } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import { RequiredMark } from '../Rules/fields';
import { insertVariable } from './draft';
import { useLocalize } from '~/hooks';

/** 插入變數: the event's values by their names, each put in as `{{ key }}`. */
function VariableMenu({
  field,
  variables,
  onPick,
}: {
  field: string;
  variables: TTarsNotificationVariable[];
  onPick: (key: string) => void;
}) {
  const localize = useLocalize();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const items: MenuItemProps[] = variables.map((variable) => ({
    id: variable.key,
    label: variable.label,
    onClick: () => onPick(variable.key),
  }));

  return (
    <DropdownPopup
      menuId={menuId}
      portal
      focusLoop
      unmountOnHide
      isOpen={open}
      setIsOpen={setOpen}
      items={items}
      className="max-h-72 overflow-y-auto"
      trigger={
        <Button variant="ghost" size="xs" asChild>
          <MenuButton
            aria-label={localize('com_ui_tars_notif_tpl_insert_variable_into', { 0: field })}
          >
            <Braces className="mr-1 size-3.5" aria-hidden />
            {localize('com_ui_tars_notif_tpl_insert_variable')}
          </MenuButton>
        </Button>
      }
    />
  );
}

/**
 * A line or a paragraph of template text, with 插入變數 putting a value where the caret
 * is. Variables are shown as written (`{{ key }}`), the way pwc_tars reads them.
 */
export function TextField({
  id,
  label,
  value,
  onChange,
  variables,
  limit,
  multiline = false,
  required = false,
  placeholder,
  error,
  hideLabel = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  variables: TTarsNotificationVariable[];
  limit: number;
  multiline?: boolean;
  required?: boolean;
  placeholder?: string;
  error?: string;
  hideLabel?: boolean;
}) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const errorId = `${id}-error`;

  const pick = (key: string) => {
    const element = ref.current;
    const next = insertVariable(
      value,
      key,
      element?.selectionStart ?? null,
      element?.selectionEnd ?? null,
    );
    onChange(next.text.slice(0, limit));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(next.caret, next.caret);
    });
  };

  const shared = {
    id,
    ref,
    value,
    maxLength: limit,
    placeholder,
    'aria-invalid': error != null,
    'aria-describedby': error != null ? errorId : undefined,
    'aria-label': hideLabel ? label : undefined,
  };

  const menu =
    variables.length > 0 ? (
      <VariableMenu field={label} variables={variables} onPick={pick} />
    ) : null;
  const control = multiline ? (
    <Textarea {...shared} rows={3} onChange={(event) => onChange(event.target.value)} />
  ) : (
    <Input {...shared} onChange={(event) => onChange(event.target.value)} />
  );

  return (
    <div className="min-w-0 space-y-1">
      {hideLabel ? (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">{control}</div>
          {menu != null && <div className="pt-1.5">{menu}</div>}
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-2">
            <Label htmlFor={id}>
              {label}
              {required && <RequiredMark />}
            </Label>
            {menu}
          </div>
          {control}
        </>
      )}
      {error != null && (
        <p id={errorId} className="text-status-error-strong text-xs">
          {error}
        </p>
      )}
    </div>
  );
}

/** Shows or hides a block in the notification without losing what it says. */
export function HideToggle({
  hidden,
  onChange,
  name,
}: {
  hidden: boolean;
  onChange: (hidden: boolean) => void;
  name: string;
}) {
  const localize = useLocalize();
  const label = localize(
    hidden ? 'com_ui_tars_notif_tpl_show_block' : 'com_ui_tars_notif_tpl_hide_block',
    { 0: name },
  );
  return (
    <Button
      variant="ghost"
      size="icon-button-sm"
      aria-pressed={hidden}
      aria-label={label}
      title={label}
      onClick={() => onChange(!hidden)}
    >
      {hidden ? (
        <EyeOff className="text-text-tertiary size-4" aria-hidden />
      ) : (
        <Eye className="size-4" aria-hidden />
      )}
    </Button>
  );
}
