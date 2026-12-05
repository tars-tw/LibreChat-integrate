/** `AdminMenu` and `~/hooks` import each other; loading the menu first needs the hooks stubbed. */
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

import type { TTarsRoleDetail } from 'librechat-data-provider';
import { roleMenuKeys } from '../helpers';

const role = (keys: string | null) => ({ librechat_menu_keys: keys }) as TTarsRoleDetail;

describe('roleMenuKeys', () => {
  it('drops admin-only and removed pages, so a save clears them', () => {
    expect(roleMenuKeys(role('kb.list,admin.users,admin.domains,datasource.databases'))).toEqual([
      'kb.list',
      'datasource.databases',
    ]);
  });

  it('reads an unconfigured role as granting nothing', () => {
    expect(roleMenuKeys(role(null))).toEqual([]);
  });
});
