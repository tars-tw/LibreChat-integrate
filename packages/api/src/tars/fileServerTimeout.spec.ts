jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import {
  getTarsFileServerTimeoutSeconds,
  parseFileServerTimeoutSeconds,
} from './fileServerTimeout';
import { invalidateTarsSysConfigCache } from './sysconfig';

const BASE_URL = 'http://tars.test';

const sysConfigRows = (rows: { key: string; value: string; status: string }[]) =>
  jest.spyOn(global, 'fetch').mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => rows,
  } as Response);

describe('parseFileServerTimeoutSeconds', () => {
  it('takes whole seconds as they are', () => {
    expect(parseFileServerTimeoutSeconds('300')).toBe(300);
    expect(parseFileServerTimeoutSeconds(' 90 ')).toBe(90);
  });

  it('stops a value out of range at the nearest bound, as nginx gives up at 600 seconds', () => {
    expect(parseFileServerTimeoutSeconds('10')).toBe(30);
    expect(parseFileServerTimeoutSeconds('-5')).toBe(30);
    expect(parseFileServerTimeoutSeconds('1000')).toBe(600);
  });

  it('waits five minutes for anything but a whole number', () => {
    for (const value of [undefined, '', 'DEFAULT', '1.5', 'abc', '60s']) {
      expect(parseFileServerTimeoutSeconds(value)).toBe(300);
    }
  });
});

describe('getTarsFileServerTimeoutSeconds', () => {
  beforeEach(() => {
    process.env.TARS_AUTH_URL = BASE_URL;
    invalidateTarsSysConfigCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.TARS_AUTH_URL;
    invalidateTarsSysConfigCache();
  });

  it('reads FILE_SERVER_TIMEOUT_SECONDS from sys_config', async () => {
    const fetchMock = sysConfigRows([
      { key: 'FILE_SERVER_TIMEOUT_SECONDS', value: '120', status: 'active' },
    ]);

    await expect(getTarsFileServerTimeoutSeconds()).resolves.toBe(120);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${BASE_URL}/api/settings/list_sys_configs`);
  });

  it('waits five minutes when the parameter is missing or inactive', async () => {
    sysConfigRows([{ key: 'FILE_SERVER_TIMEOUT_SECONDS', value: '120', status: 'inactive' }]);
    await expect(getTarsFileServerTimeoutSeconds()).resolves.toBe(300);

    invalidateTarsSysConfigCache();
    sysConfigRows([]);
    await expect(getTarsFileServerTimeoutSeconds()).resolves.toBe(300);
  });
});
