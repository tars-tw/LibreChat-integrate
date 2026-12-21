import { PAUSE, SPEECH, SILENCE, buildMp4, FRAMES_PER_SECOND } from './aac.fixture';
import { splitMp4Audio } from './aac';

/** Reads ADTS back the way a decoder would, by its headers alone. */
const readAdts = (data: Buffer) => {
  const frames: Buffer[] = [];
  for (let at = 0; at < data.length; ) {
    expect(data.readUInt16BE(at)).toBe(0xfff1);
    expect((data[at + 2] >> 2) & 0xf).toBe(8);
    expect(((data[at + 2] & 1) << 2) | (data[at + 3] >> 6)).toBe(1);
    const length = ((data[at + 3] & 3) << 11) | (data[at + 4] << 3) | (data[at + 5] >> 5);
    frames.push(data.subarray(at + 7, at + length));
    at += length;
  }
  return frames;
};

describe('splitMp4Audio', () => {
  it.each([
    ['an MP4', false],
    ['a QuickTime-style recording', true],
  ])('takes the soundtrack of %s out frame for frame, leaving the pictures', (_, quickTime) => {
    const speech = [...SPEECH(10, 1), ...SPEECH(10, 2)];
    const segments = splitMp4Audio(buildMp4([speech], { quickTime }), 60) ?? [];
    expect(segments).toHaveLength(1);
    expect(Buffer.concat(readAdts(segments[0])).equals(Buffer.concat(speech))).toBe(true);
  });

  it('loses no speech between segments and keeps each within the limit', () => {
    const speech = Array.from({ length: 200 }, (_, second) => SPEECH(1, second)).flat();
    const segments = (splitMp4Audio(buildMp4([speech]), 60) ?? []).map(readAdts);
    expect(segments.length).toBeGreaterThan(3);
    for (const frames of segments) {
      expect(frames.length).toBeLessThanOrEqual(60 * FRAMES_PER_SECOND);
    }
    expect(Buffer.concat(segments.flat()).equals(Buffer.concat(speech))).toBe(true);
  });

  it('cuts at a pause near the end of a segment', () => {
    const segments = splitMp4Audio(buildMp4([SPEECH(50, 1), PAUSE(1), SPEECH(50, 2)]), 60) ?? [];
    const [first, second] = segments.map(readAdts);
    expect(first.some((frame) => frame[0] === 2)).toBe(false);
    expect(second.some((frame) => frame[0] === 1)).toBe(false);
  });

  it('drops long digital silence and keeps short pauses', () => {
    const segments =
      splitMp4Audio(buildMp4([SPEECH(5), SILENCE(2), SPEECH(5), SILENCE(3000)]), 60) ?? [];
    expect(segments).toHaveLength(1);
    expect(readAdts(segments[0])).toHaveLength(
      SPEECH(5).length + SILENCE(2).length + SPEECH(5).length,
    );
    expect(splitMp4Audio(buildMp4([SILENCE(60)]), 60)).toEqual([]);
  });

  it('leaves anything it cannot read whole to the caller', () => {
    const mp4 = buildMp4([SPEECH(10)]);
    expect(splitMp4Audio(Buffer.from('RIFF....WAVE'), 60)).toBeUndefined();
    expect(splitMp4Audio(Buffer.alloc(0), 60)).toBeUndefined();
    expect(splitMp4Audio(mp4.subarray(0, mp4.length - 20), 60)).toBeUndefined();
    /** A fragmented recording lists no samples in its header. */
    expect(splitMp4Audio(buildMp4([]), 60)).toBeUndefined();
  });

  it('refuses a sample table that points outside the file', () => {
    const mp4 = buildMp4([SPEECH(10)]);
    const stco = mp4.indexOf('stco', 0, 'latin1');
    mp4.writeUInt32BE(mp4.length - 10, stco + 12);
    expect(splitMp4Audio(mp4, 60)).toBeUndefined();
  });

  it('never throws on a damaged header', () => {
    const mp4 = buildMp4([SPEECH(3)]);
    const moov = mp4.indexOf('moov', 0, 'latin1');
    for (let at = moov; at < mp4.length; at++) {
      const damaged = Buffer.from(mp4);
      damaged[at] = 0xff;
      expect(() => splitMp4Audio(damaged, 60)).not.toThrow();
    }
  });
});
