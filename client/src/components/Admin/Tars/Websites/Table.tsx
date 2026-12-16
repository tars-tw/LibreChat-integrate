import { useMemo } from 'react';
import { Button } from '@librechat/client';
import { ExternalLink, Info, LayoutList, Pencil, Trash2 } from 'lucide-react';
import type { TTarsWebsiteSource } from 'librechat-data-provider';
import Pagination, { usePagination } from '../Knowledge/Pagination';
import KnowledgeBaseChips from '../Sources/KnowledgeBaseChips';
import { formatCount } from '../Knowledge/Detail/helpers';
import { boundIds, boundKnowledgeBases } from './helpers';
import { hiddenGrantCount } from '../Sources/helpers';
import { useLocalize } from '~/hooks';

/**
 * The website master list.
 *
 * The word and token counts are what pwc_tars wrote back after crawling, so a
 * row showing zeros is one whose import produced nothing — that is worth
 * seeing without opening anything.
 */
export default function WebsiteTable({
  websites,
  knowledgeBases,
  onEdit,
  onDelete,
  onDetails,
  onChunks,
}: {
  websites: TTarsWebsiteSource[];
  /** The page's import targets, which name a bound base pwc_tars left unnamed. */
  knowledgeBases: { id: string; name: string }[];
  onEdit: (website: TTarsWebsiteSource) => void;
  onDelete: (website: TTarsWebsiteSource) => void;
  onDetails: (website: TTarsWebsiteSource) => void;
  onChunks: (website: TTarsWebsiteSource) => void;
}) {
  const localize = useLocalize();
  const paged = usePagination(websites);
  const targets = useMemo(
    () => new Map(knowledgeBases.map((kb) => [kb.id, kb.name])),
    [knowledgeBases],
  );

  return (
    <div className="space-y-3">
      <div className="border-border-light overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[64rem] border-collapse text-sm">
          <thead className="bg-surface-secondary">
            <tr className="text-text-secondary text-left">
              <th className="w-[18%] px-3 py-2 font-medium">{localize('com_ui_tars_web_name')}</th>
              <th className="w-[28%] px-3 py-2 font-medium">{localize('com_ui_tars_web_url')}</th>
              <th className="w-[18%] px-3 py-2 font-medium">
                {localize('com_ui_tars_web_knowledge_base')}
              </th>
              <th className="px-3 py-2 text-right font-medium">
                {localize('com_ui_tars_web_word_count')}
              </th>
              <th className="px-3 py-2 text-right font-medium">
                {localize('com_ui_tars_web_tokens')}
              </th>
              <th className="px-3 py-2 text-right font-medium">{localize('com_ui_actions')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((website) => {
              const deleteBlocked = hiddenGrantCount(website) > 0;
              const deleteLabel = localize(
                deleteBlocked ? 'com_ui_tars_db_delete_blocked' : 'com_ui_delete',
              );
              const bound = boundIds(website).length > 0;

              return (
                <tr
                  key={website.id}
                  className="border-border-light hover:bg-surface-hover border-t"
                >
                  <td className="max-w-0 px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => onEdit(website)}
                      className="text-text-primary block w-full truncate text-left font-medium hover:underline"
                      title={website.name ?? undefined}
                    >
                      {website.name ?? '—'}
                    </button>
                  </td>
                  <td className="max-w-0 px-3 py-1.5">
                    <a
                      href={website.url ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-text-secondary hover:text-text-primary flex items-center gap-1 truncate hover:underline"
                      title={website.url ?? undefined}
                    >
                      <span className="truncate">{website.url ?? '—'}</span>
                      <ExternalLink className="size-3 shrink-0" aria-hidden />
                    </a>
                  </td>
                  <td className="px-3 py-1.5">
                    <KnowledgeBaseChips
                      knowledgeBases={boundKnowledgeBases(website, targets)}
                      tab="websites"
                      emptyLabel={localize('com_ui_tars_web_unbound')}
                      hiddenCount={hiddenGrantCount(website)}
                    />
                  </td>
                  <td className="text-text-secondary px-3 py-1.5 text-right tabular-nums">
                    {formatCount(website.word_count)}
                  </td>
                  <td className="text-text-secondary px-3 py-1.5 text-right tabular-nums">
                    {formatCount(website.tokens)}
                  </td>
                  <td className="px-3 py-1.5">
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        disabled={!bound}
                        onClick={() => onChunks(website)}
                        aria-label={localize('com_ui_tars_web_chunks')}
                        title={localize(
                          bound ? 'com_ui_tars_web_chunks' : 'com_ui_tars_web_chunks_unavailable',
                        )}
                        className="rounded p-1.5 text-[rgb(var(--pwc-info-cyan))] hover:text-[rgb(var(--pwc-info-cyan))]"
                      >
                        <LayoutList className="size-4" aria-hidden />
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => onDetails(website)}
                        aria-label={localize('com_ui_tars_db_details')}
                        title={localize('com_ui_tars_db_details')}
                        className="hover:text-pwc-info text-[rgb(var(--pwc-info))]"
                      >
                        <Info className="size-4" aria-hidden />
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => onEdit(website)}
                        aria-label={localize('com_ui_edit')}
                        title={localize('com_ui_edit')}
                        className="text-text-secondary"
                      >
                        <Pencil className="size-4" aria-hidden />
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon-xs"
                        disabled={deleteBlocked}
                        onClick={() => onDelete(website)}
                        aria-label={deleteLabel}
                        title={deleteLabel}
                        className="text-pwc-danger hover:text-pwc-danger"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Pagination state={paged} />
    </div>
  );
}
