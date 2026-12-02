import { Button, Dropdown, Input, Spinner } from '@librechat/client';
import { Download, Plus, RotateCw, Search, ShieldCheck, Trash2, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useLocalize } from '~/hooks';

/**
 * The row above every dataset table: filter, refresh, an optional batch-delete
 * button, and the tab's own "add" action.
 */
export default function Toolbar({
  search,
  onSearchChange,
  onRefresh,
  isRefreshing,
  selectedCount,
  onBatchLevel,
  onBatchDownload,
  onBatchDelete,
  batchDeleteLabel,
  onRetryStuck,
  isRetryingStuck,
  addLabel,
  onAdd,
  addDisabled,
  sourceFilter,
  onSourceFilterChange,
  sourceOptions,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  /** Omit `onBatchDelete` on tabs pwc_tars cannot batch-delete. */
  selectedCount?: number;
  /** Omit on tabs whose rows carry no data security level. */
  onBatchLevel?: () => void;
  /** Omit on tabs whose rows carry no download setting. */
  onBatchDownload?: () => void;
  onBatchDelete?: () => void;
  /** Overrides 「刪除所選」 where the batch action unlinks rather than deletes. */
  batchDeleteLabel?: string;
  /** Documents only: resubmit every document orphaned at status=1 in this knowledge base. */
  onRetryStuck?: () => void;
  isRetryingStuck?: boolean;
  addLabel?: string;
  onAdd?: () => void;
  addDisabled?: boolean;
  /** Documents only: filter by file source. */
  sourceFilter?: string;
  onSourceFilterChange?: (value: string) => void;
  /** The icons double as the legend of the table's source column. */
  sourceOptions?: { value: string; label: string; icon?: ReactNode }[];
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
        <Search
          className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={localize('com_ui_tars_kb_ds_search')}
          aria-label={localize('com_ui_tars_kb_ds_search')}
          className="pl-9"
        />
      </div>

      {sourceFilter !== undefined && onSourceFilterChange != null && sourceOptions != null && (
        <Dropdown
          {...dropdownSearch}
          value={sourceFilter}
          onChange={onSourceFilterChange}
          options={sourceOptions}
          aria-label={localize('com_ui_tars_kb_ds_file_source')}
          sizeClasses="min-w-[9rem]"
        />
      )}

      <Button
        variant="ghost"
        size="icon"
        onClick={onRefresh}
        disabled={isRefreshing}
        aria-label={localize('com_ui_refresh')}
        title={localize('com_ui_refresh')}
      >
        {isRefreshing ? (
          <Spinner className="size-4" />
        ) : (
          <RotateCw className="size-4" aria-hidden />
        )}
      </Button>

      {onBatchLevel != null && (selectedCount ?? 0) > 0 && (
        <Button variant="outline" onClick={onBatchLevel}>
          <ShieldCheck className="size-4" aria-hidden />
          {localize('com_ui_tars_kb_level_set')}
          <span className="bg-surface-tertiary rounded-full px-1.5 text-xs tabular-nums">
            {selectedCount}
          </span>
        </Button>
      )}

      {onBatchDownload != null && (selectedCount ?? 0) > 0 && (
        <Button variant="outline" onClick={onBatchDownload}>
          <Download className="size-4" aria-hidden />
          {localize('com_ui_tars_kb_dl_set')}
          <span className="bg-surface-tertiary rounded-full px-1.5 text-xs tabular-nums">
            {selectedCount}
          </span>
        </Button>
      )}

      {onBatchDelete != null && (selectedCount ?? 0) > 0 && (
        <Button variant="destructive" onClick={onBatchDelete} className="gap-1.5">
          <Trash2 className="size-4" aria-hidden />
          {batchDeleteLabel ?? localize('com_ui_tars_kb_ds_batch_delete')}
          <span className="bg-surface-primary/20 rounded-full px-1.5 text-xs tabular-nums">
            {selectedCount}
          </span>
        </Button>
      )}

      {onRetryStuck != null && (
        <Button
          variant="ghost"
          onClick={onRetryStuck}
          disabled={isRetryingStuck}
          aria-label={localize('com_ui_tars_kb_retry_stuck')}
          title={localize('com_ui_tars_kb_retry_stuck')}
          className="gap-1.5"
        >
          {isRetryingStuck ? (
            <Spinner className="size-4" />
          ) : (
            <Wrench className="size-4" aria-hidden />
          )}
          {localize('com_ui_tars_kb_retry_stuck')}
        </Button>
      )}

      {onAdd != null && addLabel != null && (
        <Button variant="submit" onClick={onAdd} disabled={addDisabled} className="ml-auto gap-1.5">
          <Plus className="size-4" aria-hidden />
          {addLabel}
        </Button>
      )}
    </div>
  );
}
