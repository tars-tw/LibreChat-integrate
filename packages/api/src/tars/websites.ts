import { logger } from '@librechat/data-schemas';
import type { TTarsWebsiteAuthor } from 'librechat-data-provider';
import type { TarsDatasetWebsite, TarsWebsiteImportInput } from './datasets';
import type { TarsAccount } from './users';
import { deleteTarsWebsiteDataset, importTarsWebsiteDataset } from './datasets';
import { fetchTarsUsers } from './users';
import { tarsFetch } from './client';

/**
 * A row of the 外部網站 master list.
 *
 * pwc_tars returns every knowledge base the website is bound to. Importing the
 * same URL into another base reuses this row and adds a relation.
 */
export interface TarsWebsiteSource extends TarsDatasetWebsite {
  knowledge_base_ids: string[];
  knowledge_base_names: string[];
  /** `null` when the id names no account, e.g. pwc_tars' `schedule_job`. */
  created_by_user?: TTarsWebsiteAuthor | null;
  updated_by_user?: TTarsWebsiteAuthor | null;
}

/** The knowledge bases a website may be imported into (enabled ones only). */
export interface TarsWebsiteTarget {
  id: string;
  name: string;
}

export interface TarsWebsiteList {
  websites: TarsWebsiteSource[];
  knowledgeBases: TarsWebsiteTarget[];
}

interface WebsiteListResponse {
  dataset_websites?: TarsWebsiteSource[];
  knowledge_bases?: { id?: string; name?: string }[];
}

/**
 * pwc_tars accounts by id, for naming who created or updated a website. The
 * list only decorates the rows, so failing to read it leaves them unnamed
 * rather than failing the page.
 */
async function readTarsAuthors(baseUrl?: string): Promise<Map<string, TTarsWebsiteAuthor>> {
  const accounts = await fetchTarsUsers(baseUrl).catch((error: unknown) => {
    logger.warn('[fetchTarsWebsites] Could not read pwc_tars accounts to name authors', error);
    return [] as TarsAccount[];
  });
  return new Map(
    accounts.map((account) => [
      account.id,
      { username: account.username, display_name: account.display_name },
    ]),
  );
}

/**
 * Every website dataset, with its knowledge base and the import targets
 * (`GET /api/dataset_website/get_dataset_websites`). The targets ride along in
 * the same response, so the create form costs no extra request. pwc_tars
 * stores authors as account ids, so the accounts are read alongside to name them.
 */
export async function fetchTarsWebsites(baseUrl?: string): Promise<TarsWebsiteList> {
  const [data, authors] = await Promise.all([
    tarsFetch<WebsiteListResponse>('/api/dataset_website/get_dataset_websites', { baseUrl }),
    readTarsAuthors(baseUrl),
  ]);
  const authorOf = (id: string | null): TTarsWebsiteAuthor | null =>
    id != null ? (authors.get(id) ?? null) : null;
  return {
    websites: (data?.dataset_websites ?? []).map((website) => ({
      ...website,
      created_by_user: authorOf(website.created_by),
      updated_by_user: authorOf(website.updated_by),
    })),
    knowledgeBases: (data?.knowledge_bases ?? [])
      .filter((kb): kb is { id: string; name: string } => kb?.id != null && kb.name != null)
      .map((kb) => ({ id: kb.id, name: kb.name })),
  };
}

/**
 * One website with its bound knowledge bases, authors unnamed; `null` when pwc_tars
 * has no such row. pwc_tars' list cannot be narrowed by `id` (its filter returns a
 * single model for that key while the route iterates the result), so the row is
 * picked out of the full list.
 */
export async function fetchTarsWebsite(
  websiteId: string,
  baseUrl?: string,
): Promise<TarsWebsiteSource | null> {
  const data = await tarsFetch<WebsiteListResponse>('/api/dataset_website/get_dataset_websites', {
    baseUrl,
  });
  return (data?.dataset_websites ?? []).find((website) => website.id === websiteId) ?? null;
}

/**
 * Deletes a website dataset.
 *
 * A bound row has crawled chunks and vectors behind it, which only the
 * knowledge-base endpoint clears (and it removes the dataset itself once the
 * last relation is gone). An unbound row has none, and that endpoint would
 * fail looking for the relation, so it is deleted directly. The caller states
 * which it is; picking the path is not the browser's job.
 */
export async function deleteTarsWebsite(
  tarsId: string,
  websiteId: string,
  knowledgeBaseId: string | null,
  baseUrl?: string,
): Promise<void> {
  if (knowledgeBaseId != null && knowledgeBaseId !== '') {
    await deleteTarsWebsiteDataset(tarsId, knowledgeBaseId, websiteId, baseUrl);
    return;
  }
  await tarsFetch(`/api/dataset_website/delete_dataset_website/${encodeURIComponent(websiteId)}`, {
    method: 'DELETE',
    query: { operator_id: tarsId },
    baseUrl,
  });
}

export interface TarsWebsiteUpdate {
  name: string;
  description?: string;
  /**
   * The complete set of bound knowledge bases. Required because pwc_tars reads
   * a missing list as empty and unbinds (and drops the vectors of) every base.
   */
  knowledgeBaseIds: string[];
}

interface WebsiteUpdateResponse {
  dataset_website?: TarsDatasetWebsite | null;
  kb_ids_to_import?: string[];
}

/**
 * Updates a website and syncs its knowledge-base bindings.
 *
 * pwc_tars unbinds the removed bases itself (without deleting the dataset) but
 * does not import into the added ones; it reports them in `kb_ids_to_import`
 * and the caller imports them one at a time, since each import crawls and
 * embeds inside its own request.
 */
export async function updateTarsWebsite(
  tarsId: string,
  websiteId: string,
  data: TarsWebsiteUpdate,
  baseUrl?: string,
): Promise<{ website: TarsDatasetWebsite | null; kbIdsToImport: string[] }> {
  const res = await tarsFetch<WebsiteUpdateResponse>(
    `/api/dataset_website/update_dataset_website/${encodeURIComponent(websiteId)}`,
    {
      method: 'PUT',
      body: {
        name: data.name,
        description: data.description,
        knowledge_base_ids: data.knowledgeBaseIds,
        updated_by: tarsId,
      },
      baseUrl,
    },
  );
  return { website: res?.dataset_website ?? null, kbIdsToImport: res?.kb_ids_to_import ?? [] };
}

/**
 * Creates a website dataset without binding or crawling it. The chunk
 * settings are stored so the import that binds it later splits the same way.
 */
export async function createTarsWebsiteRecord(
  tarsId: string,
  data: {
    name: string;
    url: string;
    description?: string;
    status?: 0 | 1;
    chunkSize?: number;
    chunkOverlap?: number;
  },
  baseUrl?: string,
): Promise<TarsDatasetWebsite | null> {
  const { chunkSize, chunkOverlap, ...rest } = data;
  const res = await tarsFetch<{ dataset_website?: TarsDatasetWebsite }>(
    '/api/dataset_website/create_dataset_website',
    {
      method: 'POST',
      body: {
        ...rest,
        ...(chunkSize != null ? { chunk_size: chunkSize } : {}),
        ...(chunkOverlap != null ? { chunk_overlap: chunkOverlap } : {}),
        created_by: tarsId,
      },
      baseUrl,
    },
  );
  return res?.dataset_website ?? null;
}

export type TarsWebsiteCreateInput = Omit<TarsWebsiteImportInput, 'knowledgeBaseId'> & {
  knowledgeBaseId?: string;
};

/**
 * Adds a website: crawled into the knowledge base when one is named, otherwise
 * stored as an unbound row that a later edit can bind (pwc_tars reuses the row
 * by URL when it is then imported).
 */
export async function createTarsWebsite(
  tarsId: string,
  input: TarsWebsiteCreateInput,
  baseUrl?: string,
): Promise<TarsDatasetWebsite | null> {
  const { knowledgeBaseId, ...rest } = input;
  if (knowledgeBaseId == null || knowledgeBaseId === '') {
    return createTarsWebsiteRecord(
      tarsId,
      {
        name: rest.name,
        url: rest.url,
        description: rest.description,
        status: rest.enabled === false ? 0 : 1,
        chunkSize: rest.chunkSize,
        chunkOverlap: rest.chunkOverlap,
      },
      baseUrl,
    );
  }
  return importTarsWebsiteDataset(tarsId, { ...rest, knowledgeBaseId }, baseUrl);
}
