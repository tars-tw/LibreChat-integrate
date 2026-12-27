import jwt from 'jsonwebtoken';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';

/** LiteLLM's `GENERIC_CLIENT_SECRET`: what proves a token request comes from the gateway. */
export const GATEWAY_SIGN_IN_SECRET_ENV = 'TARS_LITELLM_SSO_SECRET';

/** A shorter secret is treated as unset, as the Workflow ticket secret is. */
export const MIN_GATEWAY_SIGN_IN_SECRET_LENGTH = 32;

/**
 * Seconds an authorization code stays redeemable. LiteLLM redeems it on the redirect that
 * delivers it, so this only bounds a leaked URL. A security bound, deliberately not configurable.
 */
export const CODE_TTL_SECONDS = 60;

/** Seconds LiteLLM has to read the user with the access token; it reads once, right away. */
export const ACCESS_TOKEN_TTL_SECONDS = 300;

const ISSUER = 'librechat';
const CODE_AUDIENCE = 'tars-llm-code';
const ACCESS_AUDIENCE = 'tars-llm-userinfo';

/** The parts of a LibreChat user LiteLLM is told. */
export interface GatewaySignInUser {
  tarsId?: string | null;
  username?: string | null;
  name?: string | null;
  email?: string | null;
}

/** What LiteLLM reads from the userinfo endpoint; `sub` is the pwc_tars user id. */
export interface GatewayUserInfo {
  sub: string;
  preferred_username: string;
  name?: string;
  email?: string;
}

/** What a code is bound to: the client it was issued to and where it was sent. */
export interface GatewayCodeBinding {
  clientId: string;
  redirectUri: string;
  /** PKCE S256 challenge, when the client sent one. */
  codeChallenge?: string;
}

export interface RedeemedCode {
  user: GatewayUserInfo;
  jti: string;
  /** Seconds since the epoch. */
  expiresAt: number;
}

interface CodeClaims extends Omit<GatewayUserInfo, 'sub'> {
  cid: string;
  uri: string;
  pkce?: string;
}

/** The client secret, or null while it is missing or too short. */
export function resolveGatewaySignInSecret(
  value: string | undefined = process.env[GATEWAY_SIGN_IN_SECRET_ENV],
): string | null {
  const secret = value?.trim() ?? '';
  return secret.length >= MIN_GATEWAY_SIGN_IN_SECRET_LENGTH ? secret : null;
}

/**
 * The key codes and access tokens are signed with. Derived from LibreChat's own secret rather
 * than the client secret, so holding the client secret is not enough to mint a user.
 */
export function deriveGatewaySigningKey(jwtSecret: string | undefined): string | null {
  if (!jwtSecret) {
    return null;
  }
  return createHmac('sha256', jwtSecret).update('tars-llm-sign-in').digest('hex');
}

/** Constant-time string comparison. */
export function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

const userInfoOf = (user: GatewaySignInUser): GatewayUserInfo => {
  if (!user.tarsId) {
    throw new Error('Signing in to TARS-LLM needs a pwc_tars-linked user');
  }
  return {
    sub: String(user.tarsId),
    preferred_username: user.username || String(user.tarsId),
    ...(user.name ? { name: user.name } : {}),
    ...(user.email ? { email: user.email } : {}),
  };
};

const profileClaims = ({ sub: _sub, ...profile }: GatewayUserInfo) => profile;

/** Signs the one-time code the browser carries back to LiteLLM. */
export function signAuthorizationCode(
  user: GatewaySignInUser,
  binding: GatewayCodeBinding,
  signingKey: string,
): string {
  const info = userInfoOf(user);
  const claims: CodeClaims = {
    ...profileClaims(info),
    cid: binding.clientId,
    uri: binding.redirectUri,
    ...(binding.codeChallenge ? { pkce: binding.codeChallenge } : {}),
  };
  return jwt.sign(claims, signingKey, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: CODE_AUDIENCE,
    subject: info.sub,
    jwtid: randomUUID(),
    expiresIn: CODE_TTL_SECONDS,
  });
}

const s256 = (verifier: string): string =>
  createHash('sha256').update(verifier).digest('base64url');

const verify = (token: string, signingKey: string, audience: string): jwt.JwtPayload | null => {
  try {
    const payload = jwt.verify(token, signingKey, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience,
    });
    return typeof payload === 'string' ? null : payload;
  } catch {
    return null;
  }
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

const userInfoFrom = (payload: jwt.JwtPayload): GatewayUserInfo | null => {
  const sub = text(payload.sub);
  if (!sub) {
    return null;
  }
  const name = text(payload.name);
  const email = text(payload.email);
  return {
    sub,
    preferred_username: text(payload.preferred_username) ?? sub,
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
  };
};

/**
 * Reads a code LiteLLM presents: null unless it was issued here, to this client, for this
 * redirect address, is unexpired, and (when it was issued with a PKCE challenge) comes with the
 * matching verifier. Whether it was already used is the caller's to check, by `jti`.
 */
export function redeemAuthorizationCode(
  code: string,
  expected: { clientId: string; redirectUri: string; codeVerifier?: string },
  signingKey: string,
): RedeemedCode | null {
  const payload = verify(code, signingKey, CODE_AUDIENCE);
  if (!payload || payload.cid !== expected.clientId || payload.uri !== expected.redirectUri) {
    return null;
  }
  const challenge = text(payload.pkce);
  if (challenge && (!expected.codeVerifier || s256(expected.codeVerifier) !== challenge)) {
    return null;
  }
  const user = userInfoFrom(payload);
  const jti = text(payload.jti);
  if (!user || !jti || typeof payload.exp !== 'number') {
    return null;
  }
  return { user, jti, expiresAt: payload.exp };
}

/** Signs the bearer LiteLLM reads the user with. */
export function signAccessToken(user: GatewayUserInfo, signingKey: string): string {
  return jwt.sign(profileClaims(user), signingKey, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: ACCESS_AUDIENCE,
    subject: user.sub,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

/** The user an access token stands for; null for anything not issued here or expired. */
export function readAccessToken(token: string, signingKey: string): GatewayUserInfo | null {
  const payload = verify(token, signingKey, ACCESS_AUDIENCE);
  return payload ? userInfoFrom(payload) : null;
}
