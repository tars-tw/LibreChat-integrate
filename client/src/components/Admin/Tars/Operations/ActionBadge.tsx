import { actionConfig, actionTint, FALLBACK_ACTION } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * One action verb as its tinted icon and name. A verb pwc_tars adds later has no
 * entry here, so it falls back to a neutral badge showing its raw name.
 */
export default function ActionBadge({ action }: { action: string | null | undefined }) {
  const localize = useLocalize();
  const config = actionConfig(action);
  const Icon = config?.icon ?? FALLBACK_ACTION.icon;
  const { tint, icon } = actionTint(config?.tone ?? FALLBACK_ACTION.tone);
  const label = config != null ? localize(config.labelKey) : (action ?? '—');

  return (
    <span
      className={cn(
        'text-text-primary inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tint,
      )}
    >
      <Icon className={cn('size-3.5 shrink-0', icon)} aria-hidden />
      {label}
    </span>
  );
}
