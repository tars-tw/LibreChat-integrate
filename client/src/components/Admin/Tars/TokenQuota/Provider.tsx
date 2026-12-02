import { cn } from '~/utils';

/**
 * Each provider keeps one categorical tint wherever it appears on the token
 * pages: its badge, its quota meter's resting fill, its default card. Static
 * class names so Tailwind sees them.
 */
const PROVIDER_LOOKS: Record<string, { label: string; tint: string; dot: string; bar: string }> = {
  openai: {
    label: 'OpenAI',
    tint: 'bg-series-4/15 text-text-primary',
    dot: 'bg-series-4',
    bar: 'bg-series-4',
  },
  gemini: {
    label: 'Gemini',
    tint: 'bg-series-2/15 text-text-primary',
    dot: 'bg-series-2',
    bar: 'bg-series-2',
  },
  anthropic: {
    label: 'Anthropic',
    tint: 'bg-series-3/15 text-text-primary',
    dot: 'bg-series-3',
    bar: 'bg-series-3',
  },
};

/** The providers pwc_tars meters, in the order the pages list them. */
export const PROVIDER_ORDER = ['openai', 'gemini', 'anthropic'] as const;

export const providerLook = (provider: string | null | undefined) =>
  PROVIDER_LOOKS[provider ?? ''] ?? {
    label: provider ?? '—',
    tint: 'bg-surface-tertiary text-text-secondary',
    dot: 'bg-text-tertiary',
    bar: 'bg-text-tertiary',
  };

/** A provider's name on its own tint, with its swatch. */
export function ProviderBadge({ provider }: { provider: string | null | undefined }) {
  const look = providerLook(provider);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        look.tint,
      )}
    >
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', look.dot)} />
      {look.label}
    </span>
  );
}

export type QuotaState = 'ok' | 'warning' | 'exceeded' | 'unlimited';

/** Where a spend stands against its ceiling: past it, past the warning share, or fine. */
export const quotaState = (
  used: number,
  limit: number | null,
  warningThreshold: number | null | undefined,
): { state: QuotaState; percent: number | null } => {
  if (limit == null || limit <= 0) {
    return { state: 'unlimited', percent: null };
  }
  const percent = Math.round((used / limit) * 100);
  if (percent >= 100) {
    return { state: 'exceeded', percent };
  }
  if (percent >= Math.round((warningThreshold ?? 0.8) * 100)) {
    return { state: 'warning', percent };
  }
  return { state: 'ok', percent };
};

const STATE_TEXT: Record<QuotaState, string> = {
  ok: 'text-text-secondary',
  warning: 'text-status-warning',
  exceeded: 'text-status-error',
  unlimited: 'text-text-secondary',
};

const STATE_BAR: Record<Exclude<QuotaState, 'ok' | 'unlimited'>, string> = {
  warning: 'bg-status-warning',
  exceeded: 'bg-status-error',
};

const compact = (value: number, locale?: string) =>
  new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);

/**
 * A spend against its ceiling: the provider, the share, `used / limit`, and a
 * bar in the provider's tint until it passes the warning share (amber) or the
 * ceiling (red). An uncapped one shows a faint full track and says so.
 */
export function QuotaMeter({
  provider,
  used,
  limit,
  warningThreshold,
  unlimitedLabel,
  note,
  showProvider = true,
}: {
  provider: string | null | undefined;
  used: number;
  limit: number | null;
  warningThreshold?: number | null;
  unlimitedLabel: string;
  /** A short note after the numbers, e.g. that the system default applies. */
  note?: string;
  showProvider?: boolean;
}) {
  const look = providerLook(provider);
  const { state, percent } = quotaState(used, limit, warningThreshold);
  const width = percent == null ? 100 : Math.min(percent, 100);
  let bar = look.bar;
  if (state === 'warning' || state === 'exceeded') {
    bar = STATE_BAR[state];
  } else if (state === 'unlimited') {
    bar = 'bg-border-medium';
  }

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        {showProvider ? (
          <span className="text-text-primary flex min-w-0 items-center gap-1.5 font-medium">
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', look.dot)} />
            <span className="truncate">{look.label}</span>
          </span>
        ) : (
          <span />
        )}
        {percent != null && (
          <span className={cn('shrink-0 font-medium tabular-nums', STATE_TEXT[state])}>
            {percent}%
          </span>
        )}
      </div>
      <div className="bg-surface-tertiary h-1.5 overflow-hidden rounded-full">
        <div
          className={cn('h-full rounded-full', state === 'unlimited' ? 'bg-border-medium' : bar)}
          style={{ width: `${width}%` }}
        />
      </div>
      <p className="text-text-secondary truncate text-xs tabular-nums">
        {limit == null || limit <= 0
          ? `${compact(used)} · ${unlimitedLabel}`
          : `${compact(used)} / ${compact(limit)}`}
        {note != null && ` · ${note}`}
      </p>
    </div>
  );
}
