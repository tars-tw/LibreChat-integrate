import React, { useContext } from 'react';
import * as Ariakit from '@ariakit/react';
import { ChevronDown } from 'lucide-react';
import { DropdownPopup } from '@librechat/client';
import type { TTarsWorkflowShareRole } from 'librechat-data-provider';
import type * as t from '~/common';
import { MenuContainerContext } from '~/components/Sharing/container';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export const WORKFLOW_SHARE_ROLES: TTarsWorkflowShareRole[] = ['viewer', 'editor', 'owner'];

export const WORKFLOW_ROLE_NAME_KEYS = {
  viewer: 'com_ui_role_viewer',
  editor: 'com_ui_role_editor',
  owner: 'com_ui_role_owner',
} as const;

const ROLE_DESCRIPTION_KEYS = {
  viewer: 'com_ui_langflow_share_role_viewer',
  editor: 'com_ui_langflow_share_role_editor',
  owner: 'com_ui_langflow_share_role_owner',
} as const;

/**
 * The Workflow share roles in the share dialog's role menu style. Its roles live in pwc_tars
 * rather than LibreChat's access roles, so the menu lists them itself.
 */
export default function WorkflowRolePicker({
  role,
  onChange,
  ariaLabel,
  className,
}: {
  role: TTarsWorkflowShareRole;
  onChange: (role: TTarsWorkflowShareRole) => void;
  ariaLabel: string;
  className?: string;
}) {
  const localize = useLocalize();
  const menuContainer = useContext(MenuContainerContext);
  const menuId = React.useId();
  const [isOpen, setIsOpen] = React.useState(false);

  const items: t.MenuItemProps[] = WORKFLOW_SHARE_ROLES.map((option) => ({
    id: option,
    label: localize(WORKFLOW_ROLE_NAME_KEYS[option]),
    onClick: () => {
      onChange(option);
      setIsOpen(false);
    },
    render: (props) => (
      <button {...props}>
        <div className="flex flex-col items-start gap-0.5 text-start">
          <span className="text-text-primary font-medium">
            {localize(WORKFLOW_ROLE_NAME_KEYS[option])}
          </span>
          <span className="text-text-secondary text-xs">
            {localize(ROLE_DESCRIPTION_KEYS[option])}
          </span>
        </div>
      </button>
    ),
  }));

  return (
    <div className={className}>
      <DropdownPopup
        menuId={`workflow-share-role-${menuId}`}
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        trigger={
          <Ariakit.MenuButton
            aria-label={ariaLabel}
            className={cn(
              'border-border-light hover:bg-surface-tertiary flex items-center justify-between gap-2 rounded-xl border bg-transparent px-3 py-2 text-sm transition-colors',
            )}
          >
            <span className="font-medium">{localize(WORKFLOW_ROLE_NAME_KEYS[role])}</span>
            <ChevronDown className="text-text-secondary h-4 w-4" aria-hidden="true" />
          </Ariakit.MenuButton>
        }
        items={items}
        className="w-[min(19rem,90vw)]"
        portal={menuContainer != null}
        portalElement={menuContainer}
      />
    </div>
  );
}
