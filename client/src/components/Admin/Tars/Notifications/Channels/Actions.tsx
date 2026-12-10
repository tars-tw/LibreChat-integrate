import { useId, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Pencil, Trash2, MoreHorizontal } from 'lucide-react';
import { Button, Switch, DropdownPopup } from '@librechat/client';
import type { MenuItemProps } from '~/common';
import { useLocalize } from '~/hooks';

export type PrimaryAction = { label: string; icon: React.ReactNode; onClick: () => void };

/**
 * A channel's controls in the list: its switch, the action it most likely needs
 * (test or verify) as a button, and editing and deleting under 「⋯」.
 */
export default function ChannelActions({
  enabled,
  busy,
  onToggle,
  primary,
  onEdit,
  onDelete,
}: {
  enabled: boolean;
  busy: boolean;
  onToggle: (checked: boolean) => void;
  primary: PrimaryAction;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const localize = useLocalize();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const more = localize('com_ui_more_options');

  const items: MenuItemProps[] = [
    {
      id: 'edit',
      label: localize('com_ui_edit'),
      icon: <Pencil aria-hidden />,
      onClick: onEdit,
    },
    { separate: true },
    {
      id: 'delete',
      label: localize('com_ui_delete'),
      icon: <Trash2 aria-hidden />,
      onClick: onDelete,
      className: 'text-text-destructive',
    },
  ];

  return (
    <div className="flex items-center gap-2">
      <Switch
        aria-label={localize('com_ui_tars_notif_channel_toggle')}
        checked={enabled}
        disabled={busy}
        onCheckedChange={onToggle}
      />
      <Button variant="outline" size="sm" onClick={primary.onClick}>
        {primary.icon}
        {primary.label}
      </Button>
      <DropdownPopup
        menuId={menuId}
        portal
        focusLoop
        unmountOnHide
        isOpen={menuOpen}
        setIsOpen={setMenuOpen}
        items={items}
        trigger={
          <Button variant="ghost" size="icon-button-sm" asChild aria-label={more} title={more}>
            <MenuButton>
              <MoreHorizontal className="size-4" aria-hidden />
            </MenuButton>
          </Button>
        }
      />
    </div>
  );
}
