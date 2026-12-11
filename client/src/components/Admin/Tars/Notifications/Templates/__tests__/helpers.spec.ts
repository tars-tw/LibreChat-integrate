import type { TTarsNotificationTemplate } from 'librechat-data-provider';
import { currentTemplates, isCustomized } from '../helpers';

const row = (
  id: string,
  event_code: string,
  flags: Pick<TTarsNotificationTemplate, 'is_system' | 'is_default'>,
) => ({ id, event_code, ...flags }) as TTarsNotificationTemplate;

const system = row('system.kb.zh-Hant', 'kb', { is_system: true, is_default: true });
const systemAside = row('system.kb.zh-Hant', 'kb', { is_system: true, is_default: false });
const custom = row('custom.kb.zh-Hant', 'kb', { is_system: false, is_default: true });
const otherSystem = row('system.ad.zh-Hant', 'ad', { is_system: true, is_default: true });

describe('currentTemplates', () => {
  it('picks the default template of each event', () => {
    const current = currentTemplates([systemAside, custom, otherSystem]);
    expect(current.get('kb')).toBe(custom);
    expect(current.get('ad')).toBe(otherSystem);
  });

  it('keeps the default whichever order pwc_tars lists them in', () => {
    expect(currentTemplates([custom, systemAside]).get('kb')).toBe(custom);
  });

  it('falls back to the system template when none is default', () => {
    expect(currentTemplates([systemAside]).get('kb')).toBe(systemAside);
  });

  it('marks only an admin template as customized', () => {
    expect(isCustomized(custom)).toBe(true);
    expect(isCustomized(system)).toBe(false);
    expect(isCustomized(undefined)).toBe(false);
  });
});
