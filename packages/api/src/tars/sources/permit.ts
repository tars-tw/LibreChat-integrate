import { logger } from '@librechat/data-schemas';
import { hasTarsSourceFileTool, isTarsSourceDownloadEnabled } from 'librechat-data-provider';
import type { TarsDownloadCheckInput, TarsDownloadDecision } from './access';
import type { TarsSourceFileRef } from './link';
import { TARS_SOURCE_SCOPE_GENERAL, isTarsSourceAgentScope, tarsSourceRefKey } from './link';
import { checkTarsDownloads } from './access';

/** The signed-in user a download is decided for. */
export interface TarsSourceViewer {
  id?: string;
  role?: string;
  tarsId?: string | null;
}

/** What the relay reads of an agent a link names: the switch and the tools it depends on. */
export interface TarsSourceAgent<TId = unknown> {
  _id?: TId;
  tools?: string[];
  tars_source_download?: boolean;
}

export interface TarsSourcePermitDeps<TId = unknown> {
  /** The saved agent with this id, or null when it no longer exists. */
  findAgent: (agentId: string) => Promise<TarsSourceAgent<TId> | null>;
  /** Whether the user may still use (view) the agent. */
  canViewAgent: (viewer: TarsSourceViewer, agent: TarsSourceAgent<TId>) => Promise<boolean>;
  checkDownloads?: (
    tarsId: string,
    input: TarsDownloadCheckInput,
  ) => Promise<TarsDownloadDecision[]>;
}

/** How one scope's files are decided, or null when none of them may be downloaded. */
type ScopeRule = Pick<TarsDownloadCheckInput, 'general' | 'defaultAllowed'>;

/**
 * Which cited files the signed-in user may download right now, as
 * {@link tarsSourceRefKey} keys. A link from a saved agent needs the agent to still exist,
 * still carry 知識庫檢索 or the read-file tool, and still be usable by this user; its
 * 參考資料下載 switch is what a file with no setting of its own falls back to. A link from a chat without one has no
 * such fallback, and in 通用腦 the general knowledge base counts as open to every active
 * user. pwc_tars decides the rest from the file, document group and knowledge-base
 * settings. Fails closed: an unlinked account or a pwc_tars that cannot answer gets nothing.
 */
export function createTarsSourcePermit<TId>(deps: TarsSourcePermitDeps<TId>) {
  const check = deps.checkDownloads ?? checkTarsDownloads;

  async function ruleOf(viewer: TarsSourceViewer, scope: string): Promise<ScopeRule | null> {
    if (!isTarsSourceAgentScope(scope)) {
      return { general: scope === TARS_SOURCE_SCOPE_GENERAL, defaultAllowed: false };
    }
    const agent = await deps.findAgent(scope);
    if (!agent || !hasTarsSourceFileTool(agent.tools)) {
      return null;
    }
    if (!(await deps.canViewAgent(viewer, agent))) {
      return null;
    }
    return { general: false, defaultAllowed: isTarsSourceDownloadEnabled(agent) };
  }

  return async function permittedTarsSources(
    viewer: TarsSourceViewer | null | undefined,
    refs: readonly TarsSourceFileRef[],
  ): Promise<Set<string>> {
    const allowed = new Set<string>();
    const tarsId = viewer?.tarsId;
    if (!viewer || !tarsId || refs.length === 0) {
      return allowed;
    }
    const byScope = new Map<string, TarsSourceFileRef[]>();
    for (const ref of refs) {
      byScope.set(ref.scope, [...(byScope.get(ref.scope) ?? []), ref]);
    }
    try {
      await Promise.all(
        [...byScope].map(async ([scope, scoped]) => {
          const rule = await ruleOf(viewer, scope);
          if (!rule) {
            return;
          }
          const decisions = await check(tarsId, {
            ...rule,
            documents: scoped.map(({ knowledgeBaseId, documentId }) => ({
              knowledgeBaseId,
              documentId,
            })),
          });
          for (const decision of decisions) {
            if (decision.allowed) {
              allowed.add(
                tarsSourceRefKey({
                  scope,
                  knowledgeBaseId: decision.knowledge_base_id,
                  documentId: decision.document_id,
                }),
              );
            }
          }
        }),
      );
    } catch (error) {
      logger.warn('[tars-sources] Could not decide downloads; offering none', error);
      return new Set();
    }
    return allowed;
  };
}

export type TarsSourcePermit = ReturnType<typeof createTarsSourcePermit>;
