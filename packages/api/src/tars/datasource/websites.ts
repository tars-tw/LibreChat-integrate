import type {
  TarsWebsiteList,
  TarsWebsiteSource,
  TarsWebsiteUpdate,
  TarsWebsiteCreateInput,
} from '~/tars/websites';
import type { TarsSourceGrants, TarsSourceKind, TarsSourceScope } from './scope';
import type { TarsDatasetWebsite } from '~/tars/datasets';
import type { TarsAccessUser } from '~/auth/tars';
import {
  narrowTarsSources,
  scopeTarsSourceWrite,
  scopeTarsSourceDelete,
  resolveTarsSourceScope,
  TARS_SOURCE_GRANT_REFUSED,
} from './scope';
import {
  fetchTarsWebsite,
  fetchTarsWebsites,
  createTarsWebsite,
  deleteTarsWebsite,
  updateTarsWebsite,
} from '~/tars/websites';
import { TarsRequestError } from '~/tars/client';

/** A website as the 外部網站 page receives it. */
export interface TarsScopedWebsite extends TarsWebsiteSource {
  hidden_km_count?: number;
}

export interface TarsScopedWebsiteList extends TarsWebsiteList {
  websites: TarsScopedWebsite[];
}

const websiteKind: TarsSourceKind<TarsWebsiteSource> = {
  load: (id) => fetchTarsWebsite(id),
  grantsOf: (row) => row.knowledge_base_ids ?? [],
};

/**
 * pwc_tars lists a website's knowledge-base names beside its ids, but skips the name of
 * one it cannot find, so the two line up only when they are the same length. Otherwise a
 * name comes from the import targets (enabled knowledge bases), else the id stands in.
 */
const namesOf = (
  row: TarsWebsiteSource,
  targets: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> => {
  const ids = row.knowledge_base_ids ?? [];
  const names = row.knowledge_base_names ?? [];
  return ids.length === names.length ? new Map(ids.map((id, i) => [id, names[i]])) : targets;
};

const narrowWebsite = (
  scope: TarsSourceScope,
  row: TarsWebsiteSource,
  grants: TarsSourceGrants,
  targets: ReadonlyMap<string, string>,
): TarsScopedWebsite => {
  if (scope.all) {
    return row;
  }
  const names = namesOf(row, targets);
  return {
    ...row,
    knowledge_base_ids: grants.visible,
    knowledge_base_names: grants.visible.map((id) => names.get(id) ?? id),
    hidden_km_count: grants.hidden.length,
  };
};

export async function listScopedTarsWebsites(
  user: TarsAccessUser | null | undefined,
): Promise<TarsScopedWebsiteList> {
  const [scope, list] = await Promise.all([resolveTarsSourceScope(user), fetchTarsWebsites()]);
  if (scope.all) {
    return list;
  }
  const targets = new Map(list.knowledgeBases.map((kb) => [kb.id, kb.name]));
  return {
    websites: narrowTarsSources(scope, list.websites, websiteKind.grantsOf, (row, grants) =>
      narrowWebsite(scope, row, grants, targets),
    ),
    knowledgeBases: list.knowledgeBases.filter((kb) => scope.knowledgeBaseIds.has(kb.id)),
  };
}

/** Importing into a knowledge base needs it in scope; an unbound website needs nothing. */
export async function createScopedTarsWebsite(
  user: TarsAccessUser | null | undefined,
  input: TarsWebsiteCreateInput,
): Promise<TarsDatasetWebsite | null> {
  const knowledgeBaseId = input.knowledgeBaseId ?? '';
  const { scope } = await scopeTarsSourceWrite(
    user,
    websiteKind,
    null,
    knowledgeBaseId !== '' ? [knowledgeBaseId] : [],
  );
  return createTarsWebsite(scope.tarsId, input);
}

export async function updateScopedTarsWebsite(
  user: TarsAccessUser | null | undefined,
  websiteId: string,
  data: TarsWebsiteUpdate,
): Promise<{ website: TarsDatasetWebsite | null; kbIdsToImport: string[] }> {
  const { scope, grants } = await scopeTarsSourceWrite(
    user,
    websiteKind,
    websiteId,
    data.knowledgeBaseIds,
  );
  return updateTarsWebsite(scope.tarsId, websiteId, { ...data, knowledgeBaseIds: grants });
}

/**
 * Deletes a website, or with `knowledgeBaseId` its relation to that knowledge base (the
 * last relation takes the website with it). Either way every grant it holds must be
 * the viewer's to see, and a named knowledge base must be one they manage.
 */
export async function deleteScopedTarsWebsite(
  user: TarsAccessUser | null | undefined,
  websiteId: string,
  knowledgeBaseId: string | null,
): Promise<void> {
  const scope = await scopeTarsSourceDelete(user, websiteKind, websiteId);
  if (!scope.all && knowledgeBaseId != null && !scope.knowledgeBaseIds.has(knowledgeBaseId)) {
    throw new TarsRequestError(403, 'datasource-scope', TARS_SOURCE_GRANT_REFUSED);
  }
  await deleteTarsWebsite(scope.tarsId, websiteId, knowledgeBaseId);
}
