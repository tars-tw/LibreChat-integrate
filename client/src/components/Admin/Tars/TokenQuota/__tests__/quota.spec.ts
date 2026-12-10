import { initialReportFilters, reportFiltersReady, recentPersonFilters } from '../Report/Filters';
import { quotaPerson, rowProviderUsage, personalLimitApplies } from '../helpers';
import { presetRange } from '../../Audit/helpers';
import { readableLimit } from '../LimitInput';
import { quotaState } from '../Provider';

describe('quotaState', () => {
  it('reads a spend against its ceiling by the warning share', () => {
    expect(quotaState(50, 100, 0.8)).toEqual({ state: 'ok', percent: 50 });
    expect(quotaState(80, 100, 0.8)).toEqual({ state: 'warning', percent: 80 });
    expect(quotaState(120, 100, 0.8)).toEqual({ state: 'exceeded', percent: 120 });
  });

  it('defaults the warning share to 80% and treats no ceiling as uncapped', () => {
    expect(quotaState(85, 100, null).state).toBe('warning');
    expect(quotaState(10, null, 0.8)).toEqual({ state: 'unlimited', percent: null });
    expect(quotaState(10, -1, 0.8)).toEqual({ state: 'unlimited', percent: null });
  });
});

describe('readableLimit', () => {
  it('reads a ceiling the way people say it, and nothing for an empty field', () => {
    expect(readableLimit('3000000', 'en')).toBe('3M');
    expect(readableLimit('', 'en')).toBeNull();
    expect(readableLimit('abc', 'en')).toBeNull();
  });
});

describe('reportFiltersReady', () => {
  it('needs a real range, and a pick for a narrowed scope', () => {
    const base = initialReportFilters();
    expect(reportFiltersReady(base)).toBe(true);
    expect(reportFiltersReady({ ...base, start: '2026-12-02', end: '2026-12-01' })).toBe(false);
    expect(reportFiltersReady({ ...base, scope: 'groups' })).toBe(false);
    expect(reportFiltersReady({ ...base, scope: 'groups', groupIds: ['1'] })).toBe(true);
    expect(reportFiltersReady({ ...base, scope: 'person' })).toBe(false);
    expect(
      reportFiltersReady({
        ...base,
        scope: 'person',
        person: {
          id: '3',
          username: 'ada',
          display_name: null,
          email: null,
          allowed_domains: [],
          group_id: null,
        },
      }),
    ).toBe(true);
  });
});

describe('personalLimitApplies', () => {
  it('applies a personal ceiling only above the system default, -1 being the highest', () => {
    expect(personalLimitApplies(222200, -1)).toBe(false);
    expect(personalLimitApplies(1000, 3000000)).toBe(false);
    expect(personalLimitApplies(5000000, 3000000)).toBe(true);
    expect(personalLimitApplies(-1, 3000000)).toBe(true);
    expect(personalLimitApplies(1000, null)).toBe(true);
    expect(personalLimitApplies(null, null)).toBe(false);
  });
});

describe('last 30 days on a quota row', () => {
  const usage = {
    user_id: '3',
    log_count: 4,
    total_tokens: 1234,
    usage_by_provider: { openai: 1000, gemini: 200, anthropic: 0, other: 34 },
  };

  it("reads the row's own provider, never the person's total", () => {
    expect(rowProviderUsage(usage, 'openai')).toBe(1000);
    expect(rowProviderUsage(usage, 'gemini')).toBe(200);
    expect(rowProviderUsage(usage, 'anthropic')).toBe(0);
  });

  it('has nothing to read for an unread person or a provider not split out', () => {
    expect(rowProviderUsage(undefined, 'openai')).toBeUndefined();
    expect(rowProviderUsage(usage, 'other')).toBeUndefined();
    expect(rowProviderUsage(usage, null)).toBeUndefined();
  });

  it("turns a quota's owner into the report's person, and a row without one into nothing", () => {
    const row = {
      user_id: '3',
      username: 'ada',
      display_name: 'Ada',
      email: 'ada@example.com',
      user_group_id: 'g1,g2',
    } as Parameters<typeof quotaPerson>[0];
    expect(quotaPerson(row)).toEqual({
      id: '3',
      username: 'ada',
      display_name: 'Ada',
      email: 'ada@example.com',
      allowed_domains: [],
      group_id: 'g1,g2',
    });
    expect(quotaPerson({ ...row, user_id: null })).toBeNull();
  });

  it("opens the report on that person's last 30 days, ready to search", () => {
    const person = quotaPerson({ user_id: '3' } as Parameters<typeof quotaPerson>[0]);
    const filters = recentPersonFilters(person!);
    expect(filters).toEqual({ ...presetRange('month30'), scope: 'person', groupIds: [], person });
    expect(reportFiltersReady(filters)).toBe(true);
  });
});
