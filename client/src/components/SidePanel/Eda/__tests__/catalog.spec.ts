import type { TTarsEdaRule } from 'librechat-data-provider';
import {
  groupRules,
  orderIdOf,
  FIXED_LAST,
  orderToSave,
  movableOrder,
  unplacedRules,
  parsePageList,
  nameOfOrderId,
} from '../catalog';

const rule = (overrides: Partial<TTarsEdaRule>): TTarsEdaRule => ({
  rule: 'builtin:NFET',
  source: 'builtin',
  name: 'NFET',
  category: { style: 'vendor_a', kind: 'transistor' },
  enabled: true,
  ...overrides,
});

const library = rule({ rule: 'r1', source: 'library', name: 'aoi21', category: {} });

describe('schematic rule catalog', () => {
  it('prefixes a library rule in the recognition order', () => {
    expect(orderIdOf(library)).toBe('rule:r1');
    expect(orderIdOf(rule({}))).toBe('builtin:NFET');
    expect(nameOfOrderId('rule:r1', [library])).toBe('aoi21');
    expect(nameOfOrderId('rule:gone', [library])).toBe('rule:gone');
  });

  it('keeps the fixed tail and the markers out of what is saved', () => {
    const order = ['builtin:NFET', 'marker:GND', 'rule:r1', FIXED_LAST];
    expect(movableOrder(order)).toEqual(['builtin:NFET', 'marker:GND', 'rule:r1']);
    expect(orderToSave(order)).toEqual(['builtin:NFET', 'rule:r1']);
  });

  it('lists enabled library rules the order does not place', () => {
    const off = rule({ rule: 'r2', source: 'library', enabled: false });
    expect(unplacedRules([library, off, rule({})], ['builtin:NFET'])).toEqual(['rule:r1']);
    expect(unplacedRules([library], ['rule:r1'])).toEqual([]);
  });

  it('groups by style then kind, in the order the labels give, uncategorised last', () => {
    const groups = groupRules(
      [
        library,
        rule({}),
        rule({
          rule: 'builtin:RES',
          category: { style: 'vendor_a', kind: 'passive' },
          enabled: false,
        }),
      ],
      {
        styles: { vendor_a: 'Vendor A' },
        kinds: { passive: '被動元件', transistor: '電晶體' },
        kind_order: ['passive', 'transistor'],
      },
    );
    expect(groups.map((group) => group.label)).toEqual(['Vendor A', '']);
    expect(groups[0].kinds.map((kind) => kind.label)).toEqual(['被動元件', '電晶體']);
    expect(groups[0]).toMatchObject({ enabled: 1, total: 2 });
  });

  it('reads a page list, and tells an empty field from a wrong one', () => {
    expect(parsePageList('')).toBeNull();
    expect(parsePageList('3-5, 23')).toEqual([3, 4, 5, 23]);
    expect(parsePageList('5、3')).toEqual([3, 5]);
    expect(parsePageList('5-3')).toBeUndefined();
    expect(parsePageList('p3')).toBeUndefined();
  });
});
