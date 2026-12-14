import { FileContext } from 'librechat-data-provider';
import type { TFile } from 'librechat-data-provider';
import { filterFileLibrary } from '../useFileLibrary';
import { formatListDate } from '~/utils';

const file = (file_id: string, context: FileContext, filename: string): TFile =>
  ({ file_id, context, filename }) as TFile;

const files = [
  file('upload', FileContext.message_attachment, 'q3.xlsx'),
  file('mine.py', FileContext.message_attachment, 'mine.py'),
  file('script', FileContext.execute_code, 'build.py'),
  file('deck', FileContext.execute_code, 'deck.pptx'),
];
const extensions = ['py', 'json'];
const ids = (list: TFile[]) => list.map((item) => item.file_id);

describe('filterFileLibrary', () => {
  it('hides generated working files and counts them', () => {
    const view = filterFileLibrary(files, {
      origin: 'all',
      showIntermediate: false,
      intermediateExtensions: extensions,
    });
    expect(ids(view.files)).toEqual(['upload', 'mine.py', 'deck']);
    expect(view.intermediate).toBe(1);
  });

  it('shows them once asked, still counting them', () => {
    const view = filterFileLibrary(files, {
      origin: 'generated',
      showIntermediate: true,
      intermediateExtensions: extensions,
    });
    expect(ids(view.files)).toEqual(['script', 'deck']);
    expect(view.intermediate).toBe(1);
  });

  it('counts nothing for uploads, whatever their extension', () => {
    const view = filterFileLibrary(files, {
      origin: 'uploaded',
      showIntermediate: false,
      intermediateExtensions: extensions,
    });
    expect(ids(view.files)).toEqual(['upload', 'mine.py']);
    expect(view.intermediate).toBe(0);
  });
});

describe('formatListDate', () => {
  const now = new Date(2026, 11, 14);

  it('drops the year within the current year', () => {
    expect(formatListDate(new Date(2026, 11, 14), 'zh-Hant', now)).toBe('12月14日');
  });

  it('keeps the year otherwise', () => {
    expect(formatListDate(new Date(2025, 0, 2), 'zh-Hant', now)).toBe('2025/1/2');
  });

  it('is empty for a missing or invalid date', () => {
    expect(formatListDate(undefined, 'en', now)).toBe('');
    expect(formatListDate('not a date', 'en', now)).toBe('');
  });
});
