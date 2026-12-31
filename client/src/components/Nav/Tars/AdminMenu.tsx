import { Fragment } from 'react';
import * as Menu from '@ariakit/react/menu';
import { useNavigate } from 'react-router-dom';
import { useMenuEscape, dropdownRowClasses } from '@librechat/client';
import {
  Bell,
  Boxes,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Cog,
  Coins,
  Database,
  FolderOpen,
  Gauge,
  Globe,
  History,
  Info,
  KeyRound,
  KeySquare,
  List,
  LockKeyholeOpen,
  MessageSquareText,
  MessageSquareWarning,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
  UsersRound,
  Workflow,
  Wrench,
  Sparkles,
  Bot,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import useDirection, { inlineSide } from '~/hooks/Nav/useDirection';
import { useLocalize, useTarsAdminAccess } from '~/hooks';
import { cn } from '~/utils';

/**
 * A node of the pwc_tars administration menu. `key` is the stable identifier a
 * pwc_tars role stores in `sys_role.librechat_menu_keys` — deliberately not the
 * route or the translation key, so renaming either never invalidates a saved
 * permission set. Only leaves carry a `key`; a branch is shown when any of its
 * descendants is permitted.
 */
export type AdminMenuNode = {
  labelKey: TranslationKeys;
  icon: LucideIcon;
  key?: string;
  path?: string;
  /**
   * A page only a pwc_tars admin may use: its API answers admins alone, since it decides
   * who holds what (使用者 / 群組 / 權限, which would let a holder grant themselves more)
   * or holds system-wide settings and keys. A role cannot grant it, and a stored grant is
   * ignored.
   */
  adminOnly?: boolean;
  /**
   * Siblings that share a value sit together in their submenu, with a separator where the
   * value changes between two visible entries. Unset on every sibling means one group.
   */
  group?: string;
  children?: AdminMenuNode[];
};

export const ADMIN_MENU: AdminMenuNode[] = [
  {
    labelKey: 'com_ui_tars_nav_data_knowledge',
    icon: Database,
    children: [
      {
        labelKey: 'com_ui_tars_nav_kb_list',
        icon: List,
        key: 'kb.list',
        path: '/knowledge-bases',
      },
      {
        labelKey: 'com_ui_tars_nav_kb_schedule',
        icon: CalendarClock,
        key: 'kb.schedules',
        path: '/kb-schedules',
      },
      {
        labelKey: 'com_ui_tars_nav_datasource',
        icon: Boxes,
        children: [
          {
            labelKey: 'com_ui_tars_nav_app_db',
            icon: Server,
            key: 'datasource.databases',
            path: '/data-sources/databases',
          },
          {
            labelKey: 'com_ui_tars_nav_doc_groups',
            icon: FolderOpen,
            key: 'datasource.documents',
            path: '/data-sources/documents',
          },
          {
            labelKey: 'com_ui_tars_nav_websites',
            icon: Globe,
            key: 'datasource.websites',
            path: '/data-sources/websites',
          },
        ],
      },
    ],
  },
  {
    labelKey: 'com_ui_tars_nav_ai_design',
    icon: Sparkles,
    children: [
      {
        labelKey: 'com_ui_tars_nav_model_management',
        icon: Bot,
        key: 'admin.model_management',
        path: '/admin/models',
      },
      {
        labelKey: 'com_ui_tars_mcp_settings',
        icon: Wrench,
        key: 'admin.mcp_settings',
        path: '/mcp-settings',
      },
      {
        labelKey: 'com_ui_langflow',
        icon: Workflow,
        key: 'admin.langflow',
        path: '/workflow',
      },
    ],
  },
  {
    labelKey: 'com_ui_tars_nav_audit',
    icon: ClipboardList,
    children: [
      {
        labelKey: 'com_ui_tars_nav_audit_messages',
        icon: MessageSquareText,
        key: 'audit.messages',
        path: '/audit/messages',
      },
      {
        labelKey: 'com_ui_tars_nav_audit_operations',
        icon: History,
        key: 'audit.operations',
        path: '/audit/operations',
      },
      {
        labelKey: 'com_ui_tars_nav_audit_tokens',
        icon: Coins,
        key: 'audit.tokens',
        path: '/audit/tokens',
      },
      {
        labelKey: 'com_ui_tars_nav_audit_governance',
        icon: ShieldCheck,
        key: 'audit.governance',
        path: '/audit/governance',
      },
    ],
  },
  {
    labelKey: 'com_ui_tars_nav_users_permissions',
    icon: Users,
    children: [
      {
        labelKey: 'com_ui_tars_nav_users',
        icon: User,
        key: 'admin.users',
        adminOnly: true,
        path: '/admin/users',
      },
      {
        labelKey: 'com_ui_tars_nav_groups',
        icon: UsersRound,
        key: 'admin.groups',
        adminOnly: true,
        path: '/admin/groups',
      },
      {
        labelKey: 'com_ui_tars_nav_permissions',
        icon: KeyRound,
        key: 'admin.permissions',
        adminOnly: true,
        path: '/admin/permissions',
      },
    ],
  },
  {
    labelKey: 'com_ui_tars_nav_system_mgmt',
    icon: Cog,
    children: [
      {
        labelKey: 'com_ui_tars_nav_system_settings',
        icon: Settings,
        key: 'admin.system_settings',
        group: 'system',
        adminOnly: true,
        path: '/admin/system-settings',
      },
      {
        labelKey: 'com_ui_tars_sys_config',
        icon: SlidersHorizontal,
        key: 'admin.system_config',
        group: 'system',
        adminOnly: true,
        path: '/system-config',
      },
      {
        labelKey: 'com_ui_tars_nav_notifications',
        icon: Bell,
        key: 'admin.notifications',
        group: 'system',
        adminOnly: true,
        path: '/admin/notifications',
      },
      {
        labelKey: 'com_ui_tars_nav_file_decryption',
        icon: LockKeyholeOpen,
        key: 'admin.system_settings',
        group: 'system',
        adminOnly: true,
        path: '/admin/file-decryption',
      },
      {
        labelKey: 'com_ui_tars_nav_model_keys',
        icon: KeySquare,
        key: 'admin.model_keys',
        group: 'models',
        adminOnly: true,
        path: '/admin/model-keys',
      },
      {
        labelKey: 'com_ui_tars_nav_token_quotas',
        icon: Gauge,
        key: 'admin.token_quotas',
        group: 'models',
        path: '/admin/token-quotas',
      },
      {
        labelKey: 'com_ui_tars_nav_issues',
        icon: MessageSquareWarning,
        key: 'admin.issues',
        group: 'support',
        path: '/admin/issues',
      },
      {
        labelKey: 'com_ui_tars_nav_about',
        icon: Info,
        key: 'admin.about',
        group: 'support',
        path: '/admin/about',
      },
    ],
  },
];

/** Every permission-controlled admin entry, as one tree for the permission editor. */
export const ADMIN_MENU_TREE: AdminMenuNode[] = ADMIN_MENU;

/** Depth-first leaf keys of a menu tree — the values a role actually stores — optionally only the leaves `include` accepts. */
export function adminMenuLeafKeys(
  nodes: AdminMenuNode[] = ADMIN_MENU_TREE,
  include: (leaf: AdminMenuNode) => boolean = () => true,
): string[] {
  const keys: string[] = [];
  const walk = (items: AdminMenuNode[]) => {
    for (const item of items) {
      if (item.children?.length) {
        walk(item.children);
        continue;
      }
      if (item.key != null && include(item)) {
        keys.push(item.key);
      }
    }
  };
  walk(nodes);
  return keys;
}

/**
 * Every key the menu still offers. A role keeps whatever pwc_tars stored, including
 * keys of pages since removed (e.g. `admin.domains`), so readers filter through this.
 */
export const ADMIN_MENU_KEYS: ReadonlySet<string> = new Set(adminMenuLeafKeys());

/** Leaf keys of the pages only an admin may use ({@link AdminMenuNode.adminOnly}). */
export const ADMIN_ONLY_MENU_KEYS: ReadonlySet<string> = new Set(
  adminMenuLeafKeys(ADMIN_MENU_TREE, (leaf) => leaf.adminOnly === true),
);

/** The keys a role can actually grant: every offered key except the admin-only ones. */
export const GRANTABLE_MENU_KEYS: ReadonlySet<string> = new Set(
  [...ADMIN_MENU_KEYS].filter((key) => !ADMIN_ONLY_MENU_KEYS.has(key)),
);

/** The leaf keys one node covers — a leaf covers only itself. */
export function adminMenuNodeKeys(node: AdminMenuNode): string[] {
  if (node.children?.length) {
    return adminMenuLeafKeys(node.children);
  }
  return node.key == null ? [] : [node.key];
}

/**
 * Prunes a menu tree down to the nodes a given key predicate grants: a leaf
 * survives only when `hasKey(node.key)` is true, and a branch survives only
 * when at least one descendant does.
 */
export function filterMenuTree(
  nodes: AdminMenuNode[],
  hasKey: (key?: string | null) => boolean,
): AdminMenuNode[] {
  const filtered: AdminMenuNode[] = [];
  for (const node of nodes) {
    if (node.children?.length) {
      const children = filterMenuTree(node.children, hasKey);
      if (children.length > 0) {
        filtered.push({ ...node, children });
      }
      continue;
    }
    if (hasKey(node.key)) {
      filtered.push(node);
    }
  }
  return filtered;
}

export function SubmenuGroup({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  const submenuSide = inlineSide(useDirection(), 'end');
  const submenu = Menu.useMenuStore({ placement: `${submenuSide}-start` });
  const handleEscape = useMenuEscape(submenu);
  return (
    <Menu.MenuProvider store={submenu}>
      <Menu.MenuItem
        hideOnClick={false}
        render={
          <Menu.MenuButton className={cn(dropdownRowClasses, 'aria-expanded:bg-surface-hover')} />
        }
      >
        <Icon className="me-2 size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 text-start">{label}</span>
        <ChevronRight className="text-text-secondary h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
      </Menu.MenuItem>
      <Menu.Menu
        data-icon-motion-scope="account-menu"
        portal
        gutter={12}
        hideOnEscape={handleEscape}
        className="popover-ui popover-from-left z-[126] w-[min(15.25rem,90vw)]"
      >
        {children}
      </Menu.Menu>
    </Menu.MenuProvider>
  );
}

function AdminMenuSeparator() {
  return <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />;
}

function AdminMenuItem({ node, onNavigate }: { node: AdminMenuNode; onNavigate?: () => void }) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const label = localize(node.labelKey);
  const Icon = node.icon;

  if (node.children?.length) {
    return (
      <SubmenuGroup icon={Icon} label={label}>
        {node.children.map((child, index, siblings) => (
          <Fragment key={child.labelKey}>
            {index > 0 && child.group !== siblings[index - 1].group && <AdminMenuSeparator />}
            <AdminMenuItem node={child} onNavigate={onNavigate} />
          </Fragment>
        ))}
      </SubmenuGroup>
    );
  }

  return (
    <Menu.MenuItem
      onClick={() => {
        onNavigate?.();
        navigate(node.path ?? '/c/new');
      }}
      className={dropdownRowClasses}
    >
      <Icon className="me-2 size-4 shrink-0" aria-hidden="true" />
      {label}
    </Menu.MenuItem>
  );
}

/**
 * Hierarchical pwc_tars administration menu rendered inside the account menu.
 * A tars admin sees every entry; any other tars user sees only the branches
 * and leaves their role's granted menu keys cover.
 */
export default function AdminMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { isTarsAdmin, hasKey } = useTarsAdminAccess();
  const visibleMenu = isTarsAdmin ? ADMIN_MENU : filterMenuTree(ADMIN_MENU, hasKey);

  return (
    <>
      {visibleMenu.map((node) => (
        <Fragment key={node.labelKey}>
          <AdminMenuItem node={node} onNavigate={onNavigate} />
          {node.labelKey === 'com_ui_tars_nav_audit' && <AdminMenuSeparator />}
        </Fragment>
      ))}
    </>
  );
}
