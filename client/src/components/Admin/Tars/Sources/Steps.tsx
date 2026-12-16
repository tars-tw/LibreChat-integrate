import { Check } from 'lucide-react';
import { cn } from '~/utils';

export interface StepItem<K extends string> {
  key: K;
  label: string;
}

/**
 * A numbered step indicator for the multi-step source dialogs.
 *
 * Given `onSelect`, every other step that `canSelect` allows becomes a button, so a form can go
 * back to a finished step, or move freely once nothing stands in the way.
 */
export default function Steps<K extends string>({
  steps,
  current,
  onSelect,
  canSelect,
}: {
  steps: StepItem<K>[];
  current: K;
  onSelect?: (key: K) => void;
  canSelect?: (key: K) => boolean;
}) {
  const currentIndex = steps.findIndex((item) => item.key === current);

  return (
    <ol className="flex shrink-0 items-center gap-2 text-sm">
      {steps.map((item, index) => {
        const done = index < currentIndex;
        const active = index === currentIndex;
        const selectable = !active && onSelect != null && (canSelect?.(item.key) ?? true);
        const content = (
          <>
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                active && 'bg-surface-submit text-text-on-status',
                done && 'bg-surface-tertiary text-text-primary',
                !active && !done && 'border-border-medium text-text-tertiary border',
              )}
              aria-hidden
            >
              {done ? <Check className="size-3.5" /> : index + 1}
            </span>
            <span
              className={cn(
                'truncate',
                active ? 'text-text-primary font-medium' : 'text-text-secondary',
                selectable && 'group-hover:text-text-primary',
              )}
            >
              {item.label}
            </span>
          </>
        );

        return (
          <li
            key={item.key}
            aria-current={active ? 'step' : undefined}
            className="flex min-w-0 items-center gap-2"
          >
            {index > 0 && <span className="bg-border-medium h-px w-8 shrink-0" aria-hidden />}
            {selectable ? (
              <button
                type="button"
                onClick={() => onSelect(item.key)}
                className="group focus-visible:ring-focus-control flex min-w-0 items-center gap-2 rounded-md py-0.5 pe-1.5 outline-hidden focus-visible:ring-2"
              >
                {content}
              </button>
            ) : (
              <span className="flex min-w-0 items-center gap-2 py-0.5">{content}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
