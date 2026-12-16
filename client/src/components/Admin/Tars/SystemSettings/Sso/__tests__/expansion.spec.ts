import { act, renderHook } from '@testing-library/react';
import type { TTarsLdapTreeNode } from 'librechat-data-provider';
import {
  nodePath,
  orderLdapTree,
  containerPaths,
  searchLdapTree,
  useLdapTreeExpansion,
} from '../expansion';

const user = (account: string): TTarsLdapTreeNode => ({
  key: `CN=${account},DC=lab,DC=local`,
  label: `${account} - ${account.toUpperCase()}`,
  data: { type: 'user', sAMAccountName: account },
});

const container = (
  name: string,
  type: 'ou' | 'group',
  children: TTarsLdapTreeNode[],
): TTarsLdapTreeNode => ({
  key: `${type === 'ou' ? 'OU' : 'CN'}=${name},DC=lab,DC=local`,
  label: name,
  data: { type },
  children,
});

const amy = user('amy');
const ben = user('ben');
const dev = container('開發部', 'ou', [ben]);
const it_ = container('資訊處', 'ou', [amy, dev]);
const sales = container('業務部', 'ou', [user('cindy')]);
const group = container('全體員工', 'group', [amy, ben]);
const tree = [it_, sales, group];

const itPath = nodePath('', it_);
const devPath = nodePath(itPath, dev);

describe('orderLdapTree', () => {
  it('puts OUs and groups ahead of people at every level', () => {
    const [ordered] = orderLdapTree([it_]);
    expect(ordered.children?.map((node) => node.label)).toEqual(['開發部', 'amy - AMY']);
  });
});

describe('containerPaths', () => {
  it('opens only rows that hold an OU or a group, never a row of people alone', () => {
    expect(containerPaths(tree)).toEqual([itPath]);
  });
});

describe('searchLdapTree', () => {
  it('opens the way to every match and counts an account once', () => {
    const result = searchLdapTree(tree, 'ben');
    expect(result.matches).toBe(1);
    expect([...result.open]).toEqual(
      expect.arrayContaining([itPath, devPath, nodePath('', group)]),
    );
    expect(result.visible.has(nodePath(devPath, ben))).toBe(true);
    expect(result.visible.has(nodePath('', sales))).toBe(false);
  });

  it('keeps everything under a matching container visible', () => {
    const result = searchLdapTree(tree, '業務');
    expect(result.visible.has(nodePath(nodePath('', sales), sales.children![0]))).toBe(true);
  });

  it('does not match the domain in every DN', () => {
    expect(searchLdapTree(tree, 'lab').matches).toBe(0);
  });
});

describe('useLdapTreeExpansion', () => {
  it('starts collapsed, expands containers only, and collapses back', () => {
    const { result } = renderHook(() => useLdapTreeExpansion(tree, ''));
    expect(result.current.isOpen(itPath)).toBe(false);
    act(() => result.current.expandAll());
    expect(result.current.isOpen(itPath)).toBe(true);
    expect(result.current.isOpen(devPath)).toBe(false);
    expect(result.current.isOpen(nodePath('', group))).toBe(false);
    act(() => result.current.collapseAll());
    expect(result.current.isOpen(itPath)).toBe(false);
  });

  it('restores the browsing state once the search is cleared', () => {
    const { result, rerender } = renderHook(({ query }) => useLdapTreeExpansion(tree, query), {
      initialProps: { query: '' },
    });
    act(() => result.current.toggle(nodePath('', sales)));
    rerender({ query: 'ben' });
    expect(result.current.isOpen(devPath)).toBe(true);
    expect(result.current.isOpen(nodePath('', sales))).toBe(false);
    rerender({ query: '' });
    expect(result.current.isOpen(nodePath('', sales))).toBe(true);
    expect(result.current.isOpen(devPath)).toBe(false);
  });
});
