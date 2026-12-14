import { useId } from 'react';
import { Switch } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Shows or hides the generated scripts, data dumps and logs of a file list; says how many
 *  are hidden while they are. */
export default function IntermediateSwitch({
  count,
  checked,
  onCheckedChange,
  className,
}: {
  count: number;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
}) {
  const localize = useLocalize();
  const labelId = useId();
  const hintId = useId();
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <span id={labelId} className="text-text-primary block text-xs">
          {localize('com_files_show_intermediate')}
        </span>
        {!checked && (
          <span id={hintId} className="text-text-secondary block text-xs">
            {localize('com_files_hidden_intermediate', { 0: count })}
          </span>
        )}
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-labelledby={labelId}
        aria-describedby={checked ? undefined : hintId}
      />
    </div>
  );
}
