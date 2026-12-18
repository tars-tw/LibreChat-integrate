import { memo, useId, useMemo } from 'react';
import { atom, useAtom } from 'jotai';
import { MenuButton } from '@ariakit/react';
import { Button, DropdownPopup } from '@librechat/client';
import { FILE_TYPE_GROUPS } from 'librechat-data-provider';
import {
  ArrowUpDown,
  ListFilter,
  ImageIcon,
  FileText,
  Sheet,
  Presentation,
  FileCode,
  Check,
  Calendar,
  ArrowDownAZ,
  Weight,
  RotateCcw,
} from 'lucide-react';
import type { FileListSortBy, FileListSortOrder, FileTypeGroup } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import { typeLabelKeys } from '../Library';
import { useLocalize } from '~/hooks';

const typeIcons: Record<FileTypeGroup, React.ReactNode> = {
  image: <ImageIcon />,
  document: <FileText />,
  spreadsheet: <Sheet />,
  presentation: <Presentation />,
};

function Menu({
  title,
  disabled,
  active,
  items,
  icon,
}: {
  title: string;
  disabled?: boolean;
  active?: boolean;
  items: MenuItemProps[];
  icon: React.ReactNode;
}) {
  const id = useId();
  const visibility = useMemo(() => atom(false), []);
  const [open, setOpen] = useAtom(visibility);
  return (
    <DropdownPopup
      menuId={id}
      isOpen={open}
      setIsOpen={setOpen}
      mountByState
      items={items}
      trigger={
        <MenuButton
          aria-label={title}
          aria-pressed={active}
          disabled={disabled}
          render={<Button variant="outline-toggle" size="sm" />}
        >
          {icon}
          <span className="hidden sm:inline">{title}</span>
        </MenuButton>
      }
    />
  );
}

export const Controls = memo(function Controls({
  type,
  onTypeChange,
  showIntermediate,
  onShowIntermediateChange,
  sortBy,
  sortOrder,
  onSortChange,
}: {
  type?: FileTypeGroup;
  onTypeChange: (value?: FileTypeGroup) => void;
  showIntermediate: boolean;
  onShowIntermediateChange: (value: boolean) => void;
  sortBy: FileListSortBy;
  sortOrder: FileListSortOrder;
  onSortChange: (sortBy: FileListSortBy, sortOrder: FileListSortOrder) => void;
}) {
  const localize = useLocalize();
  const activeFilterCount = type ? 1 : 0;

  const filterItems: MenuItemProps[] = [
    {
      id: 'type-group',
      label: localize('com_files_type'),
      groupItems: FILE_TYPE_GROUPS.map((group) => {
        const selected = type === group;
        return {
          id: 'type-' + group,
          label: localize(typeLabelKeys[group]),
          ariaChecked: selected,
          ariaRole: 'menuitemradio',
          icon: selected ? <Check /> : typeIcons[group],
          onClick: () => onTypeChange(selected ? undefined : group),
        };
      }),
    },
    { separate: true },
    {
      id: 'intermediate',
      label: localize('com_files_show_intermediate'),
      ariaChecked: showIntermediate,
      icon: showIntermediate ? <Check /> : <FileCode />,
      onClick: () => onShowIntermediateChange(!showIntermediate),
    },
    { separate: true },
    {
      label: localize('com_ui_clear_filters'),
      icon: <RotateCcw />,
      disabled: activeFilterCount === 0,
      onClick: () => onTypeChange(undefined),
    },
  ];

  const icons: Record<FileListSortBy, React.ReactNode> = {
    updatedAt: <Calendar />,
    filename: <ArrowDownAZ />,
    bytes: <Weight />,
  };

  const sortItems = (
    [
      { id: 'updatedAt', order: 'desc', label: localize('com_ui_sort_newest') },
      { id: 'updatedAt', order: 'asc', label: localize('com_ui_sort_oldest') },
      { id: 'filename', order: 'asc', label: localize('com_ui_sort_a_z') },
      { id: 'filename', order: 'desc', label: localize('com_ui_sort_z_a') },
      { id: 'bytes', order: 'desc', label: localize('com_files_largest_first') },
      { id: 'bytes', order: 'asc', label: localize('com_files_smallest_first') },
    ] as const
  ).map(({ id, order, label }): MenuItemProps => {
    const checked = sortBy === id && sortOrder === order;
    return {
      icon: checked ? <Check /> : icons[id],
      id: id + order,
      label,
      ariaLabel: label,
      ariaChecked: checked,
      ariaRole: 'menuitemradio',
      onClick: () => onSortChange(id, order),
    };
  });

  return (
    <>
      <Menu
        active={activeFilterCount > 0}
        title={
          activeFilterCount
            ? localize('com_ui_filters_active', { count: activeFilterCount })
            : localize('com_files_filters')
        }
        icon={<ListFilter aria-hidden="true" className="size-4" />}
        items={filterItems}
      />
      <Menu
        title={localize('com_ui_sort')}
        icon={<ArrowUpDown aria-hidden="true" className="size-4" />}
        items={[
          { label: localize('com_ui_sort_updated'), groupItems: sortItems.slice(0, 2) },
          { label: localize('com_ui_name'), groupItems: sortItems.slice(2, 4) },
          { label: localize('com_ui_size'), groupItems: sortItems.slice(4, 6) },
        ]}
      />
    </>
  );
});
