import { Clock, CircleX, CircleCheck, CircleMinus, Lightbulb } from 'lucide-react';
import type { TTarsJsonField, TTarsNotificationTestStep } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { InfoRow } from './helpers';
import { TEAMS_KIND_KEYS, infoRows } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const STATUS_ICONS: Record<TTarsNotificationTestStep['status'], readonly [LucideIcon, string]> = {
  success: [CircleCheck, 'text-status-success'],
  failed: [CircleX, 'text-status-error'],
  skipped: [CircleMinus, 'text-text-tertiary'],
  pending: [Clock, 'text-status-warning'],
};

function InfoValue({ row }: { row: InfoRow }) {
  const localize = useLocalize();
  const { key, value } = row;

  if (typeof value === 'boolean') {
    return <>{localize(value ? 'com_ui_yes' : 'com_ui_no')}</>;
  }
  if (key === 'kind' && typeof value === 'string' && TEAMS_KIND_KEYS[value] != null) {
    return <>{localize(TEAMS_KIND_KEYS[value])}</>;
  }
  if (key === 'max_size' && typeof value === 'number') {
    return <>{`${(value / 1024 / 1024).toFixed(0)} MB`}</>;
  }
  if (Array.isArray(value)) {
    return <>{value.map((item: TTarsJsonField) => String(item)).join('、')}</>;
  }
  return <span className="break-all">{String(value)}</span>;
}

/**
 * One SMTP or Teams test, step by step: what was reached, how long it took, and the
 * details the admin can check against their own mail server or workflow (TLS version,
 * certificate, sign-in methods, the workflow's run id). A failed step carries pwc_tars's
 * hint on what to change.
 */
export default function TestSteps({ steps }: { steps: TTarsNotificationTestStep[] }) {
  const localize = useLocalize();

  if (steps.length === 0) {
    return null;
  }

  return (
    <ol className="space-y-2" aria-label={localize('com_ui_tars_notif_test_steps')}>
      {steps.map((step) => {
        const [Icon, color] = STATUS_ICONS[step.status] ?? STATUS_ICONS.pending;
        const rows = infoRows(step.info);
        return (
          <li
            key={step.step}
            className="border-border-light bg-surface-primary rounded-lg border px-3 py-2"
          >
            <div className="flex items-start gap-2">
              <Icon className={cn('mt-0.5 size-4 shrink-0', color)} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-text-primary text-sm font-medium">{step.label}</span>
                  {step.elapsed_ms > 0 && (
                    <span className="text-text-tertiary text-xs tabular-nums">
                      {localize('com_ui_tars_notif_elapsed_ms', { 0: String(step.elapsed_ms) })}
                    </span>
                  )}
                </div>
                {step.detail !== '' && (
                  <p className="text-text-secondary text-xs break-words">{step.detail}</p>
                )}
                {rows.length > 0 && (
                  <dl className="mt-1.5 grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
                    {rows.map((row) => (
                      <div key={row.key} className="contents">
                        <dt className="text-text-tertiary truncate">
                          {row.labelKey != null ? localize(row.labelKey) : row.key}
                        </dt>
                        <dd className="text-text-secondary min-w-0">
                          <InfoValue row={row} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {step.hint !== '' && (
                  <p className="text-status-warning mt-1.5 flex items-start gap-1 text-xs">
                    <Lightbulb className="mt-px size-3.5 shrink-0" aria-hidden />
                    <span>{step.hint}</span>
                  </p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
