import type {
  TTarsTokenUser,
  TTarsTokenUserQuota,
  TTarsTokenPersonProviderUsage,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { pickerLabel } from '../Audit/Picker';

/** The providers pwc_tars meters separately; `system` is its catch-all bucket. */
export const TOKEN_PROVIDERS = ['openai', 'gemini', 'anthropic'] as const;

type TokenProvider = (typeof TOKEN_PROVIDERS)[number];

const isTokenProvider = (provider: string | null | undefined): provider is TokenProvider =>
  TOKEN_PROVIDERS.includes(provider as TokenProvider);

/**
 * A person's usage on one quota row's own provider. Undefined when the person
 * was not read, or the row is on a provider pwc_tars does not split out.
 */
export const rowProviderUsage = (
  usage: TTarsTokenPersonProviderUsage | undefined,
  provider: string | null | undefined,
): number | undefined =>
  usage == null || !isTokenProvider(provider) ? undefined : usage.usage_by_provider[provider];

/** A quota's owner in the shape the report's person scope takes; null for a row with no user. */
export const quotaPerson = (quota: TTarsTokenUserQuota): TTarsTokenUser | null =>
  quota.user_id == null || quota.user_id === ''
    ? null
    : {
        id: String(quota.user_id),
        username: quota.username ?? null,
        display_name: quota.display_name ?? null,
        email: quota.email ?? null,
        allowed_domains: [],
        group_id: quota.user_group_id ?? null,
      };

export type TokenResetType = 'never' | 'daily' | 'monthly' | 'yearly';

export const RESET_TYPES: TokenResetType[] = ['never', 'daily', 'monthly', 'yearly'];

export const RESET_LABEL_KEYS: Record<TokenResetType, TranslationKeys> = {
  never: 'com_ui_tars_quota_reset_never',
  daily: 'com_ui_tars_quota_reset_daily',
  monthly: 'com_ui_tars_quota_reset_monthly',
  yearly: 'com_ui_tars_quota_reset_yearly',
};

/** Only monthly and yearly resets have a day to land on. */
export const usesResetDay = (resetType: string | null): boolean =>
  resetType === 'monthly' || resetType === 'yearly';

/**
 * pwc_tars stores a personal quota's status as the *string* `'true'` / `'false'`,
 * and its enforcement (`services/token_quota.py`, `status == "true"`) honours no
 * other value — an override saved as `'active'` is silently never applied.
 */
export const QUOTA_STATUS_ON = 'true';
export const QUOTA_STATUS_OFF = 'false';

export const isActiveQuota = (quota: Pick<TTarsTokenUserQuota, 'status'>): boolean =>
  String(quota.status).toLowerCase() === QUOTA_STATUS_ON;

/**
 * pwc_tars spells "no ceiling" as `-1`, not as null — `_build_quota_result`
 * short-circuits on `limit == -1`, while a null limit means the rule is *unset*
 * and enforcement falls through to the next level (or skips a personal override
 * entirely, via `custom_limit.isnot(None)`). The two must never be conflated.
 */
export const UNLIMITED = -1;

export const isUnlimited = (value: number | null | undefined): boolean => value === UNLIMITED;

/** The enforceable ceiling, or null when there is none to compare usage against. */
export const capOf = (value: number | null | undefined): number | null =>
  value == null || value <= 0 ? null : value;

export const formatLimit = (
  value: number | null | undefined,
  unlimited: string,
  unset = '—',
): string => {
  if (isUnlimited(value)) {
    return unlimited;
  }
  return value == null ? unset : value.toLocaleString();
};

export const formatThreshold = (value: number | null | undefined): string =>
  value == null ? '—' : `${Math.round(value * 100)}%`;

/** The ceiling actually applied: the higher of the personal quota and the system default */
export const effectiveLimitOf = (quota: TTarsTokenUserQuota): number | null =>
  quota.effective_limit !== undefined ? quota.effective_limit : quota.custom_limit;

/** The personal limit is set but not what is enforced (below the default, or suspended). */
export const isQuotaOverridden = (quota: TTarsTokenUserQuota): boolean =>
  quota.custom_limit != null &&
  quota.effective_source != null &&
  quota.effective_source !== 'personal' &&
  quota.custom_limit !== quota.effective_limit;

/** `-1` is pwc_tars's "no ceiling", the highest ceiling there is. */
const limitRank = (limit: number): number => (limit === UNLIMITED ? Infinity : limit);

/**
 * Whether pwc_tars would enforce a personal ceiling: only one *higher* than the
 * provider's active system default is (`get_effective_quota`), so a personal
 * quota can raise a person's ceiling but never lower it. `systemDefault` is the
 * active default's `default_user_limit`, null when there is none.
 */
export const personalLimitApplies = (
  personal: number | null,
  systemDefault: number | null | undefined,
): boolean =>
  personal != null && (systemDefault == null || limitRank(personal) > limitRank(systemDefault));

/** A ceiling as people read it: `無限額`, or the number in short (`22.2萬`). */
export const readableCeiling = (
  limit: number | null | undefined,
  unlimited: string,
  locale?: string,
): string => {
  if (limit == null) {
    return '—';
  }
  if (isUnlimited(limit)) {
    return unlimited;
  }
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
    limit,
  );
};

type PersonName = { display_name?: string | null; username?: string | null };

/** The name to show for a person: `display_name` when set, else `username`, else `fallback`. */
export const personName = (person: PersonName, fallback = ''): string =>
  pickerLabel(person.display_name, person.username, fallback);

/**
 * pwc_tars often leaves `display_name` unset, or sets it equal to `username`.
 * Rendering both fields naively then repeats the same string on two lines, which
 * is what made the user picker and member lists hard to scan. This picks one
 * bold identity line and a secondary line that never restates it.
 */
export const personIdentity = (
  person: PersonName & { email?: string | null },
  fallbackId: string,
): { primary: string; secondary: string | null } => {
  const primary = personName(person, fallbackId);
  const hasOwnDisplayName = primary === person.display_name && primary !== person.username;
  const secondary = [hasOwnDisplayName ? person.username : null, person.email]
    .filter((part): part is string => part != null && part !== '')
    .join(' · ');
  return { primary, secondary: secondary === '' ? null : secondary };
};

/** Token 稽核 (the usage report) and the menu grant that opens it. */
export const TOKEN_REPORT_PATH = '/audit/tokens';
export const TOKEN_REPORT_MENU_KEY = 'audit.tokens';

/** Router state Token 額度設定 sends to open one person's last 30 days on Token 稽核. */
export type TokenReportState = { tokenReportPerson: TTarsTokenUser };

export const personReportState = (person: TTarsTokenUser): TokenReportState => ({
  tokenReportPerson: person,
});

/** The person a navigation asked the report to open on; null for any other arrival. */
export const personFromReportState = (state: unknown): TTarsTokenUser | null => {
  const person = (state as Partial<TokenReportState> | null)?.tokenReportPerson;
  return person != null && typeof person.id === 'string' && person.id !== '' ? person : null;
};
