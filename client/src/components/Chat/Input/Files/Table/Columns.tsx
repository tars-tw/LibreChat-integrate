import { memo, useMemo, useRef } from 'react';
import { atom, useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { ImagePreview, getFileType } from '@librechat/chat/components';
import { FileIcon, Checkbox, TooltipAnchor, Chip } from '@librechat/client';
import type { ColumnDef } from '@tanstack/react-table';
import type { TFile } from 'librechat-data-provider';
import { formatFileSize, showTooltipOnOverflow, suppressUnclippedFocusTooltip } from '~/utils';
import { fileLabel, indexState } from './labels';
import { useLocalize } from '~/hooks';

const contextMap: Record<any, TranslationKeys> = {
  [FileContext.avatar]: 'com_ui_avatar',
  [FileContext.unknown]: 'com_ui_unknown',
  [FileContext.assistants]: 'com_ui_assistants',
  [FileContext.image_generation]: 'com_ui_image_gen',
  [FileContext.mcp_tool]: 'com_ui_mcp_tool_output',
  [FileContext.assistants_output]: 'com_ui_assistants_output',
  [FileContext.message_attachment]: 'com_ui_attachment',
  [FileContext.run_artifact]: 'com_ui_published_file',
};

export const columns: ColumnDef<TFile>[] = [
  {
    id: 'select',
    size: 40,
    header: ({ table }) => {
      const localize = useLocalize();
      return (
        <TooltipAnchor
          description={file.filename}
          showOnHover={showTooltipOnOverflow}
          onFocusVisible={suppressUnclippedFocusTooltip}
          render={
            <span
              tabIndex={0}
              aria-label={file.filename}
              dir="auto"
              className="flex w-fit max-w-full items-baseline"
            >
              <span className="truncate [unicode-bidi:isolate]">{stem}</span>
              {extension && (
                <span className="max-w-[45%] shrink-0 truncate [unicode-bidi:isolate]">
                  {extension}
                </span>
              )}
            </span>
          }
        />
        {detail && <span className="text-text-secondary block truncate text-xs">{detail}</span>}
      </div>
    </div>
  );
});

export type RowToggleHandler = (
  rowIndex: number,
  fileId: string,
  nextChecked: boolean,
  shiftKey: boolean,
) => void;

export function useColumns(
  narrow: boolean,
  onToggleRow?: RowToggleHandler,
  onToggleAll?: (checked: boolean) => void,
  hasNextPage = false,
): ColumnDef<TFile>[] {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const shiftKeyRef = useRef(false);
  return useMemo(() => {
    const formatter = new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: narrow ? 'numeric' : 'short',
      year: narrow ? '2-digit' : 'numeric',
    });
    function updated(file: TFile) {
      const date = new Date(file.updatedAt ?? '');
      return Number.isNaN(date.getTime()) ? '' : formatter.format(date);
    }
    return [
      {
        id: 'select',
        size: narrow ? 32 : 44,
        enableSorting: false,
        header: ({ table }) => {
          const hasRows = table.getRowModel().rows.length > 0;
          return (
            <Checkbox
              aria-label={
                hasNextPage
                  ? localize('com_files_select_all_loaded')
                  : localize('com_ui_select_all')
              }
              disabled={!hasRows}
              checked={
                hasRows &&
                (table.getIsAllRowsSelected() || (table.getIsSomeRowsSelected() && 'indeterminate'))
              }
              onCheckedChange={(value) => {
                if (onToggleAll) {
                  onToggleAll(!!value);
                } else {
                  table.toggleAllRowsSelected(!!value);
                }
              }}
            />
          );
        },
        cell: ({ row }) => (
          <Checkbox
            aria-label={localize('com_files_select_named', { 0: row.original.filename })}
            checked={row.getIsSelected()}
            onClick={(event) => {
              shiftKeyRef.current = event.shiftKey;
            }}
            onKeyDown={(event) => {
              if (event.key === ' ') {
                shiftKeyRef.current = event.shiftKey;
              }
            }}
            onCheckedChange={(value) => {
              const isShift = shiftKeyRef.current;
              shiftKeyRef.current = false;
              if (onToggleRow) {
                onToggleRow(row.index, row.id, !!value, isShift);
              } else {
                row.toggleSelected(!!value);
              }
            }}
          />
        ),
      },
      {
        accessorKey: 'filename',
        header: localize('com_ui_name'),
        cell: ({ row }) => (
          <Filename
            file={row.original}
            detail={
              narrow
                ? [updated(row.original), formatFileSize(row.original.bytes)]
                    .filter(Boolean)
                    .join(' · ')
                : ''
            }
          />
        ),
      },
      {
        accessorKey: 'updatedAt',
        header: localize('com_ui_sort_updated'),
        size: 145,
        cell: ({ row }) => updated(row.original),
      },
      {
        accessorKey: 'bytes',
        header: localize('com_ui_size'),
        size: 100,
        cell: ({ row }) => formatFileSize(row.original.bytes),
      },
      {
        accessorKey: 'embedded',
        header: localize('com_ui_tool_name_file_search'),
        size: 120,
        cell: ({ row }) => {
          const { indexed, label } = indexState(row.original);
          return <Chip tone={indexed ? 'success' : 'neutral'}>{localize(label)}</Chip>;
        },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => (
          <span className={narrow ? 'sr-only' : undefined}>{localize('com_files_actions')}</span>
        ),
      },
      {
        id: 'source',
        accessorFn: (file) => fileLabel('source', file.source),
        filterFn: 'equalsString',
      },
      {
        id: 'context',
        accessorFn: (file) => fileLabel('context', file.context),
        filterFn: 'equalsString',
      },
    ];
  }, [localize, i18n.language, narrow, onToggleRow, onToggleAll, hasNextPage]);
}
