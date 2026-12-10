import { Info } from 'lucide-react';
import { Spinner, InfoHoverCard, TooltipAnchor } from '@librechat/client';
import { formatTokens, shortDate } from './Report/helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type RecentStatus = 'loading' | 'error' | 'ready';

type Period = { start: string; end: string };

/** `linked`: the figures open the person's report, which only a Token 稽核 grant can read. */
type InfoProps = { period: Period; linked: boolean };

/** `11/10–12/10`, the period the usage column covers. */
const periodText = ({ start, end }: Period): string => `${shortDate(start)}–${shortDate(end)}`;

/**
 * Why this number differs from the others on the row and from the report's
 * person total: one provider, the report's own count, other models left out.
 * Says the figures open the report only when they do.
 */
function RecentInfo({ period, linked }: InfoProps) {
  const localize = useLocalize();
  const text = localize('com_ui_tars_quota_recent_info', { 0: periodText(period) });
  return (
    <InfoHoverCard
      text={linked ? `${text}${localize('com_ui_tars_quota_recent_info_open')}` : text}
    >
      <Info className="text-text-tertiary size-3.5" aria-hidden="true" />
    </InfoHoverCard>
  );
}

/** The column header: its name, what it counts on hover, and the period in small print. */
export function RecentHeader({ period, linked }: InfoProps) {
  const localize = useLocalize();
  return (
    <span className="flex flex-col items-end px-3 py-2 text-right">
      <span className="inline-flex items-center gap-1">
        {localize('com_ui_tars_quota_recent_col')}
        <RecentInfo period={period} linked={linked} />
      </span>
      <span className="text-text-tertiary text-2xs font-normal tabular-nums">
        {periodText(period)}
      </span>
    </span>
  );
}

/**
 * One row's usage on its own provider over the period. A figure above zero opens
 * the person's report for the same period, where it can be checked line by line.
 */
export function RecentCell({
  value,
  status,
  person,
  period,
  onOpen,
}: {
  value: number | undefined;
  status: RecentStatus;
  person: string;
  period: Period;
  onOpen?: () => void;
}) {
  const localize = useLocalize();

  if (value == null && status === 'loading') {
    return (
      <span className="inline-flex" role="status" aria-label={localize('com_ui_loading')}>
        <Spinner tone="secondary" size={16} />
      </span>
    );
  }

  if (value == null) {
    const reason = localize(
      status === 'error' ? 'com_ui_tars_quota_recent_error' : 'com_ui_tars_quota_recent_none',
    );
    return (
      <TooltipAnchor
        description={reason}
        side="top"
        render={
          <span className="text-text-tertiary cursor-help" aria-label={reason}>
            —
          </span>
        }
      />
    );
  }

  if (value === 0 || onOpen == null) {
    return (
      <span className={cn(value === 0 ? 'text-text-tertiary' : 'text-text-primary')}>
        {formatTokens(value)}
      </span>
    );
  }

  const label = localize('com_ui_tars_quota_recent_open', {
    0: person,
    1: periodText(period),
  });
  return (
    <TooltipAnchor
      description={label}
      side="top"
      render={
        <button
          type="button"
          onClick={onOpen}
          aria-label={`${formatTokens(value)} · ${label}`}
          className="text-text-primary hover:text-accent-primary focus-visible:ring-focus-control decoration-border-heavy hover:decoration-accent-primary rounded-sm underline decoration-dotted underline-offset-4 transition-colors hover:decoration-solid focus-visible:ring-2 focus-visible:outline-hidden"
        >
          {formatTokens(value)}
        </button>
      }
    />
  );
}

/** The card layout's label for the same figure, with the same explanation. */
export function RecentLabel({ period, linked }: InfoProps) {
  const localize = useLocalize();
  return (
    <span className="text-text-secondary inline-flex items-center gap-1 @5xl:hidden">
      {localize('com_ui_tars_quota_recent_card', { 0: periodText(period) })}
      <RecentInfo period={period} linked={linked} />
    </span>
  );
}
