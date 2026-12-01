import { Button, Checkbox } from '@librechat/client';
import { Pencil, BookText, Trash2 } from 'lucide-react';
import type { TTarsKnowledgeBase } from 'librechat-data-provider';
import Pagination, { usePagination } from './Pagination';
import { DEFAULT_MAX_RETRIEVE } from './helpers';
import { DownloadSummary } from './Download';
import { useLocalize } from '~/hooks';
import AccessSummary from './Access';
import DatasetStats from './Stats';
import { cn } from '~/utils';

/**
 * The tick box and name stay at the start and the actions at the end while a narrow
 * screen scrolls the columns between them. Sticky cells need a background of their own.
 */
const STICKY_START = 'sticky left-0 z-10';
const STICKY_NAME = 'sticky left-10 z-10';
const STICKY_END = 'sticky right-0 z-10';
const ROW_BG = 'bg-surface-primary group-hover:bg-surface-hover';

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

  /** The three lists as short labelled lines, so one column holds what used to take three. */
  const access = (kb: TTarsKnowledgeBase) => (
    <div className="grid w-max grid-cols-[auto_auto] items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="text-text-tertiary">{localize('com_ui_tars_kb_access_manage_short')}</span>
      <AccessSummary knowledgeBase={kb} kind="manage" />
      <span className="text-text-tertiary">{localize('com_ui_tars_kb_access_chat_short')}</span>
      <AccessSummary knowledgeBase={kb} kind="chat" />
      <span className="text-text-tertiary">{localize('com_ui_tars_kb_access_download_short')}</span>
      <DownloadSummary knowledgeBase={kb} />
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="border-border-light overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[52rem] border-collapse text-sm">
          <thead className="bg-surface-secondary">
            <tr className="text-text-secondary text-left whitespace-nowrap">
              {selection != null && (
                <th className={cn(STICKY_START, 'bg-surface-secondary w-10 px-3 py-2')}>
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(checked) =>
                      selection.onChange(checked === true ? paged.rows.map((kb) => kb.id) : [])
                    }
                    aria-label={localize('com_ui_tars_kb_batch_select_all')}
                  />
                </th>
              )}
              <th
                className={cn(
                  selection != null ? STICKY_NAME : STICKY_START,
                  'bg-surface-secondary w-[28%] min-w-[11rem] px-3 py-2 font-medium',
                )}
              >
                {localize('com_ui_tars_kb_name')}
              </th>
              <th className="px-3 py-2 font-medium">
                {localize('com_ui_tars_kb_llm_model_summary')}
              </th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_datasets')}</th>
              <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_access_column')}</th>
              <th
                className={cn(STICKY_END, 'bg-surface-secondary px-3 py-2 text-right font-medium')}
              >
                {localize('com_ui_actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((kb) => (
              <tr key={kb.id} className="group border-border-light border-t">
                {selection != null && (
                  <td className={cn(STICKY_START, ROW_BG, 'px-3 py-2')}>
                    <Checkbox
                      checked={selected.includes(kb.id)}
                      onCheckedChange={() => toggle(kb.id)}
                      aria-label={localize('com_ui_tars_kb_batch_select_item', { 0: kb.name })}
                    />
                  </td>
                )}
                <td
                  className={cn(
                    selection != null ? STICKY_NAME : STICKY_START,
                    ROW_BG,
                    'max-w-0 px-3 py-2',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(kb)}
                    className="text-text-primary block w-full truncate text-left font-medium hover:underline"
                    title={kb.name}
                  >
                    {kb.name}
                  </button>
                  {kb.description != null && kb.description !== '' && (
                    <span
                      className="text-text-secondary block truncate text-xs"
                      title={kb.description}
                    >
                      {kb.description}
                    </span>
                  )}
                </td>
                <td className={cn(ROW_BG, 'max-w-[14rem] px-3 py-2')}>
                  <span
                    className="text-text-primary block truncate whitespace-nowrap"
                    title={kb.llm_model ?? undefined}
                  >
                    {kb.llm_model ?? '—'}
                  </span>
                  <span className="text-text-secondary block text-xs whitespace-nowrap tabular-nums">
                    {localize('com_ui_tars_kb_max_retrieve_short', {
                      0: String(kb.max_retrieve_count ?? DEFAULT_MAX_RETRIEVE),
                    })}
                  </span>
                </td>
                <td className={cn(ROW_BG, 'px-3 py-2 whitespace-nowrap')}>
                  <DatasetStats knowledgeBase={kb} />
                </td>
                <td className={cn(ROW_BG, 'px-3 py-2')}>{access(kb)}</td>
                <td className={cn(STICKY_END, ROW_BG, 'px-3 py-2')}>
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
