import { Mail, Send, CircleX, ListChecks, ChevronRight, MessagesSquare } from 'lucide-react';
import type { TTarsNotificationOverview } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { EmailState } from './helpers';
import { emailState } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type Tone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

const TONES: Record<Tone, { tint: string; icon: string }> = {
  neutral: { tint: 'bg-surface-tertiary', icon: 'text-text-secondary' },
  success: { tint: 'bg-status-success-subtle', icon: 'text-status-success' },
  warning: { tint: 'bg-status-warning-subtle', icon: 'text-status-warning' },
  error: { tint: 'bg-status-error-subtle', icon: 'text-status-error' },
  info: { tint: 'bg-series-2/15', icon: 'text-series-2' },
};

const EMAIL_STATES: Record<EmailState, { labelKey: TranslationKeys; tone: Tone }> = {
  verified: { labelKey: 'com_ui_tars_notif_email_verified', tone: 'success' },
  untested: { labelKey: 'com_ui_tars_notif_email_untested', tone: 'warning' },
  failed: { labelKey: 'com_ui_tars_notif_email_failed', tone: 'error' },
  disabled: { labelKey: 'com_ui_tars_notif_email_disabled', tone: 'neutral' },
  not_configured: { labelKey: 'com_ui_tars_notif_email_not_configured', tone: 'warning' },
};

const CARD_CLASS =
  'bg-surface-primary border-border-light flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left';

/**
 * One status tile: what it is, where it stands, and a line of detail to check it by. With
 * `onOpen` it is a button that opens the records behind its number (`openLabel` says which).
 */
function StatusCard({
  icon: Icon,
  tone,
  label,
  value,
  detail,
  loading,
  openLabel,
  onOpen,
}: {
  icon: LucideIcon;
  tone: Tone;
  label: string;
  value: string;
  detail?: string;
  loading: boolean;
  openLabel?: string;
  onOpen?: () => void;
}) {
  const body = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg',
          TONES[tone].tint,
        )}
      >
        <Icon className={cn('size-4.5', TONES[tone].icon)} />
      </span>
      <span className="min-w-0">
        <span className="text-text-secondary block truncate text-xs">{label}</span>
        <span className="text-text-primary block truncate text-lg leading-tight font-semibold tabular-nums">
          {loading ? '—' : value}
        </span>
        {!loading && detail != null && detail !== '' && (
          <span className="text-text-secondary block truncate text-xs" title={detail}>
            {detail}
          </span>
        )}
      </span>
    </>
  );
  if (onOpen == null) {
    return <div className={CARD_CLASS}>{body}</div>;
  }
  return (
    <button
      type="button"
      title={openLabel}
      onClick={onOpen}
      className={cn(
        CARD_CLASS,
        'group hover:bg-surface-secondary focus-visible:ring-ring-primary transition-colors focus-visible:ring-2 focus-visible:outline-none',
      )}
    >
      {body}
      <ChevronRight
        className="text-text-tertiary group-hover:text-text-primary ml-auto size-4 shrink-0 transition-colors"
        aria-hidden
      />
      {openLabel != null && <span className="sr-only">{openLabel}</span>}
    </button>
  );
}

/**
 * The page at a glance: whether mail can go out, how many Teams destinations are
 * proven, how many rules are on, and what the last week delivered. Counts leave out
 * test sends, so a round of testing does not read as traffic.
 */
export default function NotificationSummary({
  overview,
  loading,
  onOpenRecent,
}: {
  overview: TTarsNotificationOverview | null | undefined;
  loading: boolean;
  /** Opens 收件明細 on the last days' live deliveries with that status. */
  onOpenRecent?: (status: 'sent' | 'failed', days: number) => void;
}) {
  const localize = useLocalize();
  const busy = loading || overview == null;
  const email = overview ? EMAIL_STATES[emailState(overview.email)] : EMAIL_STATES.untested;
  const teams = overview?.teams ?? { total: 0, enabled: 0, verified: 0 };
  const recent = overview?.recent ?? { days: 7, sent: 0, failed: 0, skipped: 0 };
  const rules = overview?.rules ?? { total: 0, enabled: 0 };
  const days = String(recent.days);
  const waiting = overview?.waiting ?? 0;

  const teamsTone = (): Tone => {
    if (teams.total === 0) {
      return 'neutral';
    }
    return teams.verified < teams.enabled ? 'warning' : 'success';
  };

  return (
    <div
      role="group"
      aria-label={localize('com_ui_tars_notif_summary_label')}
      className="grid grid-cols-1 gap-2 min-[30rem]:grid-cols-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-5"
    >
      <StatusCard
        icon={Mail}
        tone={email.tone}
        label={localize('com_ui_tars_notif_card_email')}
        value={localize(email.labelKey)}
        detail={overview?.email.host ?? undefined}
        loading={busy}
      />
      <StatusCard
        icon={MessagesSquare}
        tone={teamsTone()}
        label={localize('com_ui_tars_notif_card_teams')}
        value={String(teams.total)}
        detail={
          teams.total > 0
            ? localize('com_ui_tars_notif_teams_verified', { 0: String(teams.verified) })
            : undefined
        }
        loading={busy}
      />
      <StatusCard
        icon={ListChecks}
        tone={rules.enabled > 0 ? 'info' : 'neutral'}
        label={localize('com_ui_tars_notif_card_rules')}
        value={String(rules.enabled)}
        detail={localize('com_ui_tars_notif_rules_total', { 0: String(rules.total) })}
        loading={busy}
      />
      <StatusCard
        icon={Send}
        tone={recent.sent > 0 ? 'success' : 'neutral'}
        label={localize('com_ui_tars_notif_card_sent', { 0: days })}
        value={recent.sent.toLocaleString()}
        detail={
          waiting > 0 ? localize('com_ui_tars_notif_waiting', { 0: String(waiting) }) : undefined
        }
        loading={busy}
        openLabel={localize('com_ui_tars_notif_card_open_sent', { 0: days })}
        onOpen={onOpenRecent != null ? () => onOpenRecent('sent', recent.days) : undefined}
      />
      <StatusCard
        icon={CircleX}
        tone={recent.failed > 0 ? 'error' : 'neutral'}
        label={localize('com_ui_tars_notif_card_failed', { 0: days })}
        value={recent.failed.toLocaleString()}
        detail={
          recent.skipped > 0
            ? localize('com_ui_tars_notif_skipped', { 0: String(recent.skipped) })
            : undefined
        }
        loading={busy}
        openLabel={localize('com_ui_tars_notif_card_open_failed', { 0: days })}
        onOpen={onOpenRecent != null ? () => onOpenRecent('failed', recent.days) : undefined}
      />
    </div>
  );
}
