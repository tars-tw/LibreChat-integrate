import * as React from 'react';
import { fieldControl, fieldEmbedded, fieldFlush, fieldInvalid } from './Field';
import { floatingField } from './floating';
import { cn } from '~/utils';
import './Field.css';

/** `title` edits a heading in place, so the field takes the heading's type scale. `inline` shares
 *  a row with icon Buttons, so it takes their height role and the row stays one height when a
 *  theme sizes fields and buttons apart. `floating` is the sign-in form field whose label rests
 *  inside it and lifts on focus. `flush` draws no border or ring because the surrounding frame owns
 *  the indicator, and `embedded` fills a list or popover row edge to edge. `seated` leaves room at
 *  its end for one icon Button drawn inside the field, which a phone draws larger. `tray` keeps the
 *  outline visible on a tray's secondary fill. `code` sets a name a machine reads, such as a
 *  variable. `search` leaves room at the start for a search icon the caller positions over the
 *  field. */
export const INPUT_VARIANTS: Record<
  | 'default'
  | 'inline'
  | 'title'
  | 'title-sm'
  | 'floating'
  | 'flush'
  | 'embedded'
  | 'seated'
  | 'tray'
  | 'code'
  | 'search',
  string
> = {
  default: '',
  search: 'ps-9',
  inline: 'h-theme-button',
  title: 'h-theme-field-lg text-2xl font-semibold tracking-tight',
  'title-sm': 'text-base font-semibold tracking-tight',
  floating: floatingField,
  flush: fieldFlush,
  embedded: fieldEmbedded,
  seated: 'pe-10 max-md:pe-12',
  /* The stock dark palette draws `border-control` in the tray's own secondary fill; `border-medium`
   * stays visible there, and high contrast palettes hold it to 3:1 on that fill too. */
  tray: 'lc-field-tray border-border-medium',
  code: 'font-mono',
};

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  colorTransition?: boolean;
  variant?: keyof typeof INPUT_VARIANTS;
};

/** Types whose native picker otherwise only opens from the small calendar/clock icon. */
const PICKER_TYPES = new Set(['date', 'datetime-local', 'month', 'time', 'week']);

/** Preflight strips the native file button down to bare text, so a file field draws it as a
 *  secondary button again; otherwise "Choose File" reads as the field's value, not a control. */
const FILE_CONTROL =
  'cursor-pointer file:me-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-surface-tertiary file:px-3 file:py-0.5 file:text-sm file:font-medium file:text-text-primary file:hover:bg-surface-hover';

const Input: React.ForwardRefExoticComponent<InputProps & React.RefAttributes<HTMLInputElement>> =
  React.forwardRef<HTMLInputElement, InputProps>(
    ({ className, colorTransition, variant = 'default', onClick, type, ...props }, ref) => {
      const handleClick = (event: React.MouseEvent<HTMLInputElement>) => {
        onClick?.(event);
        const target = event.currentTarget;
        if (
          typeof type === 'string' &&
          PICKER_TYPES.has(type) &&
          !target.disabled &&
          !target.readOnly
        ) {
          try {
            (target as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
          } catch {
            // Browsers without transient activation (e.g. a click that lost focus
            // mid-handler) throw here; the native icon click still works as a fallback.
          }
        }
      };

      return (
        <input
          type={type}
          className={cn(
            fieldControl,
            'ring-offset-surface-primary',
            fieldInvalid,
            INPUT_VARIANTS[variant],
            type === 'file' && FILE_CONTROL,
            colorTransition && 'transition-colors',
            className ?? '',
          )}
          onClick={handleClick}
          ref={ref}
          placeholder={variant === 'floating' ? ' ' : undefined}
          {...props}
        />
      );
    },
  );

Input.displayName = 'Input';

export { Input };
