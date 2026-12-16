import type { TTarsWebsiteSource } from 'librechat-data-provider';
import type { GrantedKnowledgeBase } from '../Sources/helpers';
import { formatDateTime } from '../Users/helpers';

export {
  NAME_MIN,
  NAME_MAX,
  nameInvalid,
  errorMessage,
  knowledgeBasePickerOptions,
} from '../Sources/helpers';

/** pwc_tars crawls over HTTP(S) only; anything else fails at fetch time. */
export const urlInvalid = (url: string): boolean => !/^https?:\/\/\S+$/.test(url.trim());

export const boundIds = (w: TTarsWebsiteSource): string[] => w.knowledge_base_ids ?? [];

export const boundNames = (w: TTarsWebsiteSource): string[] =>
  w.knowledge_base_names?.length ? w.knowledge_base_names : boundIds(w);

/**
 * Each bound knowledge base with its name. pwc_tars skips the name of a base it cannot find,
 * so names pair with ids by position only when both lists are the same length; otherwise the
 * page's import targets name what they can.
 */
export const boundKnowledgeBases = (
  w: TTarsWebsiteSource,
  targets: ReadonlyMap<string, string>,
): GrantedKnowledgeBase[] => {
  const ids = boundIds(w);
  const names = w.knowledge_base_names ?? [];
  const paired = ids.length === names.length;
  return ids.map((id, index) => ({ id, name: paired ? names[index] : targets.get(id) }));
};

/**
 * pwc_tars' limits for a website's chunks, in characters: the crawled page is
 * split by character count, and neighbouring chunks share `overlap` of them.
 */
export const WEBSITE_CHUNK = { min: 100, max: 5000, size: 1000, overlap: 50 } as const;

/** Chunk settings as typed: kept as text so a field can be cleared while editing. */
export interface ChunkSettings {
  chunkSize: string;
  chunkOverlap: string;
}

export const defaultChunkSettings: ChunkSettings = {
  chunkSize: String(WEBSITE_CHUNK.size),
  chunkOverlap: String(WEBSITE_CHUNK.overlap),
};

const asWholeNumber = (value: string): number | null =>
  /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;

/** Which field breaks pwc_tars' rules, the size first; `null` when both pass. */
export const chunkProblem = ({
  chunkSize,
  chunkOverlap,
}: ChunkSettings): 'size' | 'overlap' | null => {
  const size = asWholeNumber(chunkSize);
  if (size == null || size < WEBSITE_CHUNK.min || size > WEBSITE_CHUNK.max) {
    return 'size';
  }
  const overlap = asWholeNumber(chunkOverlap);
  if (overlap == null || overlap >= size) {
    return 'overlap';
  }
  return null;
};

/** The numbers to send; only call once `chunkProblem` returned `null`. */
export const toChunkInput = ({ chunkSize, chunkOverlap }: ChunkSettings) => ({
  chunkSize: Number(chunkSize.trim()),
  chunkOverlap: Number(chunkOverlap.trim()),
});

/**
 * What a stored site was split with. A site imported before pwc_tars stored
 * the overlap was split without one; a site stored with no size is split with
 * the defaults when a knowledge base is first bound.
 */
export const storedChunk = (
  website: Pick<TTarsWebsiteSource, 'chunk_size' | 'chunk_overlap'>,
): { chunkSize: number; chunkOverlap: number } | null =>
  website.chunk_size == null
    ? null
    : { chunkSize: website.chunk_size, chunkOverlap: website.chunk_overlap ?? 0 };

export interface WebsiteForm extends ChunkSettings {
  knowledgeBaseIds: string[];
  name: string;
  url: string;
  description: string;
  enabled: boolean;
}

export const emptyWebsiteForm: WebsiteForm = {
  knowledgeBaseIds: [],
  name: '',
  url: '',
  description: '',
  enabled: true,
  ...defaultChunkSettings,
};

/** Chunk settings are fixed once a site exists, so the edit form only shows them. */
export const toWebsiteForm = (website: TTarsWebsiteSource): WebsiteForm => ({
  knowledgeBaseIds: boundIds(website),
  name: website.name ?? '',
  url: website.url ?? '',
  description: website.description ?? '',
  enabled: website.status !== 0,
  ...defaultChunkSettings,
});

/** Matches the original page: case-insensitive, across the fields on screen. */
export const filterWebsites = (
  websites: TTarsWebsiteSource[],
  search: string,
  knowledgeBaseId: string,
): TTarsWebsiteSource[] => {
  const query = search.trim().toLowerCase();
  return websites.filter((website) => {
    if (knowledgeBaseId !== '' && !boundIds(website).includes(knowledgeBaseId)) {
      return false;
    }
    if (query === '') {
      return true;
    }
    return [website.name, website.url, website.description].some(
      (field) => field != null && field.toLowerCase().includes(query),
    );
  });
};

/** What pwc_tars' scheduled re-crawl writes as `updated_by` in place of an account id. */
export const SCHEDULE_JOB_AUTHOR = 'schedule_job';

/**
 * A website's `created_at` / `updated_at`. pwc_tars writes them in its own
 * local time (Asia/Taipei) yet ends them with `Z`; read as UTC they would show
 * eight hours late, so the suffix is dropped and the time read as local.
 */
export const formatWebsiteTime = (value: string | null | undefined, locale: string): string =>
  formatDateTime(value?.replace(/Z$/, ''), locale);
