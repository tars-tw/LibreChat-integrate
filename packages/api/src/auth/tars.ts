import { logger } from '@librechat/data-schemas';
import {
  TARS_LOGIN_ACCOUNT_LOCKED,
  TARS_LOGIN_INVALID_PASSWORD,
  TARS_LOGIN_NO_DEFAULT_PERMISSION,
} from 'librechat-data-provider';
import type { TTarsLoginAttempt } from 'librechat-data-provider';

/**
 * A pwc_tars menu node — the unit of authorization in pwc_tars (a UI feature,
 * binary access). The login response returns the union of menus across all the
 * user's effective roles as a tree. Stored verbatim so LibreChat can gate the
 * pwc_tars features it integrates exactly as pwc_tars does.
 */
export interface TarsMenuItem {
  id: number;
  title?: string;
  parent?: string | null;
  type?: string;
  url?: string | null;
  dom_id?: string;
  icon?: string;
  status?: number;
  children?: TarsMenuItem[];
}

/** Normalized pwc_tars user + authorization context after a successful login. */
export interface TarsUser {
  id: string;
  username: string;
  email: string;
  name?: string;
  avatar?: string;
  status: string;
  licenseStatus: string;
  roleId: number | null;
  /** The user's own role plus those of their enabled groups; what decides whether they are an admin. */
  roleIds: number[];
  groupIds: string | null;
  menuItems: TarsMenuItem[];
  librechatMenuKeys: string[];
}

interface TarsLoginResponseUser {
  id: string;
  username: string;
  email: string;
  display_name?: string | null;
  avatar?: string | null;
  status?: string | null;
  role_id?: number | null;
  user_group_id?: string | null;
}

interface TarsLoginResponse {
  token?: string;
  user?: TarsLoginResponseUser;
  menu_items?: TarsMenuItem[];
  librechat_menu_keys?: string[];
  /** The user's own role plus those of their enabled groups; absent from an older pwc_tars. */
  role_ids?: number[] | null;
  license_status?: string | null;
}

const DEFAULT_TIMEOUT_MS = 15000;
const LOGOUT_TIMEOUT_MS = 5000;

/**
 * The roles a login grants: pwc_tars's union of the user's own role and their enabled
 * groups' roles, or just the user's own role when an older pwc_tars sends no union.
 */
const toRoleIds = (roleIds: TarsLoginResponse['role_ids'], roleId: number | null): number[] => {
  if (Array.isArray(roleIds)) {
    return roleIds.map(Number).filter(Number.isInteger);
  }
  return roleId != null ? [roleId] : [];
};

const normalizeTarsUser = (
  user: TarsLoginResponseUser,
  menuItems: TarsMenuItem[],
  licenseStatus: string,
  librechatMenuKeys: string[],
  roleIds: TarsLoginResponse['role_ids'],
): TarsUser => ({
  id: user.id,
  username: user.username,
  email: user.email,
  /** pwc_tars does not trim `display_name`, so a blank one can arrive as `''` or whitespace. */
  name: user.display_name?.trim() || user.username,
  avatar: user.avatar ?? undefined,
  status: user.status ?? 'active',
  licenseStatus,
  roleId: user.role_id ?? null,
  roleIds: toRoleIds(roleIds, user.role_id ?? null),
  groupIds: user.user_group_id ?? null,
  menuItems,
  librechatMenuKeys,
});

/**
 * Recursively collects a flat set of menu access keys (`dom_id` and `url`) from
 * a pwc_tars menu tree, for O(1) backend gating of integrated pwc_tars features.
 */
export function flattenTarsMenuKeys(items: TarsMenuItem[]): string[] {
  const keys = new Set<string>();
  const visit = (nodes: TarsMenuItem[]): void => {
    for (const node of nodes) {
      if (node.dom_id) {
        keys.add(node.dom_id);
      }
      if (node.url) {
        keys.add(node.url);
      }
      if (node.children?.length) {
        visit(node.children);
      }
    }
  };
  visit(items);
  return [...keys];
}

/** Parses the comma-separated `TARS_ADMIN_ROLE_IDS` env into numeric role ids (default `[1]`). */
export function parseTarsAdminRoleIds(
  raw: string | undefined = process.env.TARS_ADMIN_ROLE_IDS,
): number[] {
  if (!raw?.trim()) {
    return [1];
  }
  const ids = raw
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((id) => Number.isInteger(id));
  return ids.length ? ids : [1];
}

/** Whether a pwc_tars role id maps to a LibreChat ADMIN. */
export function isTarsAdminRole(
  roleId: number | null,
  adminRoleIds: number[] = parseTarsAdminRoleIds(),
): boolean {
  return roleId != null && adminRoleIds.includes(roleId);
}

/** Whether any of a user's pwc_tars roles maps to a LibreChat ADMIN. */
export function hasTarsAdminRole(
  roleIds: number[] | null | undefined,
  adminRoleIds: number[] = parseTarsAdminRoleIds(),
): boolean {
  return (roleIds ?? []).some((roleId) => isTarsAdminRole(roleId, adminRoleIds));
}

/** Whether a stored set of pwc_tars menu keys grants access to a given menu key (dom_id or url). */
export function hasTarsMenuAccess(menuKeys: string[] | undefined, key: string): boolean {
  return !!menuKeys && menuKeys.includes(key);
}

/** The parts of a LibreChat user that decide access to a pwc_tars admin page. */
export interface TarsAccessUser {
  tarsId?: string | null;
  tarsRoleId?: number | null;
  /** The user's own role plus their enabled groups' roles, as of their last login. */
  tarsRoleIds?: number[] | null;
  tarsAdminMenuKeys?: string[] | null;
}

/**
 * Whether a linked user is a pwc_tars admin: their own role or a role one of their
 * enabled groups carries is an admin role (`tarsRoleIds`, resolved at login). An account
 * from before `tarsRoleIds` was stored falls back to its own role until it logs in again.
 */
export function isTarsAdminUser(
  user: Pick<TarsAccessUser, 'tarsRoleId' | 'tarsRoleIds'> | null | undefined,
  adminRoleIds: number[] = parseTarsAdminRoleIds(),
): boolean {
  if (!user) {
    return false;
  }
  return (
    isTarsAdminRole(user.tarsRoleId ?? null, adminRoleIds) ||
    hasTarsAdminRole(user.tarsRoleIds, adminRoleIds)
  );
}

/**
 * Whether a user may use a pwc_tars admin page whose LibreChat menu key is one
 * of `keys`. A tars admin ({@link isTarsAdminUser}) always may; anyone else needs one of those keys in
 * `tarsAdminMenuKeys` — the grants resolved from their role(s) at login, the
 * same set that decides whether the client shows the page at all.
 */
export function canUseTarsAdminPage(
  user: TarsAccessUser | null | undefined,
  keys: string[],
  adminRoleIds: number[] = parseTarsAdminRoleIds(),
): boolean {
  if (!user?.tarsId) {
    return false;
  }
  if (isTarsAdminUser(user, adminRoleIds)) {
    return true;
  }
  const granted = user.tarsAdminMenuKeys ?? [];
  return keys.some((key) => granted.includes(key));
}

/** pwc_tars's own codes for "no usable licence at all" — answered with the same 401 as bad credentials. */
const LICENSE_ERROR_CODES = new Set(['LICENSE_NOT_FOUND', 'LICENSE_VALIDATION_FAILED']);

interface TarsLoginErrorResponse {
  message?: string;
  license_status?: string;
  error_code?: string;
  remaining_attempts?: number;
  retry_after_seconds?: number;
}

const toCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;

/**
 * Why pwc_tars refused a sign-in, when the login page can say more: the tries left after a
 * wrong local password, how long the account stays locked, or that AD accepted the password
 * but no account could be created for lack of a default role. `undefined` for every other
 * refusal (unknown user, a pwc_tars without the lockout), which keeps the generic message.
 */
export function readTarsLoginAttempt(
  body: TarsLoginErrorResponse | null,
): TTarsLoginAttempt | undefined {
  if (body?.error_code === 'NO_DEFAULT_PERMISSION') {
    return { code: TARS_LOGIN_NO_DEFAULT_PERMISSION };
  }
  if (body?.error_code === 'ACCOUNT_LOCKED') {
    return {
      code: TARS_LOGIN_ACCOUNT_LOCKED,
      retryAfterSeconds: toCount(body.retry_after_seconds),
    };
  }
  const remainingAttempts = toCount(body?.remaining_attempts);
  if (body?.error_code === 'INVALID_PASSWORD' && remainingAttempts != null) {
    return { code: TARS_LOGIN_INVALID_PASSWORD, remainingAttempts };
  }
  return undefined;
}

/**
 * Thrown by {@link authenticateTars} when pwc_tars refused the password and reported how its
 * lockout stands, so `tarsStrategy` can hand that to the login page instead of the generic
 * auth-failed message.
 */
export class TarsLoginAttemptError extends Error {
  public readonly attempt: TTarsLoginAttempt;

  constructor(attempt: TTarsLoginAttempt) {
    super(attempt.code);
    this.name = 'TarsLoginAttemptError';
    this.attempt = attempt;
  }
}

/** The failure body `tarsStrategy` sends for a {@link TarsLoginAttemptError}; `undefined` for any other error. */
export function tarsLoginAttemptOf(error: unknown): TTarsLoginAttempt | undefined {
  return error instanceof TarsLoginAttemptError ? error.attempt : undefined;
}

/**
 * Thrown by {@link authenticateTars} when pwc_tars's 401 means "there is no
 * valid licence to check credentials against" (missing/undecryptable
 * `license.key`), not "these credentials are wrong". pwc_tars answers both
 * cases with a 401, so `tarsStrategy` needs this distinguished to send the
 * user to the licence upload flow instead of a generic auth-failed message —
 * the same signal `licenseStatus` on a successful {@link TarsUser} carries for
 * an *expired* (but present) licence.
 */
export class TarsLicenseError extends Error {
  public readonly licenseStatus: string;
  public readonly errorCode: string;

  constructor(message: string, licenseStatus: string, errorCode: string) {
    super(message);
    this.name = 'TarsLicenseError';
    this.licenseStatus = licenseStatus;
    this.errorCode = errorCode;
  }
}

/**
 * Verifies credentials against the pwc_tars Flask backend (`POST /api/auth/login`).
 * pwc_tars is the source of truth for authentication; LibreChat issues its own
 * tokens after this call succeeds.
 *
 * @returns the normalized tars user on success, or `null` when the backend
 *          rejects the credentials (401/403) or returns an unexpected payload.
 *          Connection/timeout failures throw so the strategy can surface a 5xx.
 * @throws {TarsLicenseError} when the 401 is pwc_tars reporting no valid
 *         licence rather than rejecting the credentials themselves.
 * @throws {TarsLoginAttemptError} when pwc_tars refused a local password and reported
 *         the tries left or the lock on the account.
 */
export async function authenticateTars(
  username: string,
  password: string,
  useSso = false,
  baseUrl: string | undefined = process.env.TARS_AUTH_URL,
): Promise<TarsUser | null> {
  if (!baseUrl) {
    throw new Error('TARS_AUTH_URL is not configured');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/auth/login`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, use_sso: useSso }),
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      const errorBody = (await response.json().catch(() => null)) as TarsLoginErrorResponse | null;
      if (errorBody?.error_code != null && LICENSE_ERROR_CODES.has(errorBody.error_code)) {
        throw new TarsLicenseError(
          errorBody.message ?? 'pwc_tars license is not active',
          errorBody.license_status ?? 'deactivate',
          errorBody.error_code,
        );
      }
      const attempt = readTarsLoginAttempt(errorBody);
      if (attempt) {
        throw new TarsLoginAttemptError(attempt);
      }
      return null;
    }

    if (!response.ok) {
      logger.error(`[authenticateTars] Unexpected status ${response.status} from ${url}`);
      throw new Error(`pwc_tars auth returned status ${response.status}`);
    }

    const data = (await response.json()) as TarsLoginResponse;
    if (!data?.user?.id) {
      logger.error('[authenticateTars] Missing user in pwc_tars login response');
      return null;
    }

    return normalizeTarsUser(
      data.user,
      data.menu_items ?? [],
      data.license_status ?? 'activate',
      data.librechat_menu_keys ?? [],
      data.role_ids,
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error(`[authenticateTars] Request to ${url} timed out`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Best-effort notification to pwc_tars that a user logged out (`POST /api/auth/logout`),
 * so pwc_tars can update its `last_active_at`. Never throws — logout must not depend on it.
 */
export async function notifyTarsLogout(
  tarsId: string,
  baseUrl: string | undefined = process.env.TARS_AUTH_URL,
): Promise<void> {
  if (!baseUrl || !tarsId) {
    return;
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/auth/logout`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS);

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: tarsId }),
      signal: controller.signal,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.warn(`[notifyTarsLogout] Failed to notify pwc_tars logout for ${tarsId}: ${reason}`);
  } finally {
    clearTimeout(timeout);
  }
}

/** Result of a pwc_tars registration attempt, mirroring the Flask `POST /api/auth/register` response. */
export interface TarsRegisterResult {
  status: number;
  message: string;
  user?: { id: string; username: string };
}

/**
 * Registers a new user against the pwc_tars Flask backend (`POST /api/auth/register`).
 * pwc_tars is the source of truth for user accounts; LibreChat provisions its linked
 * shadow user later, on the user's first login. Returns the upstream status and message
 * verbatim so the caller can mirror pwc_tars's behavior (e.g. 400 on duplicate username/email).
 */
export async function registerTars(
  username: string,
  email: string,
  password: string,
  baseUrl: string | undefined = process.env.TARS_AUTH_URL,
): Promise<TarsRegisterResult> {
  if (!baseUrl) {
    throw new Error('TARS_AUTH_URL is not configured');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/auth/register`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as TarsRegisterResult;
    return { status: response.status, message: data.message ?? '', user: data.user };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error(`[registerTars] Request to ${url} timed out`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Result of a pwc_tars password reset, mirroring the Flask `POST /api/auth/forget_password` response. */
export interface TarsForgotPasswordResult {
  status: number;
  message: string;
}

/**
 * Resets a user's password against the pwc_tars Flask backend
 * (`POST /api/auth/forget_password`). pwc_tars owns the password, so this is a thin
 * pass-through; it verifies the username/email match and sets the new password directly.
 * Returns the upstream status and message verbatim (e.g. 404 when no user matches).
 */
export async function resetTarsPassword(
  username: string,
  userEmail: string,
  newPassword: string,
  baseUrl: string | undefined = process.env.TARS_AUTH_URL,
): Promise<TarsForgotPasswordResult> {
  if (!baseUrl) {
    throw new Error('TARS_AUTH_URL is not configured');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/auth/forget_password`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, user_email: userEmail, new_password: newPassword }),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as TarsForgotPasswordResult;
    return { status: response.status, message: data.message ?? '' };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error(`[resetTarsPassword] Request to ${url} timed out`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Whether pwc_tars has SSO enabled and, if so, the normalized provider type. */
export interface TarsSsoStatus {
  enabled: boolean;
  type: 'ldap' | 'oidc' | 'saml' | null;
}

const TARS_SSO_TYPE_MAP: Record<string, TarsSsoStatus['type']> = {
  '1': 'ldap',
  ldap: 'ldap',
  '2': 'oidc',
  oidc: 'oidc',
  '3': 'saml',
  saml: 'saml',
};

const normalizeTarsSsoType = (type: unknown): TarsSsoStatus['type'] => {
  if (typeof type !== 'string') {
    return null;
  }
  return TARS_SSO_TYPE_MAP[type.toLowerCase()] ?? null;
};

/**
 * Reads pwc_tars SSO status (`GET /api/auth/sso/status`) so LibreChat's login page can
 * decide whether to offer the SSO (LDAP) option. Best-effort: any failure resolves to
 * `{ enabled: false, type: null }` so login simply falls back to local credentials.
 */
export async function getTarsSsoStatus(
  baseUrl: string | undefined = process.env.TARS_AUTH_URL,
): Promise<TarsSsoStatus> {
  const disabled: TarsSsoStatus = { enabled: false, type: null };
  if (!baseUrl) {
    return disabled;
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/auth/sso/status`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return disabled;
    }
    const data = (await response.json()) as { enabled?: boolean; type?: unknown };
    return { enabled: !!data?.enabled, type: normalizeTarsSsoType(data?.type) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.warn(`[getTarsSsoStatus] Failed to read pwc_tars SSO status: ${reason}`);
    return disabled;
  } finally {
    clearTimeout(timeout);
  }
}
