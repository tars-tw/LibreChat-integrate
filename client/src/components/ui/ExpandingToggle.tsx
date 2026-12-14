import { Button, CheckboxGlyph } from '@librechat/client';
import { cn } from '~/utils';

/**
 * A header setting that is on or off. At rest it is only its check, the size of the header's
 * other icon actions; pointing at it or tabbing to it slides its name out, so the meaning is
 * there the moment it is wanted without the label taking the row. `expanded` keeps the name out
 * for a header with room for it.
 */
export default function ExpandingToggle({
  label,
  pressed,
  onPressedChange,
  disabled,
  expanded = false,
}: {
  label: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  disabled?: boolean;
  expanded?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="bare"
      onClick={() => {
        if (disabled) {
          return;
        }
        onPressedChange(!pressed);
      }}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      className="group h-8 shrink-0"
    >
      {/* One child, so the check and the name sit flush without the Button's own gap. */}
      <span className="flex items-center">
        {/* The button owns the state through `aria-pressed`; this is the mark, not a
          second control inside it. */}
        <span className="flex size-8 shrink-0 items-center justify-center">
          <CheckboxGlyph checked={pressed} />
        </span>
        <span
          aria-hidden="true"
          className={cn(
            'grid transition-all duration-(--resize-dur) ease-(--resize-ease) group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] motion-reduce:transition-none',
            expanded ? 'grid-cols-[1fr]' : 'grid-cols-[0fr]',
          )}
        >
          <span className="min-w-0 overflow-hidden">
            <span
              className={cn(
                'block pe-2.5 text-sm whitespace-nowrap transition-opacity duration-200 ease-out group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none',
                expanded ? 'opacity-100' : 'opacity-0',
              )}
            >
              {label}
            </span>
          </span>
        </span>
      </span>
    </Button>
  );
}
