import type {
  TTarsFileModifiedRange,
  TTarsFileSystemFileListing,
  TTarsDatasetFileSystemLink,
} from 'librechat-data-provider';
import type { Localize } from './helpers';

/** The update dates (`YYYY-MM-DD`) as the date inputs hold them; a blank side is open-ended. */
export type ModifiedRange = Required<TTarsFileModifiedRange>;

export const DATE_PRESETS = ['any', 'year1', 'year3', 'year5', 'custom'] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

/** The form's answer: the dates, and which choice they came from. */
export type ModifiedChoice = ModifiedRange & { preset: DatePreset };

/** What keeps a choice from being sent: `custom` picked with no date yet, or dates the wrong way round. */
export type ModifiedProblem = 'blank' | 'order';

const PRESET_YEARS: Partial<Record<DatePreset, number>> = { year1: 1, year3: 3, year5: 5 };

/** pwc_tars compares days in Taiwan, so a preset counts back from today there. */
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

const yearsAgo = (years: number, now: Date): string => {
  const day = new Date(now.getTime() + TAIPEI_OFFSET_MS);
  day.setUTCFullYear(day.getUTCFullYear() - years);
  return day.toISOString().slice(0, 10);
};

/** The dates alone: which preset gave them is the form's business. */
export const rangeOf = ({ modifiedFrom, modifiedTo }: ModifiedRange): ModifiedRange => ({
  modifiedFrom,
  modifiedTo,
});

export const hasDates = ({ modifiedFrom, modifiedTo }: ModifiedRange): boolean =>
  modifiedFrom !== '' || modifiedTo !== '';

export const sameRange = (a: ModifiedRange, b: ModifiedRange): boolean =>
  a.modifiedFrom === b.modifiedFrom && a.modifiedTo === b.modifiedTo;

export const recordedRange = (
  link: Pick<TTarsDatasetFileSystemLink, 'file_modified_from' | 'file_modified_to'>,
): ModifiedRange => ({
  modifiedFrom: link.file_modified_from ?? '',
  modifiedTo: link.file_modified_to ?? '',
});

/** Opens the form on dates already recorded, which are fixed ones whatever preset gave them. */
export const choiceOf = (range: ModifiedRange): ModifiedChoice => ({
  ...range,
  preset: hasDates(range) ? 'custom' : 'any',
});

export const ANY_DATE: ModifiedChoice = choiceOf({ modifiedFrom: '', modifiedTo: '' });

/** A preset fills in its start date; `custom` keeps the dates already there to edit. */
export const applyPreset = (
  preset: DatePreset,
  current: ModifiedRange,
  now: Date = new Date(),
): ModifiedChoice => {
  if (preset === 'custom') {
    return { ...rangeOf(current), preset };
  }
  const years = PRESET_YEARS[preset];
  return { preset, modifiedFrom: years != null ? yearsAgo(years, now) : '', modifiedTo: '' };
};

export const modifiedProblem = (choice: ModifiedChoice): ModifiedProblem | null => {
  if (choice.preset === 'custom' && !hasDates(choice)) {
    return 'blank';
  }
  const { modifiedFrom, modifiedTo } = choice;
  return modifiedFrom !== '' && modifiedTo !== '' && modifiedFrom > modifiedTo ? 'order' : null;
};

export const displayDay = (day: string): string => day.replace(/-/g, '/');

export const rangeLabel = (range: ModifiedRange, localize: Localize): string => {
  const from = displayDay(range.modifiedFrom);
  const to = displayDay(range.modifiedTo);
  if (from !== '' && to !== '') {
    return localize('com_ui_tars_kb_ds_modified_between', { 0: from, 1: to });
  }
  if (from !== '') {
    return localize('com_ui_tars_kb_ds_modified_since', { 0: from });
  }
  return to !== ''
    ? localize('com_ui_tars_kb_ds_modified_until', { 0: to })
    : localize('com_ui_any');
};

/** pwc_tars's ISO time to the minute, on Taiwan's clock whatever timezone the browser is in. */
export const modifiedStamp = (time: string | null | undefined): string =>
  time == null ? '—' : displayDay(time.slice(0, 16)).replace('T', ' ');

const isInside = (time: string | null, { modifiedFrom, modifiedTo }: ModifiedRange): boolean => {
  if (time == null) {
    return false;
  }
  const day = time.slice(0, 10);
  return (modifiedFrom === '' || day >= modifiedFrom) && (modifiedTo === '' || day <= modifiedTo);
};

export interface DatedFiles {
  files: string[];
  skippedByDate: number;
  skippedUnknownTime: number;
}

/**
 * The listed files the dates let in, and how many they leave out. pwc_tars drops a
 * file whose update time it cannot read, so this does too.
 */
export const filesInRange = (
  listing: TTarsFileSystemFileListing,
  range: ModifiedRange,
): DatedFiles => {
  if (!hasDates(range)) {
    return { files: listing.files, skippedByDate: 0, skippedUnknownTime: 0 };
  }
  const files = listing.files.filter((_, index) => isInside(listing.modifiedTimes[index], range));
  const unknown = listing.modifiedTimes.filter((time) => time == null).length;
  /** Files already held back by the server are not in `files`; otherwise its counts are of these same files. */
  const heldBack = listing.dateFiltered
    ? { byDate: listing.skippedByDate, unknown: listing.skippedUnknownTime }
    : { byDate: 0, unknown: 0 };
  return {
    files,
    skippedByDate: heldBack.byDate + listing.files.length - unknown - files.length,
    skippedUnknownTime: heldBack.unknown + unknown,
  };
};

const covers = (outer: ModifiedRange, inner: ModifiedRange): boolean =>
  (outer.modifiedFrom === '' || inner.modifiedFrom >= outer.modifiedFrom) &&
  (outer.modifiedTo === '' || (inner.modifiedTo !== '' && inner.modifiedTo <= outer.modifiedTo));

/**
 * Whether a listing read for the dates `asked` also answers for `range`: a folder read
 * whole does for any dates, one cut to the dates asked for only for days inside them,
 * and one that held too many files for no others.
 */
export const answersFor = (
  listing: Pick<TTarsFileSystemFileListing, 'tooMany' | 'dateFiltered'>,
  asked: ModifiedRange,
  range: ModifiedRange,
): boolean => {
  if (sameRange(asked, range)) {
    return true;
  }
  return !listing.tooMany && (!listing.dateFiltered || covers(asked, range));
};
