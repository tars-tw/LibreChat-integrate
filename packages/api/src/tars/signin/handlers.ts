import { logger } from '@librechat/data-schemas';
import { TARS_LITELLM_SIGN_IN_CLIENT_ID } from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { GatewaySignInUser } from './grant';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  resolveGatewaySignInSecret,
  deriveGatewaySigningKey,
  redeemAuthorizationCode,
  signAuthorizationCode,
  signAccessToken,
  readAccessToken,
  sameSecret,
} from './grant';

/** The one client codes are issued to. */
export interface GatewaySignInClient {
  clientId: string;
  redirectUri: string;
}

export interface GatewaySignInDeps {
  /** LiteLLM's client secret; null turns the feature off. */
  readSecret: () => string | null;
  readSigningKey: () => string | null;
  /** Marks a code used; false when it already was. Only has to remember it until `expiresAt`. */
  claimCode: (jti: string, expiresAt: number) => boolean;
}

type Handler = (req: Request, res: Response) => Promise<void>;

/** `tars.litellm` as a request carries it: librechat.yaml as written, schema defaults not applied. */
export interface GatewaySignInConfig {
  adminUrl?: string;
  signIn?: { clientId?: string; redirectUri?: string };
}

type ConfiguredRequest = Request & {
  config?: { config?: { tars?: { litellm?: GatewaySignInConfig } } };
  user?: GatewaySignInUser;
};

/** Remembers used codes for as long as they could still be redeemed. */
export function createCodeLedger(now: () => number = () => Date.now() / 1000) {
  const used = new Map<string, number>();
  return (jti: string, expiresAt: number): boolean => {
    const current = now();
    for (const [id, expiry] of used) {
      if (expiry <= current) {
        used.delete(id);
      }
    }
    if (used.has(jti)) {
      return false;
    }
    used.set(jti, expiresAt);
    return true;
  };
}

const defaultDeps: GatewaySignInDeps = {
  readSecret: () => resolveGatewaySignInSecret(),
  readSigningKey: () => deriveGatewaySigningKey(process.env.JWT_SECRET),
  claimCode: createCodeLedger(),
};

/**
 * The client from `tars.litellm` (librechat.yaml): the callback is `signIn.redirectUri`, else
 * `/sso/callback` on `adminUrl`'s origin. Null while neither names where LiteLLM is.
 */
export function resolveGatewaySignInClient(
  config: GatewaySignInConfig | undefined,
): GatewaySignInClient | null {
  const clientId = config?.signIn?.clientId || TARS_LITELLM_SIGN_IN_CLIENT_ID;
  if (config?.signIn?.redirectUri) {
    return { clientId, redirectUri: config.signIn.redirectUri };
  }
  if (!config?.adminUrl) {
    return null;
  }
  return { clientId, redirectUri: `${new URL(config.adminUrl).origin}/sso/callback` };
}

interface Setup {
  secret: string;
  signingKey: string;
  client: GatewaySignInClient;
}

function readSetup(req: Request, deps: GatewaySignInDeps): Setup | null {
  const secret = deps.readSecret();
  const signingKey = deps.readSigningKey();
  const config = (req as ConfiguredRequest).config?.config?.tars?.litellm;
  const client = resolveGatewaySignInClient(config);
  return secret && signingKey && client ? { secret, signingKey, client } : null;
}

const field = (source: unknown, name: string): string | undefined => {
  const value = (source as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value ? value : undefined;
};

/**
 * `POST /api/tars/litellm/authorize` (behind `requireJwtAuth`): the authorization step of
 * LiteLLM's sign-in, asked by the sign-in page on behalf of whoever is signed in to LibreChat.
 * Answers `{ redirect }`: LiteLLM's callback with a one-time code and the `state` it sent.
 * A code only ever goes to the configured callback, whatever address the request names.
 */
export function createGatewayAuthorizeHandler(overrides: Partial<GatewaySignInDeps> = {}): Handler {
  const deps = { ...defaultDeps, ...overrides };
  return async (req, res) => {
    const setup = readSetup(req, deps);
    if (!setup) {
      res.status(503).json({ error: 'TARS-LLM sign-in is not configured' });
      return;
    }
    const user: GatewaySignInUser = (req as ConfiguredRequest).user ?? {};
    if (!user.tarsId) {
      res.status(403).json({ error: 'TARS-LLM needs a pwc_tars account' });
      return;
    }
    const { client, signingKey } = setup;
    const responseType = field(req.body, 'response_type') ?? 'code';
    const challengeMethod = field(req.body, 'code_challenge_method');
    const codeChallenge = field(req.body, 'code_challenge');
    if (
      field(req.body, 'client_id') !== client.clientId ||
      field(req.body, 'redirect_uri') !== client.redirectUri ||
      responseType !== 'code' ||
      (codeChallenge !== undefined && challengeMethod !== 'S256')
    ) {
      res.status(400).json({ error: 'Unknown client, redirect address or response type' });
      return;
    }
    const code = signAuthorizationCode(
      user,
      { clientId: client.clientId, redirectUri: client.redirectUri, codeChallenge },
      signingKey,
    );
    const redirect = new URL(client.redirectUri);
    redirect.searchParams.set('code', code);
    const state = field(req.body, 'state');
    if (state) {
      redirect.searchParams.set('state', state);
    }
    logger.info(`[tars-llm sign-in] code issued for tarsId=${user.tarsId}`);
    res.json({ redirect: redirect.toString() });
  };
}

/** Client credentials from HTTP Basic, else from the form body. */
function clientCredentials(req: Request): { id?: string; secret?: string } {
  const header = req.headers.authorization ?? '';
  if (header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const split = decoded.indexOf(':');
    if (split > 0) {
      return {
        id: decodeURIComponent(decoded.slice(0, split)),
        secret: decodeURIComponent(decoded.slice(split + 1)),
      };
    }
  }
  return { id: field(req.body, 'client_id'), secret: field(req.body, 'client_secret') };
}

const tokenError = (res: Response, status: number, error: string): void => {
  res.set('Cache-Control', 'no-store').status(status).json({ error });
};

/**
 * `POST /api/tars/litellm/token`: LiteLLM trades the code for an access token. Authenticated by
 * the client secret, not a LibreChat session; a code is good once.
 */
export function createGatewayTokenHandler(overrides: Partial<GatewaySignInDeps> = {}): Handler {
  const deps = { ...defaultDeps, ...overrides };
  return async (req, res) => {
    const setup = readSetup(req, deps);
    if (!setup) {
      tokenError(res, 503, 'temporarily_unavailable');
      return;
    }
    const { client, secret, signingKey } = setup;
    const given = clientCredentials(req);
    if (given.id !== client.clientId || !given.secret || !sameSecret(given.secret, secret)) {
      tokenError(res, 401, 'invalid_client');
      return;
    }
    if (field(req.body, 'grant_type') !== 'authorization_code') {
      tokenError(res, 400, 'unsupported_grant_type');
      return;
    }
    const redeemed = redeemAuthorizationCode(
      field(req.body, 'code') ?? '',
      {
        clientId: client.clientId,
        redirectUri: field(req.body, 'redirect_uri') ?? client.redirectUri,
        codeVerifier: field(req.body, 'code_verifier'),
      },
      signingKey,
    );
    if (!redeemed || !deps.claimCode(redeemed.jti, redeemed.expiresAt)) {
      tokenError(res, 400, 'invalid_grant');
      return;
    }
    logger.info(`[tars-llm sign-in] code redeemed for tarsId=${redeemed.user.sub}`);
    res.set('Cache-Control', 'no-store').json({
      access_token: signAccessToken(redeemed.user, signingKey),
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
    });
  };
}

/** `GET /api/tars/litellm/userinfo`: who an access token stands for. */
export function createGatewayUserInfoHandler(overrides: Partial<GatewaySignInDeps> = {}): Handler {
  const deps = { ...defaultDeps, ...overrides };
  return async (req, res) => {
    const signingKey = deps.readSecret() ? deps.readSigningKey() : null;
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const user = signingKey && token ? readAccessToken(token, signingKey) : null;
    if (!user) {
      res.set('WWW-Authenticate', 'Bearer error="invalid_token"').status(401).json({
        error: 'invalid_token',
      });
      return;
    }
    res.set('Cache-Control', 'no-store').json(user);
  };
}
