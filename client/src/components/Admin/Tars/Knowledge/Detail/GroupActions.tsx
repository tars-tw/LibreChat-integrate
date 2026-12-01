import { useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Button, DropdownPopup } from '@librechat/client';
import {
  Eye,
  Unlink,
  Download,
  RotateCw,
  RotateCcw,
  RefreshCcw,
  ShieldCheck,
  MoreHorizontal,
} from 'lucide-react';
import type { MenuItemProps } from '~/common';
import { useLocalize } from '~/hooks';

/**
 * One document group's actions: view and sync stay as icons, the rest open from 「⋯」 so the
 * row stays narrow enough to need no sideways scroll. Unlinking sits apart, last and in red.
 */
export default function GroupActions({
  menuId,
  isBusy,
  downloadsReady,
  onView,
  onSync,
  onSetLevel,
  onSetDownload,
  onReprocess,
  onRebuild,
  onUnlink,
}: {
  menuId: string;
  /** Another group-wide job is running, so the ones that start a job wait. */
  isBusy: boolean;
  downloadsReady: boolean;
  onView: () => void;
  onSync: () => void;
  onSetLevel: () => void;
  onSetDownload: () => void;
  onReprocess: () => void;
  onRebuild: () => void;
  onUnlink: () => void;
}) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const more = localize('com_ui_more_options');

  const items: MenuItemProps[] = [
    {
      id: 'level',
      label: localize('com_ui_tars_kb_level_set'),
      icon: <ShieldCheck aria-hidden />,
      onClick: onSetLevel,
    },
    {
      id: 'download',
      label: localize('com_ui_tars_kb_dl_set'),
      icon: <Download aria-hidden />,
      onClick: onSetDownload,
      disabled: !downloadsReady,
    },
    { separate: true },
    {
      id: 'reprocess',
      label: localize('com_ui_tars_kb_ds_reprocess_group'),
      icon: <RotateCw aria-hidden />,
      onClick: onReprocess,
      disabled: isBusy,
    },
    {
      id: 'rebuild',
      label: localize('com_ui_tars_kb_ds_rebuild'),
      icon: <RotateCcw aria-hidden />,
      onClick: onRebuild,
      disabled: isBusy,
    },
    { separate: true },
    {
      id: 'unlink',
      label: localize('com_ui_tars_kb_ds_unlink'),
      icon: <Unlink aria-hidden />,
      onClick: onUnlink,
      className: 'text-text-destructive',
    },
  ];

  return (
    <div className="flex justify-end">
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onView}
        aria-label={localize('com_ui_tars_kb_ds_view')}
        title={localize('com_ui_tars_kb_ds_view')}
      >
        <Eye className="text-accent-primary size-4" aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={isBusy}
        onClick={onSync}
        aria-label={localize('com_ui_tars_kb_ds_sync')}
        title={localize('com_ui_tars_kb_ds_sync')}
      >
        <RefreshCcw className="text-text-warning size-4" aria-hidden />
      </Button>
      <DropdownPopup
        menuId={menuId}
        portal
        focusLoop
        unmountOnHide
        isOpen={open}
        setIsOpen={setOpen}
        items={items}
        trigger={
          <Button variant="ghost" size="icon-xs" asChild aria-label={more} title={more}>
            <MenuButton>
              <MoreHorizontal className="size-4" aria-hidden />
            </MenuButton>
          </Button>
        }
      />
    </div>
  );
}
