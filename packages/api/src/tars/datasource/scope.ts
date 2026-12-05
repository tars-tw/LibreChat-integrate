import type { TarsAccessUser } from '~/auth/tars';
import { fetchTarsManagedKnowledgeBases } from '~/tars/managed';
import { TarsRequestError } from '~/tars/client';
import { isTarsAdminUser } from '~/auth/tars';

const SCOPE_PATH = 'datasource-scope';

export const TARS_SOURCE_UNLINKED = '帳號未連結 TARS，無法使用資料來源';
export const TARS_SOURCE_NOT_FOUND = '找不到這個資料來源，或您沒有權限';
export const TARS_SOURCE_GRANT_REFUSED = '只能授權給您管理的知識庫';
export const TARS_SOURCE_DELETE_REFUSED = '這個資料來源也授權給您沒有管理的知識庫，無法刪除';

/**
 * What a user may see and grant on the data-source pages (應用資料庫, 文檔群組, 外部網站).
 * An admin (`all`) sees every row and grants any knowledge base; anyone else sees the rows
 * granted to a knowledge base they manage or created by them, and grants only the
 * knowledge bases they manage (pwc_tars `managed_knowledge_bases`: enabled ones only).
 */
export interface TarsSourceScope {
  all: boolean;
  tarsId: string;
  knowledgeBaseIds: ReadonlySet<string>;
}

/** A row's grants split by the scope: the ones it may show, and the ones it withholds. */
export interface TarsSourceGrants {
  visible: string[];
  hidden: string[];
}

/** Throws 403 for an unlinked account, and whatever pwc_tars throws when it cannot say. */
export async function resolveTarsSourceScope(
  user: TarsAccessUser | null | undefined,
): Promise<TarsSourceScope> {
  const tarsId = user?.tarsId;
  if (!tarsId) {
    throw new TarsRequestError(403, SCOPE_PATH, TARS_SOURCE_UNLINKED);
  }
  if (isTarsAdminUser(user)) {
    return { all: true, tarsId, knowledgeBaseIds: new Set() };
  }
  const managed = await fetchTarsManagedKnowledgeBases(tarsId);
  return { all: managed.all, tarsId, knowledgeBaseIds: managed.ids };
}

export function splitTarsSourceGrants(
  scope: TarsSourceScope,
  knowledgeBaseIds: readonly string[],
): TarsSourceGrants {
  if (scope.all) {
    return { visible: [...knowledgeBaseIds], hidden: [] };
  }
  const visible: string[] = [];
  const hidden: string[] = [];
  for (const id of knowledgeBaseIds) {
    (scope.knowledgeBaseIds.has(id) ? visible : hidden).push(id);
  }
  return { visible, hidden };
}

export function canSeeTarsSource(
  scope: TarsSourceScope,
  createdBy: string | null | undefined,
  knowledgeBaseIds: readonly string[],
): boolean {
  return (
    scope.all ||
    (createdBy != null && createdBy === scope.tarsId) ||
    knowledgeBaseIds.some((id) => scope.knowledgeBaseIds.has(id))
  );
}

/**
 * A stored row the scope may act on, read only for a viewer who is not an admin (an
 * admin needs no read, so `null` comes back). A missing row and one out of sight are
 * the same 404, so the answer does not reveal that a hidden row exists.
 */
export async function loadTarsSourceInScope<Row extends { created_by?: string | null }>(
  scope: TarsSourceScope,
  load: () => Promise<Row | null>,
  grantsOf: (row: Row) => readonly string[],
): Promise<Row | null> {
  if (scope.all) {
    return null;
  }
  const row = await load();
  if (row == null || !canSeeTarsSource(scope, row.created_by, grantsOf(row))) {
    throw new TarsRequestError(404, SCOPE_PATH, TARS_SOURCE_NOT_FOUND);
  }
  return row;
}

/**
 * The grants to save: what was asked, plus every stored grant the viewer cannot see,
 * which they can neither remove nor reveal. Asking for a knowledge base outside the
 * scope that the row does not already hold is refused with 403.
 */
export function mergeTarsSourceGrants(
  scope: TarsSourceScope,
  stored: readonly string[],
  requested: readonly string[],
): string[] {
  if (scope.all) {
    return [...requested];
  }
  const held = new Set(stored);
  if (requested.some((id) => !scope.knowledgeBaseIds.has(id) && !held.has(id))) {
    throw new TarsRequestError(403, SCOPE_PATH, TARS_SOURCE_GRANT_REFUSED);
  }
  return [...new Set([...requested, ...splitTarsSourceGrants(scope, stored).hidden])];
}

/** A viewer who is not an admin deletes a row only when every grant it holds is theirs to see. */
export function assertTarsSourceDeletable(
  scope: TarsSourceScope,
  knowledgeBaseIds: readonly string[],
): void {
  if (splitTarsSourceGrants(scope, knowledgeBaseIds).hidden.length > 0) {
    throw new TarsRequestError(403, SCOPE_PATH, TARS_SOURCE_DELETE_REFUSED);
  }
}

/** The knowledge bases a list hands the client to grant; absent for an admin. */
export const tarsSourceScopeIds = (scope: TarsSourceScope): string[] | undefined =>
  scope.all ? undefined : [...scope.knowledgeBaseIds];

/** How a data-source kind reads one stored row and the knowledge bases it is granted to. */
export interface TarsSourceKind<Row extends { created_by?: string | null }> {
  load: (id: string) => Promise<Row | null>;
  grantsOf: (row: Row) => readonly string[];
}

/**
 * The scope and the grants to save for a create (`id` null) or an edit, after checking
 * the viewer may touch the row; see {@link mergeTarsSourceGrants}.
 */
export async function scopeTarsSourceWrite<Row extends { created_by?: string | null }>(
  user: TarsAccessUser | null | undefined,
  kind: TarsSourceKind<Row>,
  id: string | null,
  requested: readonly string[],
): Promise<{ scope: TarsSourceScope; grants: string[] }> {
  const scope = await resolveTarsSourceScope(user);
  const stored =
    id != null ? await loadTarsSourceInScope(scope, () => kind.load(id), kind.grantsOf) : null;
  const grants = mergeTarsSourceGrants(
    scope,
    stored != null ? kind.grantsOf(stored) : [],
    requested,
  );
  return { scope, grants };
}

/** The scope for deleting a row the viewer can see and whose every grant is theirs to see. */
export async function scopeTarsSourceDelete<Row extends { created_by?: string | null }>(
  user: TarsAccessUser | null | undefined,
  kind: TarsSourceKind<Row>,
  id: string,
): Promise<TarsSourceScope> {
  const scope = await resolveTarsSourceScope(user);
  const stored = await loadTarsSourceInScope(scope, () => kind.load(id), kind.grantsOf);
  if (stored != null) {
    assertTarsSourceDeletable(scope, kind.grantsOf(stored));
  }
  return scope;
}

/** Refuses a row the viewer cannot see, e.g. before a connection test reuses its stored password. */
export async function assertTarsSourceReadable<Row extends { created_by?: string | null }>(
  user: TarsAccessUser | null | undefined,
  kind: TarsSourceKind<Row>,
  id: string,
): Promise<void> {
  const scope = await resolveTarsSourceScope(user);
  await loadTarsSourceInScope(scope, () => kind.load(id), kind.grantsOf);
}

/** A list narrowed to what the viewer may see, in one pass. */
export function narrowTarsSources<Row extends { created_by?: string | null }, Out>(
  scope: TarsSourceScope,
  rows: readonly Row[],
  grantsOf: (row: Row) => readonly string[],
  narrow: (row: Row, grants: TarsSourceGrants) => Out,
): Out[] {
  return rows.flatMap((row) => {
    const grants = grantsOf(row);
    return canSeeTarsSource(scope, row.created_by, grants)
      ? [narrow(row, splitTarsSourceGrants(scope, grants))]
      : [];
  });
}
