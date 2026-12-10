import { useMemo, useState } from 'react';
import { disabledFillClasses } from '@librechat/client';
import { Lock, ChevronDown, ChevronRight } from 'lucide-react';
import type { AdminMenuNode } from '~/components/Nav/Tars/AdminMenu';
import {
  ADMIN_MENU_KEYS,
  ADMIN_MENU_TREE,
  adminMenuLeafKeys,
  adminMenuNodeKeys,
  GRANTABLE_MENU_KEYS,
} from '~/components/Nav/Tars/AdminMenu';
import { useLocalize } from '~/hooks';

/** labelKeys of every node with children, in tree order — the default (fully expanded) state. */
function branchLabelKeys(nodes: AdminMenuNode[]): string[] {
  const keys: string[] = [];
  const walk = (items: AdminMenuNode[]) => {
    for (const item of items) {
      if (item.children?.length) {
        keys.push(item.labelKey);
        walk(item.children);
      }
    }
  };
  walk(nodes);
  return keys;
}

function MenuNode({
  node,
  depth,
  locked,
  selected,
  expanded,
  onToggleSelect,
  onToggleExpand,
}: {
  node: AdminMenuNode;
  depth: number;
  locked: boolean;
  selected: Set<string>;
  expanded: Set<string>;
  onToggleSelect: (keys: string[], checked: boolean) => void;
  onToggleExpand: (labelKey: string) => void;
}) {
  const localize = useLocalize();
  const label = localize(node.labelKey);
  const Icon = node.icon;
  const nodeKeys = useMemo(() => adminMenuNodeKeys(node), [node]);
  const grantableKeys = useMemo(
    () => nodeKeys.filter((key) => GRANTABLE_MENU_KEYS.has(key)),
    [nodeKeys],
  );
  /** A locked (admin) role holds every page, admin-only ones included. */
  const keys = locked ? nodeKeys : grantableKeys;
  const checkedCount = locked ? keys.length : keys.filter((key) => selected.has(key)).length;
  const allChecked = keys.length > 0 && checkedCount === keys.length;
  const partial = checkedCount > 0 && !allChecked;
  const hasChildren = (node.children?.length ?? 0) > 0;
  const isOpen = expanded.has(node.labelKey);
  /** Nothing beneath it can be granted: every page here is admin-only. */
  const adminOnly = grantableKeys.length === 0;
  const muted = adminOnly && !locked;
  const blockedCursor = muted ? 'cursor-not-allowed' : 'cursor-default';
  const cursorClass = locked || adminOnly ? blockedCursor : 'cursor-pointer';

  return (
    <div>
      <div
        className={`group hover:bg-surface-hover flex items-center gap-1.5 rounded-md pr-2 ${
          allChecked && !locked ? 'bg-brand-primary-subtle/40' : ''
        }`}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(node.labelKey)}
            aria-expanded={isOpen}
            aria-label={isOpen ? localize('com_ui_collapse') : localize('com_ui_expand')}
            className="text-text-secondary hover:text-text-primary flex h-6 w-5 shrink-0 items-center justify-center"
          >
            {isOpen ? (
              <ChevronDown className="icon-sm" aria-hidden="true" />
            ) : (
              <ChevronRight className="icon-sm" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="h-6 w-5 shrink-0" aria-hidden="true" />
        )}

        <label
          className={`flex min-w-0 flex-1 items-center gap-2 py-1 text-sm ${cursorClass}`}
          title={muted ? localize('com_ui_tars_roles_menus_admin_only_hint') : undefined}
        >
          <input
            type="checkbox"
            className={`border-border-xheavy text-brand-primary focus-visible:ring-text-primary h-4 w-4 shrink-0 rounded-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 ${disabledFillClasses}`}
            checked={allChecked}
            disabled={locked || adminOnly}
            ref={(input) => {
              if (input) {
                input.indeterminate = partial;
              }
            }}
            onChange={() => onToggleSelect(keys, !allChecked)}
          />
          {Icon && <Icon className="icon-sm text-text-secondary shrink-0" aria-hidden="true" />}
          <span
            className={`truncate ${muted ? 'text-text-secondary' : 'text-text-primary'} ${
              depth === 0 ? 'font-medium' : ''
            }`}
          >
            {label}
          </span>
          {adminOnly && (
            <span className="bg-surface-tertiary text-text-secondary ml-auto shrink-0 rounded px-1.5 py-0.5 text-xs">
              {localize('com_ui_tars_roles_menus_admin_only')}
            </span>
          )}
          {hasChildren && !adminOnly && (
            <span
              className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-xs tabular-nums ${
                allChecked ? 'bg-brand-primary-subtle text-brand-primary' : 'text-text-secondary'
              }`}
            >
              {checkedCount}/{keys.length}
            </span>
          )}
        </label>
      </div>

      {hasChildren && isOpen && (
        <div className="border-border-light ml-[0.6rem] border-l pl-3">
          {node.children?.map((child) => (
            <MenuNode
              key={child.labelKey}
              node={child}
              depth={depth + 1}
              locked={locked}
              selected={selected}
              expanded={expanded}
              onToggleSelect={onToggleSelect}
              onToggleExpand={onToggleExpand}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Checkbox tree over the LibreChat admin menu. Only leaves are stored, and an
 * admin-only leaf cannot be granted, so it shows disabled and tagged; a branch
 * is a convenience toggle for everything beneath it and renders indeterminate
 * when its descendants are partly selected. Branches collapse independently so
 * a large menu stays scannable, and each branch's own row keeps showing its
 * selected/total count even while collapsed. Inside a height-capped flex column
 * the list takes the remaining space and scrolls on its own. A `locked` tree is
 * the admin role's: it holds every page by being admin, so the tree shows all of
 * them checked and offers nothing to change.
 */
export default function MenuTree({
  locked = false,
  selected,
  onChange,
}: {
  locked?: boolean;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const localize = useLocalize();
  const allKeys = useMemo(
    () => adminMenuLeafKeys().filter((key) => GRANTABLE_MENU_KEYS.has(key)),
    [],
  );
  const allBranchKeys = useMemo(() => branchLabelKeys(ADMIN_MENU_TREE), []);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(allBranchKeys));

  const allSelected = allKeys.length > 0 && allKeys.every((key) => selected.has(key));
  const isFullyExpanded = allBranchKeys.every((key) => expanded.has(key));

  const handleToggleSelect = (keys: string[], checked: boolean) => {
    const next = new Set(selected);
    for (const key of keys) {
      if (checked) {
        next.add(key);
      } else {
        next.delete(key);
      }
    }
    onChange(next);
  };

  const handleToggleExpand = (labelKey: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(labelKey)) {
        next.delete(labelKey);
      } else {
        next.add(labelKey);
      }
      return next;
    });
  };

  const toggleExpandAll = () => setExpanded(isFullyExpanded ? new Set() : new Set(allBranchKeys));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-baseline gap-2">
          <span className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_roles_menus')}
          </span>
          <span className="text-text-secondary text-xs">
            {locked
              ? localize('com_ui_tars_roles_menus_admin_all', { count: ADMIN_MENU_KEYS.size })
              : localize('com_ui_tars_roles_menus_selected', { count: selected.size })}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={toggleExpandAll}
            className="text-text-secondary hover:text-text-primary underline-offset-2 hover:underline"
          >
            {isFullyExpanded
              ? localize('com_ui_tars_roles_menus_collapse_all')
              : localize('com_ui_tars_roles_menus_expand_all')}
          </button>
          {!locked && (
            <button
              type="button"
              onClick={() => onChange(allSelected ? new Set() : new Set(allKeys))}
              className="text-text-secondary hover:text-text-primary underline-offset-2 hover:underline"
            >
              {allSelected
                ? localize('com_ui_tars_roles_menus_clear')
                : localize('com_ui_tars_roles_menus_all')}
            </button>
          )}
        </div>
      </div>
      {locked && (
        <p className="bg-surface-secondary text-text-secondary flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs">
          <Lock className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{localize('com_ui_tars_roles_menus_admin_locked')}</span>
        </p>
      )}
      <div className="border-border-light min-h-40 flex-1 overflow-y-auto rounded-lg border p-2">
        {ADMIN_MENU_TREE.map((node) => (
          <MenuNode
            key={node.labelKey}
            node={node}
            depth={0}
            locked={locked}
            selected={selected}
            expanded={expanded}
            onToggleSelect={handleToggleSelect}
            onToggleExpand={handleToggleExpand}
          />
        ))}
      </div>
      {!locked && (
        <div className="text-text-secondary space-y-0.5 text-xs">
          <p>{localize('com_ui_tars_roles_menus_hint')}</p>
          <p>{localize('com_ui_tars_roles_menus_admin_only_hint')}</p>
        </div>
      )}
    </div>
  );
}
