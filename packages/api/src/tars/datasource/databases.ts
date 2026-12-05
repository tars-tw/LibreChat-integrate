import type {
  TarsUploadedFile,
  TarsDatabaseInput,
  TarsSqliteUploadInput,
  TarsDatabaseConnectionTest,
} from '~/tars/databases';
import type { TarsSourceGrants, TarsSourceKind, TarsSourceScope } from './scope';
import type { TarsDatasetDatabase } from '~/tars/datasets';
import type { TarsAccessUser } from '~/auth/tars';
import {
  fetchTarsDatabase,
  fetchTarsDatabases,
  createTarsDatabase,
  deleteTarsDatabase,
  updateTarsDatabase,
  uploadTarsSqliteDatabase,
  testTarsDatabaseConnection,
} from '~/tars/databases';
import {
  narrowTarsSources,
  tarsSourceScopeIds,
  scopeTarsSourceWrite,
  scopeTarsSourceDelete,
  splitTarsSourceGrants,
  resolveTarsSourceScope,
  assertTarsSourceReadable,
} from './scope';

/** A connection as the 應用資料庫 page receives it. */
export interface TarsScopedDatabase extends TarsDatasetDatabase {
  hidden_km_count?: number;
}

export interface TarsScopedDatabaseList {
  databases: TarsScopedDatabase[];
  knowledgeBaseScope?: string[];
}

const databaseKind: TarsSourceKind<TarsDatasetDatabase> = {
  load: (id) => fetchTarsDatabase(id),
  grantsOf: (row) => row.allowed_km_ids ?? [],
};

const narrowDatabase = (
  scope: TarsSourceScope,
  row: TarsDatasetDatabase,
  grants: TarsSourceGrants = splitTarsSourceGrants(scope, databaseKind.grantsOf(row)),
): TarsScopedDatabase =>
  scope.all
    ? row
    : { ...row, allowed_km_ids: grants.visible, hidden_km_count: grants.hidden.length };

const narrowSaved = (
  scope: TarsSourceScope,
  row: TarsDatasetDatabase | null,
): TarsScopedDatabase | null => (row != null ? narrowDatabase(scope, row) : null);

export async function listScopedTarsDatabases(
  user: TarsAccessUser | null | undefined,
): Promise<TarsScopedDatabaseList> {
  const [scope, rows] = await Promise.all([resolveTarsSourceScope(user), fetchTarsDatabases()]);
  const databases = narrowTarsSources(scope, rows, databaseKind.grantsOf, (row, grants) =>
    narrowDatabase(scope, row, grants),
  );
  const knowledgeBaseScope = tarsSourceScopeIds(scope);
  return knowledgeBaseScope != null ? { databases, knowledgeBaseScope } : { databases };
}

export async function createScopedTarsDatabase(
  user: TarsAccessUser | null | undefined,
  input: TarsDatabaseInput,
): Promise<TarsScopedDatabase | null> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    databaseKind,
    null,
    input.allowedKmIds ?? [],
  );
  const saved = await createTarsDatabase(scope.tarsId, { ...input, allowedKmIds: grants });
  return narrowSaved(scope, saved);
}

export async function uploadScopedTarsSqliteDatabase(
  user: TarsAccessUser | null | undefined,
  input: TarsSqliteUploadInput,
  file: TarsUploadedFile,
): Promise<TarsScopedDatabase | null> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    databaseKind,
    null,
    input.allowedKmIds ?? [],
  );
  const saved = await uploadTarsSqliteDatabase(
    scope.tarsId,
    { ...input, allowedKmIds: grants },
    file,
  );
  return narrowSaved(scope, saved);
}

export async function updateScopedTarsDatabase(
  user: TarsAccessUser | null | undefined,
  databaseId: string,
  input: TarsDatabaseInput,
): Promise<TarsScopedDatabase | null> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    databaseKind,
    databaseId,
    input.allowedKmIds ?? [],
  );
  const saved = await updateTarsDatabase(scope.tarsId, databaseId, {
    ...input,
    allowedKmIds: grants,
  });
  return narrowSaved(scope, saved);
}

export async function deleteScopedTarsDatabase(
  user: TarsAccessUser | null | undefined,
  databaseId: string,
): Promise<void> {
  const scope = await scopeTarsSourceDelete(user, databaseKind, databaseId);
  await deleteTarsDatabase(scope.tarsId, databaseId);
}

/** A new connection is tested as typed; a stored one only by someone who can see it. */
export async function testScopedTarsDatabaseConnection(
  user: TarsAccessUser | null | undefined,
  input: TarsDatabaseInput & { databaseId?: string },
): Promise<TarsDatabaseConnectionTest> {
  if (input.databaseId != null && input.databaseId !== '') {
    await assertTarsSourceReadable(user, databaseKind, input.databaseId);
  }
  return testTarsDatabaseConnection(input);
}
