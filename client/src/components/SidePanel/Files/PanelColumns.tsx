/* eslint-disable react-hooks/rules-of-hooks */
import { ArrowUpDown } from 'lucide-react';
import { Button } from '@librechat/client';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import type { TFile } from 'librechat-data-provider';
import PanelFileCell from './PanelFileCell';
import { formatListDate } from '~/utils';
import { useLocalize } from '~/hooks';

export function PanelDate({ value }: { value?: string | Date }) {
  const { i18n } = useTranslation();
  return (
    <span className="flex justify-end text-xs whitespace-nowrap">
      {formatListDate(value, i18n.language)}
    </span>
  );
}

/** `showOrigin` names each file's origin under it, for the list that mixes both. */
export function createColumns({
  showOrigin,
}: {
  showOrigin: boolean;
}): ColumnDef<TFile | undefined>[] {
  return [
    {
      accessorKey: 'filename',
      header: ({ column }) => {
        const localize = useLocalize();
        return (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            aria-label={localize('com_ui_name')}
          >
            {localize('com_ui_name')}
            <ArrowUpDown className="ml-2 h-4 w-4" aria-hidden="true" />
          </Button>
        );
      },
      meta: {
        size: '150px',
      },
      cell: ({ row }) => <PanelFileCell row={row} showOrigin={showOrigin} />,
    },
    {
      accessorKey: 'updatedAt',
      meta: {
        size: '10%',
      },
      header: ({ column }) => {
        const localize = useLocalize();
        return (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            aria-label={localize('com_ui_date')}
          >
            {localize('com_ui_date')}
            <ArrowUpDown className="ml-1 h-3 w-3" />
          </Button>
        );
      },
      cell: ({ row }) => <PanelDate value={row.original?.updatedAt} />,
    },
  ];
}

export const columns: ColumnDef<TFile | undefined>[] = createColumns({ showOrigin: true });
