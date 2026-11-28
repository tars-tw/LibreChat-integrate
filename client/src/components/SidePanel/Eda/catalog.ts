import type { TTarsEdaRule, TTarsEdaRuleCatalog } from 'librechat-data-provider';

/** The fallback recognition, which the engine always tries last. */
export const FIXED_LAST = 'builtin:BLACKBOX';

/** A rule's id in the recognition order: library rules carry a `rule:` prefix there. */
export const orderIdOf = (rule: TTarsEdaRule): string =>
  rule.source === 'library' ? `rule:${rule.rule}` : rule.rule;

export const ruleName = (rule: TTarsEdaRule): string => rule.name || rule.cellname || rule.rule;

export const nameOfOrderId = (orderId: string, rules: TTarsEdaRule[]): string => {
  const rule = rules.find((candidate) => orderIdOf(candidate) === orderId);
  return rule ? ruleName(rule) : orderId;
};

/** The entries a user may move: everything but the fixed tail. */
export const movableOrder = (order: string[]): string[] => order.filter((id) => id !== FIXED_LAST);

/** What `rule.order_set` takes: the engine places the fixed tail and the markers itself. */
export const orderToSave = (movable: string[]): string[] =>
  movable.filter((id) => id !== FIXED_LAST && !id.startsWith('marker:'));

/** Enabled library rules the order does not place yet; they only catch what nothing else does. */
export const unplacedRules = (rules: TTarsEdaRule[], order: string[]): string[] => {
  const placed = new Set(order);
  return rules
    .filter((rule) => rule.source === 'library' && rule.enabled)
    .map(orderIdOf)
    .filter((id) => !placed.has(id));
};

export const sameOrder = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

export interface RuleKindGroup {
  kind: string;
  label: string;
  rules: TTarsEdaRule[];
}

export interface RuleStyleGroup {
  style: string;
  label: string;
  kinds: RuleKindGroup[];
  enabled: number;
  total: number;
}

const rankIn = (order: string[], key: string): number => {
  if (!key) {
    return Number.MAX_SAFE_INTEGER;
  }
  const index = order.indexOf(key);
  return index === -1 ? order.length : index;
};

/** The catalog as the switches screen lists it: by drawing style, then by component kind. */
export const groupRules = (
  rules: TTarsEdaRule[],
  labels: TTarsEdaRuleCatalog['labels'],
): RuleStyleGroup[] => {
  const styleOrder = labels.style_order ?? Object.keys(labels.styles ?? {});
  const kindOrder = labels.kind_order ?? Object.keys(labels.kinds ?? {});
  const byStyle = new Map<string, Map<string, TTarsEdaRule[]>>();
  for (const rule of rules) {
    const style = rule.category.style ?? '';
    const kind = rule.category.kind ?? '';
    const kinds = byStyle.get(style) ?? new Map<string, TTarsEdaRule[]>();
    byStyle.set(style, kinds);
    kinds.set(kind, [...(kinds.get(kind) ?? []), rule]);
  }
  return [...byStyle.entries()]
    .sort(([a], [b]) => rankIn(styleOrder, a) - rankIn(styleOrder, b))
    .map(([style, kinds]) => {
      const kindGroups = [...kinds.entries()]
        .sort(([a], [b]) => rankIn(kindOrder, a) - rankIn(kindOrder, b))
        .map(([kind, kindRules]) => ({
          kind,
          label: labels.kinds?.[kind] ?? kind,
          rules: kindRules,
        }));
      const all = kindGroups.flatMap((group) => group.rules);
      return {
        style,
        label: labels.styles?.[style] ?? style,
        kinds: kindGroups,
        enabled: all.filter((rule) => rule.enabled).length,
        total: all.length,
      };
    });
};

export const matchesRule = (rule: TTarsEdaRule, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    [rule.name, rule.cellname, rule.rule].some((value) =>
      (value ?? '').toLowerCase().includes(needle),
    )
  );
};

/**
 * Pages as a user writes them (`3-5, 23`). `null` for an empty field, which means every
 * page; `undefined` when the text is not a page list.
 */
export const parsePageList = (text: string): number[] | null | undefined => {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const pages = new Set<number>();
  for (const part of trimmed.split(/[,，、\s]+/).filter(Boolean)) {
    const range = part.match(/^(\d+)[-~–](\d+)$/);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from < 1 || to < from || to - from > 5000) {
        return undefined;
      }
      for (let page = from; page <= to; page += 1) {
        pages.add(page);
      }
    } else if (/^\d+$/.test(part) && Number(part) >= 1) {
      pages.add(Number(part));
    } else {
      return undefined;
    }
  }
  return [...pages].sort((a, b) => a - b);
};
