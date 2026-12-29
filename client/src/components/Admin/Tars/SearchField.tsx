import { Search } from 'lucide-react';
import { fieldBase } from '@librechat/client';
import { cn } from '~/utils';

/** A search box over a list shown right beneath it, such as the choices laid out in a dialog. */
export default function SearchField({
  id,
  value,
  placeholder,
  invalid,
  disabled,
  onChange,
}: {
  id?: string;
  value: string;
  /** Also the field's accessible name. */
  placeholder: string;
  invalid?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className={cn(
        fieldBase,
        'min-h-[var(--theme-field-height,2.5rem)] items-center gap-2 bg-transparent',
        'has-[:focus-visible]:ring-focus-control has-[:focus-visible]:ring-2',
        invalid && 'border-status-error-border',
      )}
    >
      <Search className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
      <input
        id={id}
        type="text"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-invalid={invalid}
        className="text-text-primary placeholder:text-field-placeholder min-w-0 flex-1 bg-transparent text-sm outline-hidden"
      />
    </div>
  );
}
