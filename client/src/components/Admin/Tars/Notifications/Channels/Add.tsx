import { useId, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Button, DropdownPopup } from '@librechat/client';
import { Mail, Plus, ChevronDown, ChevronRight, MessagesSquare } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { MenuItemProps } from '~/common';
import type { ChannelKind } from './Icon';
import { useLocalize } from '~/hooks';
import ChannelIcon from './Icon';

type AddProps = { onAddEmail: () => void; onAddTeams: () => void };

/** 「新增管道」: a Teams destination at any time, the SMTP account only while there is none. */
export function AddMenu({ hasEmail, onAddEmail, onAddTeams }: AddProps & { hasEmail: boolean }) {
  const localize = useLocalize();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);

  const items: MenuItemProps[] = [
    {
      id: 'email',
      label: localize(
        hasEmail ? 'com_ui_tars_notif_channel_email_set' : 'com_ui_tars_notif_card_email',
      ),
      icon: <Mail aria-hidden />,
      onClick: onAddEmail,
      disabled: hasEmail,
    },
    {
      id: 'teams',
      label: localize('com_ui_tars_notif_type_teams'),
      icon: <MessagesSquare aria-hidden />,
      onClick: onAddTeams,
    },
  ];

  return (
    <DropdownPopup
      menuId={menuId}
      portal
      focusLoop
      unmountOnHide
      isOpen={menuOpen}
      setIsOpen={setMenuOpen}
      items={items}
      trigger={
        <Button variant="submit" asChild>
          <MenuButton>
            <Plus className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_channel_add')}
            <ChevronDown className="icon-sm ml-1" aria-hidden />
          </MenuButton>
        </Button>
      }
    />
  );
}

const CHOICES: {
  kind: ChannelKind;
  titleKey: TranslationKeys;
  hintKey: TranslationKeys;
  actionKey: TranslationKeys;
}[] = [
  {
    kind: 'email',
    titleKey: 'com_ui_tars_notif_card_email',
    hintKey: 'com_ui_tars_notif_choice_email',
    actionKey: 'com_ui_tars_notif_smtp_add',
  },
  {
    kind: 'teams',
    titleKey: 'com_ui_tars_notif_type_teams',
    hintKey: 'com_ui_tars_notif_choice_teams',
    actionKey: 'com_ui_tars_notif_teams_add',
  },
];

/** Before any channel exists: the two kinds side by side, each a way to start. */
export function EmptyChoices({ onAddEmail, onAddTeams }: AddProps) {
  const localize = useLocalize();
  const onPick: Record<ChannelKind, () => void> = { email: onAddEmail, teams: onAddTeams };

  return (
    <div className="border-border-medium space-y-4 rounded-xl border border-dashed p-4 sm:p-6">
      <div>
        <p className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_notif_channels_empty_title')}
        </p>
        <p className="text-text-secondary text-sm">
          {localize('com_ui_tars_notif_channels_empty_hint')}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {CHOICES.map(({ kind, titleKey, hintKey, actionKey }) => (
          <button
            key={kind}
            type="button"
            onClick={onPick[kind]}
            className="border-border-light bg-surface-primary hover:bg-surface-hover focus-visible:ring-ring-primary flex items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <ChannelIcon kind={kind} />
            <span className="min-w-0 flex-1 space-y-1">
              <span className="text-text-primary block font-medium">{localize(titleKey)}</span>
              <span className="text-text-secondary block text-sm">{localize(hintKey)}</span>
              <span className="text-text-primary inline-flex items-center pt-1 text-sm font-medium">
                {localize(actionKey)}
                <ChevronRight className="icon-sm ml-0.5" aria-hidden />
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** With Teams set up but no SMTP account, rules choosing Email have nothing to send through. */
export function EmailMissing({ onAdd }: { onAdd: () => void }) {
  const localize = useLocalize();

  return (
    <div className="border-border-medium flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-dashed px-4 py-3">
      <div className="flex min-w-[12rem] flex-1 items-center gap-3">
        <ChannelIcon kind="email" />
        <p className="text-text-secondary text-sm">{localize('com_ui_tars_notif_smtp_empty')}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onAdd}>
        <Mail className="icon-sm mr-1" aria-hidden />
        {localize('com_ui_tars_notif_smtp_add')}
      </Button>
    </div>
  );
}
