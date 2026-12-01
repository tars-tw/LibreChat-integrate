import { Button } from '@librechat/client';
import { Library, BookText, Pencil, Search, Trash2 } from 'lucide-react';
import type { TTarsKnowledgeBase } from 'librechat-data-provider';
import { DEFAULT_MAX_RETRIEVE } from './helpers';
import { DownloadSummary } from './Download';
import { useLocalize } from '~/hooks';
import AccessSummary from './Access';
import DatasetStats from './Stats';

/** The grid view of the knowledge-base list. */
export default function KnowledgeCards({
  knowledgeBases,
  onOpen,
  onEdit,
  onDelete,
  onManagePrompts,
}: {
  knowledgeBases: TTarsKnowledgeBase[];
  onOpen: (kb: TTarsKnowledgeBase) => void;
  onEdit: (kb: TTarsKnowledgeBase) => void;
  /** Omitted for someone who may not delete, which hides the button. */
  onDelete?: (kb: TTarsKnowledgeBase) => void;
  onManagePrompts: (kb: TTarsKnowledgeBase) => void;
}) {
  const localize = useLocalize();

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {knowledgeBases.map((kb) => (
        <div
          key={kb.id}
          className="border-border-light hover:border-border-heavy flex flex-col gap-3 rounded-xl border p-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-2">
            {/*
              The whole heading opens the base. A button rather than a link so
              the menu beside it can stop propagation without fighting a
              navigation that already started.
            */}
            <button
              type="button"
              onClick={() => onOpen(kb)}
              className="flex min-w-0 flex-1 items-start gap-2 text-left"
            >
              <Library className="text-brand-primary mt-0.5 size-5 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="text-text-primary block truncate font-medium" title={kb.name}>
                  {kb.name}
                </span>
                <span className="text-text-secondary mt-0.5 flex items-center gap-2 text-xs">
                  <span className="truncate" title={kb.llm_model ?? undefined}>
                    {kb.llm_model ?? '—'}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Search className="size-3" aria-hidden />
                    <span className="sr-only">{localize('com_ui_tars_kb_max_retrieve')} </span>
                    {kb.max_retrieve_count ?? DEFAULT_MAX_RETRIEVE}
                  </span>
                </span>
              </span>
            </button>

            {/* Inline actions, matching every other Tars admin list. */}
            <div className="flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onManagePrompts(kb)}
                aria-label={localize('com_ui_tars_kb_prompts')}
                title={localize('com_ui_tars_kb_prompts')}
                className="hover:bg-surface-tertiary text-[rgb(var(--pwc-info))] hover:text-[rgb(var(--pwc-info))]"
              >
                <BookText className="size-4" aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onEdit(kb)}
                aria-label={localize('com_ui_edit')}
                title={localize('com_ui_edit')}
                className="text-text-secondary"
              >
                <Pencil className="size-4" aria-hidden />
              </Button>
              {onDelete != null && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onDelete(kb)}
                  aria-label={localize('com_ui_delete')}
                  title={localize('com_ui_delete')}
                  className="text-pwc-danger hover:text-pwc-danger"
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>

          {/**
           * One line under the name, the full text on hover. A card without a description
           * keeps the line empty, so every card in a row is the same height.
           */}
          <p
            className="text-text-secondary min-h-5 truncate pl-7 text-sm"
            title={kb.description ?? undefined}
          >
            {kb.description?.trim() ?? ''}
          </p>

          <div className="border-border-light mt-auto space-y-2 border-t pt-3">
            <DatasetStats knowledgeBase={kb} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <AccessSummary knowledgeBase={kb} kind="manage" withIcon />
              <AccessSummary knowledgeBase={kb} kind="chat" withIcon />
              <DownloadSummary knowledgeBase={kb} withIcon />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
