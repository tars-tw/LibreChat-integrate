import { useMemo } from 'react';
import { Lock, Star } from 'lucide-react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { TTarsRoleDetail } from 'librechat-data-provider';
import type { AdminMenuNode } from '~/components/Nav/Tars/AdminMenu';
import type { RoleUsage } from './helpers';
import {
  ADMIN_MENU_KEYS,
  ADMIN_MENU_TREE,
  adminMenuNodeKeys,
} from '~/components/Nav/Tars/AdminMenu';
import { isRoleEnabled, roleMenuKeys } from './helpers';
import { formatDateTime } from '../Users/helpers';
import { StatusBadge } from '../Users/Fields';
import { useLocalize } from '~/hooks';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-text-secondary text-xs font-medium">{label}</p>
      <div className="text-text-primary mt-0.5 text-sm">{children}</div>
    </div>
  );
}

/** The permitted leaves of one branch, rendered only when the branch has any. */
function GrantedBranch({ node, granted }: { node: AdminMenuNode; granted: Set<string> }) {
  const localize = useLocalize();
  const permitted = adminMenuNodeKeys(node).filter((key) => granted.has(key));
  if (permitted.length === 0) {
    return null;
  }

  return (
    <div className="py-0.5">
      <p className="text-text-primary text-sm font-medium">{localize(node.labelKey)}</p>
      {node.children?.length != null && node.children.length > 0 && (
        <div className="pl-4">
          {node.children.map((child) => (
            <GrantedBranch key={child.labelKey} node={child} granted={granted} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function RoleDetailsModal({
  role,
  usage,
  locale,
  onOpenChange,
}: {
  role: TTarsRoleDetail;
  usage: RoleUsage;
  locale: string;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const isAdminRole = role.is_admin_role === true;
  /** An admin role opens every page by being admin, whatever it stores. */
  const granted = useMemo(
    () => (isAdminRole ? new Set(ADMIN_MENU_KEYS) : new Set(roleMenuKeys(role))),
    [isAdminRole, role],
  );

  return (
    <OGDialog open={true} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={role.name}
        showCloseButton={true}
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={localize('com_ui_description')}>{role.description || '—'}</Field>
              <Field label={localize('com_ui_tars_users_status')}>
                <StatusBadge active={isRoleEnabled(role)} />
              </Field>
              <Field label={localize('com_ui_tars_roles_is_default')}>
                {role.is_default_role ? (
                  <Star className="icon-sm text-yellow-500" aria-hidden="true" />
                ) : (
                  localize('com_ui_no')
                )}
              </Field>
              <Field label={localize('com_ui_tars_roles_usage_users')}>{usage.users}</Field>
              <Field label={localize('com_ui_tars_roles_usage_groups')}>{usage.groups}</Field>
              <Field label={localize('com_ui_tars_users_created_at')}>
                {formatDateTime(role.created_at, locale) || '—'}
              </Field>
            </div>

            <div>
              <p className="text-text-secondary mb-1 text-xs font-medium">
                {localize('com_ui_tars_roles_menus')}
              </p>
              {isAdminRole && (
                <p className="bg-surface-secondary text-text-secondary mb-2 flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs">
                  <Lock className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                  <span>{localize('com_ui_tars_roles_menus_admin_locked')}</span>
                </p>
              )}
              <div className="border-border-light rounded-lg border p-3">
                {ADMIN_MENU_TREE.map((node) => (
                  <GrantedBranch key={node.labelKey} node={node} granted={granted} />
                ))}
                {granted.size === 0 && (
                  <p className="text-text-secondary text-sm">
                    {localize('com_ui_tars_roles_menus_none')}
                  </p>
                )}
              </div>
            </div>
          </div>
        }
      />
    </OGDialog>
  );
}
