import { formatTarsDuplicateStamp, tarsDuplicateAgentName } from './duplicate';

const now = new Date('2026-12-08T14:21:00Z');

describe('tarsDuplicateAgentName', () => {
  it('stamps the copy in the caller time zone, Taiwan style', () => {
    expect(tarsDuplicateAgentName('庫存驗證', { timeZone: 'Asia/Taipei', now })).toBe(
      '庫存驗證 (2026/12/08 22:21)',
    );
  });

  it('honors other time zones', () => {
    expect(tarsDuplicateAgentName('A', { timeZone: 'UTC', now })).toBe('A (2026/12/08 14:21)');
  });

  it('rolls the date over and writes midnight as 00', () => {
    const late = new Date('2026-12-08T16:05:00Z');
    expect(formatTarsDuplicateStamp(late, 'Asia/Taipei')).toBe('2026/12/09 00:05');
  });

  it.each([undefined, '', 'Mars/Base', 42 as unknown as string])(
    'falls back to the server time zone for %p',
    (timeZone) => {
      expect(tarsDuplicateAgentName('A', { timeZone, now })).toBe(
        `A (${formatTarsDuplicateStamp(now)})`,
      );
    },
  );
});
