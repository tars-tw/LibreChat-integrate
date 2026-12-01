import type {
  TTarsDownloadSetting,
  TTarsDownloadSaveResult,
  TTarsDownloadSavePayload,
} from 'librechat-data-provider';
import type { TarsAccessEnvelope } from '~/tars/client';
import { tarsFetch } from '~/tars/client';

/**
 * Every download setting of one knowledge base (`/api/km_download/settings`): the knowledge
 * base itself, its document groups and its files; anything not listed follows the level
 * above. pwc_tars lets only an admin or one of the knowledge base's managers read or write
 * them, so both calls go out as the acting user (`asUser`).
 */
export async function fetchTarsDownloadSettings(
  tarsId: string,
  knowledgeBaseId: string,
  baseUrl?: string,
): Promise<TTarsDownloadSetting[]> {
  const envelope = await tarsFetch<TarsAccessEnvelope<{ settings?: TTarsDownloadSetting[] }>>(
    '/api/km_download/settings',
    { query: { knowledge_base_id: knowledgeBaseId }, asUser: tarsId, baseUrl },
  );
  return envelope?.data?.settings ?? [];
}

/**
 * Sets one or several targets of the same type in one knowledge base; pwc_tars checks the
 * targets belong to it and validates the principals (`/api/km_download/settings/save`).
 */
export async function saveTarsDownloadSettings(
  tarsId: string,
  knowledgeBaseId: string,
  payload: TTarsDownloadSavePayload,
  baseUrl?: string,
): Promise<TTarsDownloadSaveResult | undefined> {
  const envelope = await tarsFetch<TarsAccessEnvelope<TTarsDownloadSaveResult>>(
    '/api/km_download/settings/save',
    {
      method: 'POST',
      body: {
        knowledge_base_id: knowledgeBaseId,
        target_type: payload?.targetType,
        target_ids: payload?.targetIds ?? [],
        mode: payload?.mode,
        principals: payload?.principals ?? [],
      },
      asUser: tarsId,
      baseUrl,
    },
  );
  return envelope?.data;
}

/** One file pwc_tars decided for a user, and which level decided it. */
export interface TarsDownloadDecision {
  knowledge_base_id: string;
  document_id: string;
  allowed: boolean;
  /** `document` / `file_system_association` / `knowledge_base` / `default`, or `missing`. */
  source: string;
}

export interface TarsDownloadCheckInput {
  /** A 通用腦 chat, where the general knowledge base is open to every active user. */
  general: boolean;
  /** What a file with no setting at any level gets (the agent's 參考資料下載 switch). */
  defaultAllowed: boolean;
  documents: ReadonlyArray<{ knowledgeBaseId: string; documentId: string }>;
}

/**
 * Whether the user may download each file (`POST /api/km_download/check`): the file's own
 * setting, else its document group's, else its knowledge base's, else `defaultAllowed`.
 * `all` and the default also need the user to be able to use the knowledge base in chat.
 * Not signed as anyone, like the share check: LibreChat asks about its signed-in user.
 */
export async function checkTarsDownloads(
  tarsId: string,
  input: TarsDownloadCheckInput,
  baseUrl?: string,
): Promise<TarsDownloadDecision[]> {
  if (input.documents.length === 0) {
    return [];
  }
  const envelope = await tarsFetch<TarsAccessEnvelope<{ documents?: TarsDownloadDecision[] }>>(
    '/api/km_download/check',
    {
      method: 'POST',
      body: {
        user_id: tarsId,
        general: input.general,
        default_allowed: input.defaultAllowed,
        documents: input.documents.map((document) => ({
          knowledge_base_id: document.knowledgeBaseId,
          document_id: document.documentId,
        })),
      },
      baseUrl,
    },
  );
  return envelope?.data?.documents ?? [];
}
