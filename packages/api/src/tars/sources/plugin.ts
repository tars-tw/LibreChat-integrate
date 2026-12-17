import { posix } from 'path';
import type { TTarsToolSource } from 'librechat-data-provider';
import { tarsSourceFileUrl } from './link';

/**
 * The artifact a pwc_tars plugin names its stored knowledge-base files in
 * (`read_knowledge_file`: every file it lists, or the one it read).
 */
export const TARS_KNOWLEDGE_FILES_ARTIFACT = 'knowledge_files';

/** One stored file a plugin named, as pwc_tars reports it. */
export interface TarsKnowledgeFileRef {
  document_id: string;
  knowledge_base_id: string;
  source_path: string;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isKnowledgeFileRef = (value: unknown): value is TarsKnowledgeFileRef => {
  if (value == null || typeof value !== 'object') {
    return false;
  }
  const ref = value as Partial<TarsKnowledgeFileRef>;
  return isText(ref.document_id) && isText(ref.knowledge_base_id) && isText(ref.source_path);
};

/** The file name the model reads at the end of a source path. */
const nameOf = (sourcePath: string): string => posix.basename(sourcePath.replace(/\\/g, '/'));

/**
 * The plugin's named files as the card's sources, each with its signed relay link, keyed
 * by the file name the model reads at the end of the path: what the answer's 資料來源 line
 * is matched against. A name two different documents share cannot say which is meant, so
 * it gets no link. Who may download is decided later, on display and again on download.
 */
export function tarsKnowledgeFileSources(
  artifacts: Record<string, unknown> | undefined,
  scope: string,
): TTarsToolSource[] {
  const named = artifacts?.[TARS_KNOWLEDGE_FILES_ARTIFACT];
  if (!scope || !Array.isArray(named)) {
    return [];
  }
  const byName = new Map<string, string | null>();
  for (const ref of named.filter(isKnowledgeFileRef)) {
    const filename = nameOf(ref.source_path);
    const url = tarsSourceFileUrl({
      scope,
      knowledgeBaseId: ref.knowledge_base_id,
      documentId: ref.document_id,
    });
    if (!filename || !url) {
      continue;
    }
    const known = byName.get(filename);
    byName.set(filename, known === undefined || known === url ? url : null);
  }
  const sources: TTarsToolSource[] = [];
  for (const [filename, url] of byName) {
    if (url) {
      sources.push({ filename, chunks: 0, url });
    }
  }
  return sources;
}

/**
 * Tells the model the files it was shown can be linked: without it, asked to download one,
 * the model answers that it cannot. It is asked for the names only; the chat links them.
 */
export const TARS_KNOWLEDGE_FILES_NOTE: string =
  '使用者要找或下載上列檔案時，回覆最後請以「資料來源：」列出那些檔案的檔名（照上列路徑最後的檔名一字不差）；' +
  '系統會為使用者有下載權限的檔案自動加上下載連結，不要自己寫連結。';
