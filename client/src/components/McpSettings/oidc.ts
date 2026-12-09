import type { TTarsMcpServer, TTarsMcpUserServer } from 'librechat-data-provider';

/**
 * An OIDC server the app connects to itself (external). TARS lists none of its tools: they come
 * from each user's sign-in and are opened here. An OIDC OpenAPI or custom API server is not one:
 * TARS still lists and runs its tools, on the sign-in it holds for each user.
 */
export function isDirectOidcServer(server?: TTarsMcpServer | null): boolean {
  const auth = server?.connection_config?.auth as { type?: string } | undefined;
  return server?.type === 'external' && auth?.type === 'oidc';
}

export function isDirectOidcUserServer(
  server: Pick<TTarsMcpUserServer, 'type' | 'auth_type'>,
): boolean {
  return server.type === 'external' && server.auth_type === 'oidc';
}

/**
 * A server pwc_tars runs on each user's own OAuth sign-in (an OIDC OpenAPI or custom API server):
 * the user links an account once, through pwc_tars, before its tools work.
 */
export function isTarsOAuthUserServer(
  server: Pick<TTarsMcpUserServer, 'type' | 'auth_type'>,
): boolean {
  return server.type !== 'external' && server.auth_type === 'oidc';
}
