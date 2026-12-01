import { Button, Checkbox } from '@librechat/client';
import { Pencil, BookText, Trash2 } from 'lucide-react';
import type { TTarsKnowledgeBase } from 'librechat-data-provider';
import AccessSummary, { ACCESS_LABEL_KEYS } from './Access';
import Pagination, { usePagination } from './Pagination';
import { DEFAULT_MAX_RETRIEVE } from './helpers';
import { DownloadSummary } from './Download';
import { useLocalize } from '~/hooks';
import DatasetStats from './Stats';

/**
 * The list view of the knowledge-base list.
 *
 * The checkbox column feeds the batch-settings dialog, so it is the one place
 * a row click must not navigate.
 */
export default function KnowledgeTable({
  knowledgeBases,
  selection,
  onOpen,
  onEdit,
  onDelete,
  onManagePrompts,
}: {
  knowledgeBases: TTarsKnowledgeBase[];
  /** Omitted for someone who may not use batch settings, which drops the checkbox column. */
  selection?: { selected: string[]; onChange: (ids: string[]) => void };
  onOpen: (kb: TTarsKnowledgeBase) => void;
  onEdit: (kb: TTarsKnowledgeBase) => void;
  /** Omitted for someone who may not delete, which hides the button. */
  onDelete?: (kb: TTarsKnowledgeBase) => void;
  onManagePrompts: (kb: TTarsKnowledgeBase) => void;
}) {
  const localize = useLocalize();
  const paged = usePagination(knowledgeBases);
  const selected = selection?.selected ?? [];

  const allSelected = paged.rows.length > 0 && paged.rows.every((row) => selected.includes(row.id));

  const toggle = (id: string) =>
    selection?.onChange(
      selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
    );

  return (
    <div className="space-y-3">
      <div className="border-border-light overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[78rem] border-collapse text-sm">
          <thead className="bg-surface-secondary">
            <tr className="text-text-secondary text-left whitespace-nowrap">
              {selection != null && (
                <th className="w-10 px-3 py-2">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(checked) =>
                      selection.onChange(checked === true ? paged.rows.map((kb) => kb.id) : [])
                    }
                    aria-label={localize('com_ui_tars_kb_batch_select_all')}
                  />
                </th>
              )}
              <th className="w-[18%] px-3 py-2 font-medium">{localize('com_ui_tars_kb_name')}</th>
              <th className="w-[24%] px-3 py-2 font-medium">{localize('com_ui_description')}</th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_llm_model')}</th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_max_retrieve')}</th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_datasets')}</th>
              <th className="px-3 py-2 font-medium">{localize(ACCESS_LABEL_KEYS.manage)}</th>
              <th className="px-3 py-2 font-medium">{localize(ACCESS_LABEL_KEYS.chat)}</th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_download_tab')}</th>
              <th className="px-3 py-2 text-right font-medium">{localize('com_ui_actions')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((kb) => (
              <tr key={kb.id} className="border-border-light hover:bg-surface-hover border-t">
                {selection != null && (
                  <td className="px-3 py-1.5">
                    <Checkbox
                      checked={selected.includes(kb.id)}
                      onCheckedChange={() => toggle(kb.id)}
                      aria-label={localize('com_ui_tars_kb_batch_select_item', { 0: kb.name })}
                    />
                  </td>
                )}
                <td className="max-w-0 px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => onOpen(kb)}
                    className="text-text-primary block w-full truncate text-left font-medium hover:underline"
                    title={kb.name}
                  >
                    {kb.name}
                  </button>
                </td>
                <td className="text-text-secondary max-w-0 px-3 py-1.5">
                  <span className="block truncate" title={kb.description ?? undefined}>
                    {kb.description ?? '—'}
                  </span>
                </td>
                <td className="text-text-secondary px-3 py-1.5">{kb.llm_model ?? '—'}</td>
                <td className="text-text-secondary px-3 py-1.5 tabular-nums">
                  {kb.max_retrieve_count ?? DEFAULT_MAX_RETRIEVE}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <DatasetStats knowledgeBase={kb} />
                </td>
                <td className="px-3 py-1.5">
                  <AccessSummary knowledgeBase={kb} kind="manage" />
                </td>
                <td className="px-3 py-1.5">
                  <AccessSummary knowledgeBase={kb} kind="chat" />
                </td>
                <td className="px-3 py-1.5">
                  <DownloadSummary knowledgeBase={kb} />
                </td>
                <td className="px-3 py-1.5">
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onManagePrompts(kb)}
                      aria-label={localize('com_ui_tars_kb_prompts')}
                      title={localize('com_ui_tars_kb_prompts')}
                      className="hover:bg-surface-tertiary text-[rgb(var(--pwc-info))] hover:text-[rgb(var(--pwc-info))]"
                    >
                      <BookText className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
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
                        size="icon-xs"
                        onClick={() => onDelete(kb)}
                        aria-label={localize('com_ui_delete')}
                        title={localize('com_ui_delete')}
                        className="text-pwc-danger hover:text-pwc-danger"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination state={paged} />
    </div>
  );
}
