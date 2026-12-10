/** `AdminMenu` and `~/hooks` import each other; loading the menu first needs the hooks stubbed. */
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

import { ADMIN_MENU_KEYS, ADMIN_ONLY_MENU_KEYS, GRANTABLE_MENU_KEYS } from '../AdminMenu';

describe('admin-only menu keys', () => {
  it('marks the pages only an admin may use', () => {
    expect([...ADMIN_ONLY_MENU_KEYS].sort()).toEqual(
      [
        'admin.users',
        'admin.groups',
        'admin.permissions',
        'admin.system_settings',
        'admin.system_config',
        'admin.model_keys',
        'admin.notifications',
      ].sort(),
    );
  });

  it('leaves every other page grantable: data sources, model management, audits, token quotas, issues', () => {
    expect(GRANTABLE_MENU_KEYS.size + ADMIN_ONLY_MENU_KEYS.size).toBe(ADMIN_MENU_KEYS.size);
    for (const key of [
      'kb.list',
      'kb.schedules',
      'datasource.databases',
      'datasource.documents',
      'datasource.websites',
      'admin.mcp_settings',
      'admin.langflow',
      'admin.about',
      'admin.model_management',
      'audit.messages',
      'audit.operations',
      'audit.tokens',
      'audit.governance',
      'admin.issues',
      'admin.token_quotas',
    ]) {
      expect(GRANTABLE_MENU_KEYS.has(key)).toBe(true);
    }
  });
});
