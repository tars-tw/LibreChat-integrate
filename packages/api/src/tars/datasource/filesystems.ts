import type { TTarsFileSystemConnectionTest } from 'librechat-data-provider';
import type { TarsSourceGrants, TarsSourceKind, TarsSourceScope } from './scope';
import type { TarsFileSystemInput } from '~/tars/filesystems';
import type { TarsFileSystemSource } from '~/tars/datasets';
import type { TarsAccessUser } from '~/auth/tars';
import {
  narrowTarsSources,
  tarsSourceScopeIds,
  scopeTarsSourceWrite,
  scopeTarsSourceDelete,
  splitTarsSourceGrants,
  resolveTarsSourceScope,
  assertTarsSourceReadable,
} from './scope';
import {
  fetchTarsFileSystem,
  fetchTarsFileSystems,
  createTarsFileSystem,
  deleteTarsFileSystem,
  updateTarsFileSystem,
  testTarsFileSystemConnection,
} from '~/tars/filesystems';

/** A document group as the 文檔群組 page receives it. */
export interface TarsScopedFileSystem extends TarsFileSystemSource {
  hidden_km_count?: number;
}

export interface TarsScopedFileSystemList {
  fileSystems: TarsScopedFileSystem[];
  knowledgeBaseScope?: string[];
}

export type TarsScopedFileSystemTest = TarsFileSystemInput & {
  fileSystemId?: string;
  listExports?: boolean;
  oneLevel?: boolean;
};

const fileSystemKind: TarsSourceKind<TarsFileSystemSource> = {
  load: (id) => fetchTarsFileSystem(id),
  grantsOf: (row) => row.allowed_km_ids ?? [],
};

const narrowFileSystem = (
  scope: TarsSourceScope,
  row: TarsFileSystemSource,
  grants: TarsSourceGrants = splitTarsSourceGrants(scope, fileSystemKind.grantsOf(row)),
): TarsScopedFileSystem =>
  scope.all
    ? row
    : { ...row, allowed_km_ids: grants.visible, hidden_km_count: grants.hidden.length };

const narrowSaved = (
  scope: TarsSourceScope,
  row: TarsFileSystemSource | null,
): TarsScopedFileSystem | null => (row != null ? narrowFileSystem(scope, row) : null);

export async function listScopedTarsFileSystems(
  user: TarsAccessUser | null | undefined,
): Promise<TarsScopedFileSystemList> {
  const [scope, rows] = await Promise.all([resolveTarsSourceScope(user), fetchTarsFileSystems()]);
  const fileSystems = narrowTarsSources(scope, rows, fileSystemKind.grantsOf, (row, grants) =>
    narrowFileSystem(scope, row, grants),
  );
  const knowledgeBaseScope = tarsSourceScopeIds(scope);
  return knowledgeBaseScope != null ? { fileSystems, knowledgeBaseScope } : { fileSystems };
}

export async function createScopedTarsFileSystem(
  user: TarsAccessUser | null | undefined,
  input: TarsFileSystemInput,
): Promise<TarsScopedFileSystem | null> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    fileSystemKind,
    null,
    input.allowedKmIds ?? [],
  );
  const saved = await createTarsFileSystem(scope.tarsId, { ...input, allowedKmIds: grants });
  return narrowSaved(scope, saved);
}

export async function updateScopedTarsFileSystem(
  user: TarsAccessUser | null | undefined,
  fileSystemId: string,
  input: TarsFileSystemInput,
): Promise<TarsScopedFileSystem | null> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    fileSystemKind,
    fileSystemId,
    input.allowedKmIds ?? [],
  );
  const saved = await updateTarsFileSystem(scope.tarsId, fileSystemId, {
    ...input,
    allowedKmIds: grants,
  });
  return narrowSaved(scope, saved);
}

export async function deleteScopedTarsFileSystem(
  user: TarsAccessUser | null | undefined,
  fileSystemId: string,
): Promise<void> {
  const scope = await scopeTarsSourceDelete(user, fileSystemKind, fileSystemId);
  await deleteTarsFileSystem(scope.tarsId, fileSystemId);
}

/** A new connection is tested as typed; a stored one only by someone who can see it. */
export async function testScopedTarsFileSystemConnection(
  user: TarsAccessUser | null | undefined,
  input: TarsScopedFileSystemTest,
): Promise<TTarsFileSystemConnectionTest> {
  if (input.fileSystemId != null && input.fileSystemId !== '') {
    await assertTarsSourceReadable(user, fileSystemKind, input.fileSystemId);
  }
  return testTarsFileSystemConnection(input);
}
