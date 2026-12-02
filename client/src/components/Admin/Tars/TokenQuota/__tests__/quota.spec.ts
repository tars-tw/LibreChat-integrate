import { initialReportFilters, reportFiltersReady } from '../Report/Filters';
import { personalLimitApplies } from '../helpers';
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
