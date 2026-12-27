import express from 'express';
import request from 'supertest';
import { createHash } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { GatewaySignInDeps } from './handlers';
import {
  createGatewayAuthorizeHandler,
  createGatewayUserInfoHandler,
  resolveGatewaySignInClient,
  createGatewayTokenHandler,
  createCodeLedger,
} from './handlers';
import { deriveGatewaySigningKey, resolveGatewaySignInSecret } from './grant';

const SECRET = 'tars-llm-sign-in-test-secret-0123456789abcdef';
const CLIENT_ID = 'tars-llm';
const CALLBACK = 'http://litellm.test:4000/sso/callback';
const USER = { tarsId: 'u-7', username: 'chris', name: 'Chris', email: 'chris@example.com' };

type TestUser = Partial<typeof USER>;

function appFor(user: TestUser | undefined, overrides: Partial<GatewaySignInDeps> = {}) {
  const deps: GatewaySignInDeps = {
    readSecret: () => SECRET,
    readSigningKey: () => deriveGatewaySigningKey('librechat-jwt-secret'),
    claimCode: createCodeLedger(),
    ...overrides,
  };
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use((req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, {
      user,
      config: {
        config: { tars: { litellm: { signIn: { clientId: CLIENT_ID, redirectUri: CALLBACK } } } },
      },
    });
    next();
  });
  app.post('/authorize', createGatewayAuthorizeHandler(deps));
  app.post('/token', createGatewayTokenHandler(deps));
  app.get('/userinfo', createGatewayUserInfoHandler(deps));
  return app;
}

const authorize = (app: express.Express, body: object = {}) =>
  request(app)
    .post('/authorize')
    .send({
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      response_type: 'code',
      state: 's-1',
      ...body,
    });

const codeFrom = (redirect: string): string => new URL(redirect).searchParams.get('code') ?? '';

const exchange = (app: express.Express, code: string, form: Record<string, string> = {}) =>
  request(app)
    .post('/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: CALLBACK,
      client_id: CLIENT_ID,
      client_secret: SECRET,
      ...form,
    });

describe('TARS-LLM sign-in', () => {
  it('signs a LibreChat user in to LiteLLM as their pwc_tars id', async () => {
    const app = appFor(USER);

    const authorized = await authorize(app);
    expect(authorized.status).toBe(200);
    const redirect = new URL(authorized.body.redirect);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CALLBACK);
    expect(redirect.searchParams.get('state')).toBe('s-1');

    const token = await exchange(app, codeFrom(authorized.body.redirect));
    expect(token.status).toBe(200);
    expect(token.body.token_type).toBe('Bearer');

    const info = await request(app)
      .get('/userinfo')
      .set('Authorization', `Bearer ${token.body.access_token}`);
    expect(info.status).toBe(200);
    expect(info.body).toEqual({
      sub: 'u-7',
      preferred_username: 'chris',
      name: 'Chris',
      email: 'chris@example.com',
    });
  });

  it('takes the client secret as HTTP Basic too', async () => {
    const app = appFor(USER);
    const code = codeFrom((await authorize(app)).body.redirect);
    const token = await request(app)
      .post('/token')
      .auth(CLIENT_ID, SECRET)
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK });
    expect(token.status).toBe(200);
  });

  it('lets a code through once', async () => {
    const app = appFor(USER);
    const code = codeFrom((await authorize(app)).body.redirect);
    expect((await exchange(app, code)).status).toBe(200);
    const again = await exchange(app, code);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('invalid_grant');
  });

  it('refuses a token request without the client secret', async () => {
    const app = appFor(USER);
    const code = codeFrom((await authorize(app)).body.redirect);
    const wrong = await exchange(app, code, { client_secret: 'x'.repeat(40) });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('invalid_client');
    expect((await exchange(app, code)).status).toBe(200);
  });

  it('never sends a code to another address or client', async () => {
    const app = appFor(USER);
    const elsewhere = await authorize(app, { redirect_uri: 'http://evil.test/sso/callback' });
    expect(elsewhere.status).toBe(400);
    expect(elsewhere.body.redirect).toBeUndefined();
    expect((await authorize(app, { client_id: 'other' })).status).toBe(400);
  });

  it('refuses a code presented with a different redirect address', async () => {
    const app = appFor(USER);
    const code = codeFrom((await authorize(app)).body.redirect);
    const token = await exchange(app, code, { redirect_uri: 'http://evil.test/sso/callback' });
    expect(token.status).toBe(400);
  });

  it('holds a code issued with a PKCE challenge to its verifier', async () => {
    const app = appFor(USER);
    const verifier = 'v'.repeat(64);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const issue = () =>
      authorize(app, { code_challenge: challenge, code_challenge_method: 'S256' }).then((r) =>
        codeFrom(r.body.redirect),
      );

    expect((await exchange(app, await issue())).status).toBe(400);
    expect((await exchange(app, await issue(), { code_verifier: 'w'.repeat(64) })).status).toBe(
      400,
    );
    expect((await exchange(app, await issue(), { code_verifier: verifier })).status).toBe(200);
    expect((await authorize(app, { code_challenge: challenge })).status).toBe(400);
  });

  it('refuses an account that is not linked to pwc_tars', async () => {
    const res = await authorize(appFor({ username: 'local' }));
    expect(res.status).toBe(403);
  });

  it('is off while the client secret is unset', async () => {
    const app = appFor(USER, { readSecret: () => null });
    expect((await authorize(app)).status).toBe(503);
    expect((await exchange(app, 'anything')).status).toBe(503);
  });

  it('does not read a code as an access token', async () => {
    const app = appFor(USER);
    const code = codeFrom((await authorize(app)).body.redirect);
    const info = await request(app).get('/userinfo').set('Authorization', `Bearer ${code}`);
    expect(info.status).toBe(401);
    expect((await request(app).get('/userinfo')).status).toBe(401);
  });

  it('cannot be signed in with the client secret alone', async () => {
    const forged = appFor(USER, { readSigningKey: () => SECRET });
    const code = codeFrom((await authorize(forged)).body.redirect);
    expect((await exchange(appFor(USER), code)).status).toBe(400);
  });
});

describe('resolveGatewaySignInClient', () => {
  it('uses the default client when the config carries no sign-in block', () => {
    expect(resolveGatewaySignInClient({ adminUrl: 'http://localhost:4000/ui' })).toEqual({
      clientId: 'tars-llm',
      redirectUri: 'http://localhost:4000/sso/callback',
    });
  });

  it('uses the configured callback, else /sso/callback on the Admin UI origin', () => {
    expect(
      resolveGatewaySignInClient({
        adminUrl: 'https://llm.example.com/ui',
        signIn: { clientId: 'a' },
      }),
    ).toEqual({ clientId: 'a', redirectUri: 'https://llm.example.com/sso/callback' });
    expect(
      resolveGatewaySignInClient({
        adminUrl: 'https://llm.example.com/ui',
        signIn: { clientId: 'a', redirectUri: 'https://gw.example.com/llm/sso/callback' },
      }),
    ).toEqual({ clientId: 'a', redirectUri: 'https://gw.example.com/llm/sso/callback' });
    expect(resolveGatewaySignInClient({ signIn: { clientId: 'a' } })).toBeNull();
  });
});

describe('resolveGatewaySignInSecret', () => {
  it('treats a short secret as unset', () => {
    expect(resolveGatewaySignInSecret('short')).toBeNull();
    expect(resolveGatewaySignInSecret(` ${SECRET} `)).toBe(SECRET);
  });
});

describe('createCodeLedger', () => {
  it('forgets a code once it could no longer be redeemed', () => {
    let now = 100;
    const claim = createCodeLedger(() => now);
    expect(claim('a', 160)).toBe(true);
    expect(claim('a', 160)).toBe(false);
    now = 161;
    expect(claim('b', 221)).toBe(true);
    expect(claim('a', 221)).toBe(true);
  });
});
