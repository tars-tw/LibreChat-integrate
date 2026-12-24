import type { TTarsFileSystemFileListing } from 'librechat-data-provider';
import type { ModifiedRange } from '../dates';
import type { Localize } from '../helpers';
import {
  ANY_DATE,
  choiceOf,
  rangeLabel,
  answersFor,
  applyPreset,
  filesInRange,
  modifiedStamp,
  recordedRange,
  modifiedProblem,
} from '../dates';

const range = (modifiedFrom = '', modifiedTo = ''): ModifiedRange => ({ modifiedFrom, modifiedTo });

const localize = ((key: string, params?: Record<string, string>) =>
  params != null ? `${key} ${Object.values(params).join('|')}` : key) as Localize;

const listing = (
  times: Record<string, string | null>,
  overrides: Partial<TTarsFileSystemFileListing> = {},
): TTarsFileSystemFileListing => ({
  files: Object.keys(times),
  modifiedTimes: Object.values(times),
  dateFiltered: false,
  skippedByDate: 0,
  skippedUnknownTime: 0,
  folder: '',
  rootFolder: '',
  tooMany: false,
  stoppedBy: null,
  found: 0,
  limit: 1500,
  elapsedSeconds: 0,
  ...overrides,
});

describe('applyPreset', () => {
  it("counts back from today in Taiwan, whatever the browser's day is", () => {
    const lateInUtc = new Date('2026-12-23T16:30:00Z');
    expect(applyPreset('year1', range(), lateInUtc)).toEqual({
      preset: 'year1',
      ...range('2025-12-24'),
    });
    expect(applyPreset('year5', range('2016-01-01', '2020-01-01'), lateInUtc)).toEqual({
      preset: 'year5',
      ...range('2021-12-24'),
    });
  });

  it('lands on a day that exists when counting back from 29 February', () => {
    const leapDay = new Date('2028-02-29T04:00:00Z');
    expect(applyPreset('year1', range(), leapDay).modifiedFrom).toBe('2027-03-01');
  });

  it('keeps the dates to edit for custom, and clears them for any', () => {
    const dates = range('2016-01-01', '2020-01-01');
    expect(applyPreset('custom', dates)).toEqual({ preset: 'custom', ...dates });
    expect(applyPreset('any', dates)).toEqual(ANY_DATE);
  });
});

describe('recorded dates', () => {
  it('open the form as fixed dates, or as no limit', () => {
    const recorded = recordedRange({ file_modified_from: '2016-01-01', file_modified_to: null });
    expect(choiceOf(recorded)).toEqual({ preset: 'custom', ...range('2016-01-01') });
    expect(choiceOf(recordedRange({}))).toEqual(ANY_DATE);
  });

  it('read as a label for each side given', () => {
    expect(rangeLabel(range(), localize)).toBe('com_ui_any');
    expect(rangeLabel(range('2016-01-01'), localize)).toBe(
      'com_ui_tars_kb_ds_modified_since 2016/01/01',
    );
    expect(rangeLabel(range('', '2020-12-31'), localize)).toBe(
      'com_ui_tars_kb_ds_modified_until 2020/12/31',
    );
    expect(rangeLabel(range('2016-01-01', '2020-12-31'), localize)).toBe(
      'com_ui_tars_kb_ds_modified_between 2016/01/01|2020/12/31',
    );
  });
});

describe('modifiedProblem', () => {
  it('asks custom for a date and any two dates to run forwards', () => {
    expect(modifiedProblem(ANY_DATE)).toBeNull();
    expect(modifiedProblem({ preset: 'custom', ...range() })).toBe('blank');
    expect(modifiedProblem({ preset: 'custom', ...range('', '2020-01-01') })).toBeNull();
    expect(modifiedProblem({ preset: 'custom', ...range('2020-01-01', '2020-01-01') })).toBeNull();
    expect(modifiedProblem({ preset: 'custom', ...range('2020-01-02', '2020-01-01') })).toBe(
      'order',
    );
  });
});

describe('filesInRange', () => {
  const times = {
    'last-second.pdf': '2015-12-31T23:59:59+08:00',
    'first-second.pdf': '2016-01-01T00:00:00+08:00',
    'later.pdf': '2024-05-06T07:08:09+08:00',
    'no-time.pdf': null,
  };

  it('takes every file while no date is set, times or not', () => {
    expect(filesInRange(listing(times), range())).toEqual({
      files: Object.keys(times),
      skippedByDate: 0,
      skippedUnknownTime: 0,
    });
  });

  it('counts both days in, and files without a time apart', () => {
    expect(filesInRange(listing(times), range('2016-01-01'))).toEqual({
      files: ['first-second.pdf', 'later.pdf'],
      skippedByDate: 1,
      skippedUnknownTime: 1,
    });
    expect(filesInRange(listing(times), range('2015-12-31', '2016-01-01')).files).toEqual([
      'last-second.pdf',
      'first-second.pdf',
    ]);
  });

  /** A whole listing's own counts are for the dates it was read with, not the ones now set. */
  it('counts afresh in a folder read whole', () => {
    const read = listing(times, { skippedByDate: 3, skippedUnknownTime: 1 });
    expect(filesInRange(read, range('2016-01-01'))).toMatchObject({
      skippedByDate: 1,
      skippedUnknownTime: 1,
    });
  });

  it('adds to what the server held back from a crowded folder', () => {
    const read = listing(
      { 'a.pdf': '2020-01-01T00:00:00+08:00', 'b.pdf': '2024-01-01T00:00:00+08:00' },
      { dateFiltered: true, skippedByDate: 4210, skippedUnknownTime: 3 },
    );
    expect(filesInRange(read, range('2022-01-01'))).toEqual({
      files: ['b.pdf'],
      skippedByDate: 4211,
      skippedUnknownTime: 3,
    });
  });
});

describe('answersFor', () => {
  const asked = range('2016-01-01', '2020-12-31');

  it('lets a folder read whole answer for any dates', () => {
    expect(answersFor({ tooMany: false, dateFiltered: false }, asked, range())).toBe(true);
  });

  it.each([
    ['the same dates', asked, true],
    ['days inside', range('2018-01-01', '2019-01-01'), true],
    ['an earlier start', range('2015-12-31', '2020-12-31'), false],
    ['a later end', range('2016-01-01', '2021-01-01'), false],
    ['no start', range('', '2020-12-31'), false],
    ['no end', range('2016-01-01', ''), false],
  ])('holds a listing cut to its dates to those days: %s', (_case, wanted, expected) => {
    expect(answersFor({ tooMany: false, dateFiltered: true }, asked, wanted)).toBe(expected);
  });

  it('asks again whenever the dates change on one that held too many files', () => {
    const crowded = { tooMany: true, dateFiltered: false };
    expect(answersFor(crowded, asked, asked)).toBe(true);
    expect(answersFor(crowded, asked, range('2018-01-01', '2019-01-01'))).toBe(false);
  });
});

describe('modifiedStamp', () => {
  it("shows Taiwan's clock to the minute, and a dash without a time", () => {
    expect(modifiedStamp('2016-01-01T00:00:59+08:00')).toBe('2016/01/01 00:00');
    expect(modifiedStamp(null)).toBe('—');
    expect(modifiedStamp(undefined)).toBe('—');
  });
});
