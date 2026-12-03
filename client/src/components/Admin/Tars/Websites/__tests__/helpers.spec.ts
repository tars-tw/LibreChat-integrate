import {
  chunkProblem,
  storedChunk,
  toChunkInput,
  formatWebsiteTime,
  defaultChunkSettings,
} from '../helpers';

const settings = (chunkSize: string, chunkOverlap: string) => ({ chunkSize, chunkOverlap });

describe('chunkProblem', () => {
  it('accepts the defaults and both ends of the size range', () => {
    expect(chunkProblem(defaultChunkSettings)).toBeNull();
    expect(chunkProblem(settings('100', '99'))).toBeNull();
    expect(chunkProblem(settings('5000', '0'))).toBeNull();
  });

  it('flags a size outside 100–5000, blank or not a whole number', () => {
    expect(chunkProblem(settings('99', '0'))).toBe('size');
    expect(chunkProblem(settings('5001', '0'))).toBe('size');
    expect(chunkProblem(settings('', '50'))).toBe('size');
    expect(chunkProblem(settings('1000.5', '50'))).toBe('size');
  });

  it('flags an overlap that is blank, negative or not smaller than the size', () => {
    expect(chunkProblem(settings('1000', ''))).toBe('overlap');
    expect(chunkProblem(settings('1000', '-1'))).toBe('overlap');
    expect(chunkProblem(settings('500', '500'))).toBe('overlap');
  });
});

describe('toChunkInput', () => {
  it('sends numbers, zero overlap included', () => {
    expect(toChunkInput(settings(' 1200 ', '0'))).toEqual({ chunkSize: 1200, chunkOverlap: 0 });
  });
});

describe('storedChunk', () => {
  it('reads a site stored before overlap was recorded as split without one', () => {
    expect(storedChunk({ chunk_size: 64, chunk_overlap: null })).toEqual({
      chunkSize: 64,
      chunkOverlap: 0,
    });
  });

  it('has nothing to show for a site stored without settings', () => {
    expect(storedChunk({ chunk_size: null, chunk_overlap: null })).toBeNull();
  });
});

describe('formatWebsiteTime', () => {
  /** pwc_tars writes Taipei time with a `Z`; read as UTC it would shift by eight hours. */
  it('keeps the wall-clock time pwc_tars wrote', () => {
    expect(formatWebsiteTime('2026-12-03T12:05:10Z', 'zh-TW')).toContain('12:05:10');
  });

  it('shows nothing for a missing time', () => {
    expect(formatWebsiteTime(null, 'zh-TW')).toBe('');
  });
});
