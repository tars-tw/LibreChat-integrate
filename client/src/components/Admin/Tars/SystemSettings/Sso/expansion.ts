import { useMemo, useState } from 'react';
import type { TTarsLdapTreeNode } from 'librechat-data-provider';

export type LdapNodeKind = 'user' | 'group' | 'ou';

/**
 * pwc_tars always tags a node's kind at `data.type`. The children-length guess
 * only covers the (unexpected) case where that field is missing.
 */
export const getNodeKind = (node: TTarsLdapTreeNode): LdapNodeKind => {
  const type = (node.data?.type ?? '').toLowerCase();
  if (type === 'user' || type === 'group' || type === 'ou') {
    return type;
  }
  return node.children?.length ? 'ou' : 'user';
};

/**
 * A node's place in the tree. The same DN shows up under several parents (an
 * account under its OU and each of its groups), so the key alone cannot say
 * which row was opened.
 */
export const nodePath = (parentPath: string, node: TTarsLdapTreeNode): string =>
  parentPath ? `${parentPath}\u0001${node.key}` : node.key;

/** OUs and groups ahead of people at every level, each side keeping pwc_tars's order. */
export const orderLdapTree = (nodes: TTarsLdapTreeNode[]): TTarsLdapTreeNode[] => {
  const containers: TTarsLdapTreeNode[] = [];
  const people: TTarsLdapTreeNode[] = [];
  for (const node of nodes) {
    const children = node.children?.length ? orderLdapTree(node.children) : node.children;
    (getNodeKind(node) === 'user' ? people : containers).push({ ...node, children });
  }
  return containers.concat(people);
};

/**
 * Rows that hold an OU or a group. Expanding all opens exactly these, so the
 * structure unfolds without listing anyone: a row holding only people stays shut.
 */
export const containerPaths = (nodes: TTarsLdapTreeNode[], parentPath = ''): string[] =>
  nodes.flatMap((node) => {
    const children = node.children ?? [];
    if (!children.some((child) => getNodeKind(child) !== 'user')) {
      return [];
    }
    const path = nodePath(parentPath, node);
    return [path, ...containerPaths(children, path)];
  });

export type LdapTreeSearch = {
  /** Rows to show: a match, an ancestor of one, or anything under a matching row. */
  visible: Set<string>;
  /** Ancestors of a match, opened so the match is on screen. */
  open: Set<string>;
  /** Distinct entries matched (an account under several parents counts once). */
  matches: number;
};

const matchesLabel = (node: TTarsLdapTreeNode, query: string): boolean =>
  node.label.toLowerCase().includes(query);

/**
 * One walk per query. Matches on the label only: every DN carries the domain
 * (`DC=lab,DC=local`), so matching the key made a search for the domain name
 * match, and open, the whole directory.
 */
export const searchLdapTree = (nodes: TTarsLdapTreeNode[], query: string): LdapTreeSearch => {
  const visible = new Set<string>();
  const open = new Set<string>();
  const matched = new Set<string>();

  const walk = (node: TTarsLdapTreeNode, parentPath: string, underMatch: boolean): boolean => {
    const path = nodePath(parentPath, node);
    const self = matchesLabel(node, query);
    if (self) {
      matched.add(node.key);
    }
    let below = false;
    for (const child of node.children ?? []) {
      below = walk(child, path, underMatch || self) || below;
    }
    if (below) {
      open.add(path);
    }
    if (self || below || underMatch) {
      visible.add(path);
    }
    return self || below;
  };

  for (const node of nodes) {
    walk(node, '', false);
  }
  return { visible, open, matches: matched.size };
};

const toggled = (set: Set<string>, path: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(path)) {
    next.add(path);
  }
  return next;
};

export type LdapTreeExpansion = {
  nodes: TTarsLdapTreeNode[];
  search: LdapTreeSearch | null;
  isOpen: (path: string) => boolean;
  isVisible: (path: string) => boolean;
  toggle: (path: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
  canExpand: boolean;
};

/**
 * Which rows are open. Starts with only the top level showing. A search opens
 * the way to its matches in a state of its own, so clearing the search puts
 * back whatever the admin had opened before; rows can still be opened and shut
 * while searching.
 */
export function useLdapTreeExpansion(
  source: TTarsLdapTreeNode[],
  query: string,
): LdapTreeExpansion {
  const nodes = useMemo(() => orderLdapTree(source), [source]);
  const containers = useMemo(() => containerPaths(nodes), [nodes]);
  const search = useMemo(() => (query ? searchLdapTree(nodes, query) : null), [nodes, query]);
  const [browseOpen, setBrowseOpen] = useState<Set<string>>(() => new Set());
  const [searchOpen, setSearchOpen] = useState<{ query: string; open: Set<string> } | null>(null);

  const activeSearchOpen = searchOpen?.query === query ? searchOpen.open : search?.open;
  const open = activeSearchOpen ?? browseOpen;
  const setOpen = (next: Set<string>) =>
    search == null ? setBrowseOpen(next) : setSearchOpen({ query, open: next });

  return {
    nodes,
    search,
    isOpen: (path) => open.has(path),
    isVisible: (path) => search == null || search.visible.has(path),
    toggle: (path) => setOpen(toggled(open, path)),
    expandAll: () => setOpen(new Set([...open, ...containers])),
    collapseAll: () => setOpen(new Set()),
    canExpand: nodes.some((node) => (node.children?.length ?? 0) > 0),
  };
}
