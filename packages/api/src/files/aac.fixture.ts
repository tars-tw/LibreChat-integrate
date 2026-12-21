/** Builds small MP4 files with an AAC track, for tests that split one. */

const RATE = 16_000;
export const FRAMES_PER_SECOND = RATE / 1024;

const u32 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32BE(value, i * 4));
  return out;
};

const box = (type: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]);
};

const descriptor = (tag: number, body: Buffer): Buffer =>
  Buffer.concat([Buffer.from([tag, 0x80, 0x80, 0x80, body.length]), body]);

const frames = (seconds: number, bytes: number, fill: number): Buffer[] =>
  Array.from({ length: Math.round(seconds * FRAMES_PER_SECOND) }, () => Buffer.alloc(bytes, fill));

export const SPEECH = (seconds: number, fill = 0xaa): Buffer[] => frames(seconds, 200, fill);
export const PAUSE = (seconds: number, fill = 0xbb): Buffer[] => frames(seconds, 40, fill);
export const SILENCE = (seconds: number): Buffer[] => frames(seconds, 6, 0);

const videoTrack = (): Buffer =>
  box(
    'trak',
    box('mdia', box('minf', box('stbl', box('stsd', u32(0, 1), box('avc1', Buffer.alloc(78)))))),
  );

const audioTrack = (
  sizes: number[],
  chunkOffsets: number[],
  perChunk: number,
  quickTime: boolean,
): Buffer => {
  /** AAC-LC, 16 kHz, mono. */
  const specific = descriptor(0x05, Buffer.from([0x14, 0x08]));
  const decoder = descriptor(
    0x04,
    Buffer.concat([Buffer.from([0x40]), Buffer.alloc(12), specific]),
  );
  const esds = box('esds', u32(0), descriptor(0x03, Buffer.concat([Buffer.alloc(3), decoder])));
  /** Apple's recorders write a version 1 entry with `esds` inside `wave`. */
  const fields = Buffer.alloc(quickTime ? 44 : 28);
  fields.writeUInt16BE(quickTime ? 1 : 0, 8);
  const entry = box('mp4a', fields, quickTime ? box('wave', box('frma', u32(0)), esds) : esds);
  const last = sizes.length - perChunk * (chunkOffsets.length - 1);
  return box(
    'trak',
    box(
      'mdia',
      box(
        'minf',
        box(
          'stbl',
          box('stsd', u32(0, 1), entry),
          box('stsc', u32(0, 2, 1, perChunk, 1, chunkOffsets.length, last, 1)),
          box('stsz', u32(0, 0, sizes.length, ...sizes)),
          box('stco', u32(0, chunkOffsets.length, ...chunkOffsets)),
        ),
      ),
    ),
  );
};

/** An MP4 whose chunks of audio are interleaved with picture data, as a real recording's are. */
export const buildMp4 = (parts: Buffer[][], { quickTime = false } = {}): Buffer => {
  const all = parts.flat();
  const perChunk = 16;
  const ftyp = box('ftyp', Buffer.from('isom', 'latin1'), u32(0));
  const picture = Buffer.alloc(33, 0xee);
  const media: Buffer[] = [];
  const offsets: number[] = [];
  let at = ftyp.length + 8;
  for (let i = 0; i < all.length; i += perChunk) {
    media.push(picture);
    at += picture.length;
    offsets.push(at);
    for (const frame of all.slice(i, i + perChunk)) {
      media.push(frame);
      at += frame.length;
    }
  }
  const sizes = all.map((frame) => frame.length);
  return Buffer.concat([
    ftyp,
    box('mdat', ...media),
    box('moov', videoTrack(), audioTrack(sizes, offsets, perChunk, quickTime)),
  ]);
};
