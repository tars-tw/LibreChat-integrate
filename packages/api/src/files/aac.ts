/** ISO/IEC 14496-3 samplingFrequencyIndex → Hz. */
const SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];
const SAMPLES_PER_FRAME = 1024;
const ADTS_HEADER_BYTES = 7;
/** An ADTS header stores the frame length, header included, in 13 bits. */
const MAX_FRAME_BYTES = 0x1fff - ADTS_HEADER_BYTES;
/** About 24 hours at 48 kHz; past it the sample table is not worth trusting. */
const MAX_FRAMES = 4_000_000;
/** Speech never codes this low; an encoder's digital silence does. */
const SILENT_BITS_PER_SECOND = 4_000;
/** Shorter pauses are part of speech and stay. */
const SILENT_RUN_SECONDS = 3;
/** How far back from a full segment to look for a pause to cut at. */
const CUT_SEARCH_SECONDS = 20;
const CUT_WINDOW_SECONDS = 0.3;

/** Fixed fields ahead of an `mp4a` entry's boxes, by version: 1 and 2 are QuickTime's. */
const SOUND_ENTRY_BYTES: Record<number, number | undefined> = { 0: 28, 1: 44, 2: 64 };

interface Box {
  start: number;
  end: number;
}

interface AacFormat {
  profile: number;
  rateIndex: number;
  channels: number;
}

interface AacTrack extends AacFormat {
  offsets: number[];
  sizes: number[];
}

function* boxes(data: Buffer, { start, end }: Box): Generator<Box & { type: string }> {
  let at = start;
  while (at + 8 <= end) {
    let size = data.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) return;
      size = Number(data.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) return;
    yield { type: data.toString('latin1', at + 4, at + 8), start: at + header, end: at + size };
    at += size;
  }
}

function findBox(data: Buffer, parent: Box, ...path: string[]): Box | undefined {
  let current: Box | undefined = parent;
  for (const type of path) {
    let next: Box | undefined;
    for (const box of boxes(data, current)) {
      if (box.type === type) {
        next = box;
        break;
      }
    }
    if (!next) return undefined;
    current = next;
  }
  return current;
}

/** The payload of the first descriptor with `tag`, and where it ends. */
function readDescriptor(data: Buffer, at: number, end: number, tag: number): Box | undefined {
  if (at >= end || data[at] !== tag) return undefined;
  let length = 0;
  let cursor = at + 1;
  for (let i = 0; i < 4 && cursor < end; i++) {
    const byte = data[cursor++];
    length = (length << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return cursor + length <= end ? { start: cursor, end: cursor + length } : undefined;
}

/** AAC-LC, or HE-AAC as its LC core (decoders find SBR on their own). Anything else is refused. */
function readFormat(data: Buffer, stsd: Box): AacFormat | undefined {
  const entry = findBox(data, { start: stsd.start + 8, end: stsd.end }, 'mp4a');
  if (!entry || entry.start + 28 > entry.end) return undefined;
  const fieldBytes = SOUND_ENTRY_BYTES[data.readUInt16BE(entry.start + 8)];
  if (!fieldBytes) return undefined;
  const children = { start: entry.start + fieldBytes, end: entry.end };
  /** QuickTime wraps it in a `wave` box. */
  const esds = findBox(data, children, 'esds') ?? findBox(data, children, 'wave', 'esds');
  if (!esds) return undefined;
  const es = readDescriptor(data, esds.start + 4, esds.end, 0x03);
  if (!es || es.start + 3 > es.end || data[es.start + 2] !== 0) return undefined;
  const decoder = readDescriptor(data, es.start + 3, es.end, 0x04);
  if (!decoder || decoder.start + 13 > decoder.end || data[decoder.start] !== 0x40)
    return undefined;
  const specific = readDescriptor(data, decoder.start + 13, decoder.end, 0x05);
  if (!specific || specific.start + 2 > specific.end) return undefined;
  const bits = data.readUInt16BE(specific.start);
  const objectType = bits >> 11;
  const rateIndex = (bits >> 7) & 0xf;
  const channels = (bits >> 3) & 0xf;
  if (![2, 5, 29].includes(objectType)) return undefined;
  if (rateIndex >= SAMPLE_RATES.length || channels < 1 || channels > 7) return undefined;
  return { profile: 1, rateIndex, channels };
}

function readTrack(data: Buffer, trak: Box): AacTrack | undefined {
  const stbl = findBox(data, trak, 'mdia', 'minf', 'stbl');
  const stsd = stbl && findBox(data, stbl, 'stsd');
  const format = stsd && readFormat(data, stsd);
  if (!format) return undefined;
  const stsz = findBox(data, stbl, 'stsz');
  const stsc = findBox(data, stbl, 'stsc');
  const stco = findBox(data, stbl, 'stco');
  const chunkBox = stco ?? findBox(data, stbl, 'co64');
  if (!stsz || !stsc || !chunkBox) return undefined;

  const count = data.readUInt32BE(stsz.start + 8);
  const chunks = data.readUInt32BE(chunkBox.start + 4);
  const runs = data.readUInt32BE(stsc.start + 4);
  const chunkBytes = stco ? 4 : 8;
  /** A fixed sample size is PCM-like, never AAC; zero samples is a fragmented file. */
  if (data.readUInt32BE(stsz.start + 4) !== 0 || count === 0 || count > MAX_FRAMES) {
    return undefined;
  }
  if (
    stsz.start + 12 + count * 4 > stsz.end ||
    chunkBox.start + 8 + chunks * chunkBytes > chunkBox.end ||
    stsc.start + 8 + runs * 12 > stsc.end
  ) {
    return undefined;
  }

  const offsets: number[] = [];
  const sizes: number[] = [];
  let run = -1;
  let perChunk = 0;
  let total = 0;
  for (let chunk = 0; chunk < chunks && sizes.length < count; chunk++) {
    while (run + 1 < runs && data.readUInt32BE(stsc.start + 8 + (run + 1) * 12) <= chunk + 1) {
      run++;
      perChunk = data.readUInt32BE(stsc.start + 8 + run * 12 + 4);
    }
    const at = chunkBox.start + 8 + chunk * chunkBytes;
    let offset = stco ? data.readUInt32BE(at) : Number(data.readBigUInt64BE(at));
    for (let i = 0; i < perChunk && sizes.length < count; i++) {
      const size = data.readUInt32BE(stsz.start + 12 + sizes.length * 4);
      total += size;
      /** `total` keeps a crafted table from pointing every frame at the same bytes. */
      if (size > MAX_FRAME_BYTES || offset + size > data.length || total > data.length) {
        return undefined;
      }
      offsets.push(offset);
      sizes.push(size);
      offset += size;
    }
  }
  return sizes.length === count ? { ...format, offsets, sizes } : undefined;
}

/** Frame indexes left once long runs of digital silence are taken out. */
function audibleFrames(sizes: number[], rate: number): number[] {
  const silentBytes = (SILENT_BITS_PER_SECOND * SAMPLES_PER_FRAME) / rate / 8;
  const minRun = Math.ceil((SILENT_RUN_SECONDS * rate) / SAMPLES_PER_FRAME);
  const kept: number[] = [];
  let run = 0;
  for (let i = 0; i < sizes.length; i++) {
    kept.push(i);
    run = sizes[i] <= silentBytes ? run + 1 : 0;
    if (run === minRun) {
      kept.length -= minRun;
    } else if (run > minRun) {
      kept.length -= 1;
    }
  }
  return kept;
}

/** Where to end a segment that is full at `limit`: its quietest moment near the end. */
function findCut(sizes: number[], frames: number[], limit: number, rate: number): number {
  const width = Math.max(1, Math.round((CUT_WINDOW_SECONDS * rate) / SAMPLES_PER_FRAME));
  const from = limit - Math.round((CUT_SEARCH_SECONDS * rate) / SAMPLES_PER_FRAME);
  let bytes = 0;
  let quietest = Infinity;
  let cut = limit;
  for (let i = from; i < limit; i++) {
    bytes += sizes[frames[i]];
    if (i >= from + width) bytes -= sizes[frames[i - width]];
    if (i >= from + width - 1 && bytes <= quietest) {
      quietest = bytes;
      cut = i - (width >> 1) + 1;
    }
  }
  return cut;
}

function toAdts(data: Buffer, track: AacTrack, frames: number[]): Buffer {
  const bytes = frames.reduce((sum, i) => sum + track.sizes[i] + ADTS_HEADER_BYTES, 0);
  const out = Buffer.allocUnsafe(bytes);
  let at = 0;
  for (const i of frames) {
    const length = track.sizes[i] + ADTS_HEADER_BYTES;
    out[at] = 0xff;
    out[at + 1] = 0xf1;
    out[at + 2] = (track.profile << 6) | (track.rateIndex << 2) | (track.channels >> 2);
    out[at + 3] = ((track.channels & 3) << 6) | (length >> 11);
    out[at + 4] = (length >> 3) & 0xff;
    out[at + 5] = ((length & 7) << 5) | 0x1f;
    out[at + 6] = 0xfc;
    data.copy(out, at + ADTS_HEADER_BYTES, track.offsets[i], track.offsets[i] + track.sizes[i]);
    at += length;
  }
  return out;
}

/**
 * The AAC soundtrack of an MP4 or M4A as ADTS files of at most `segmentSeconds` each,
 * without re-encoding: the pictures and long digital silence are left out, and segments
 * end at a quiet moment. An all-silent soundtrack gives no segments. Returns undefined for
 * anything it cannot read whole (another container or codec, a fragmented or damaged
 * file), so the caller can send the original instead.
 */
export function splitMp4Audio(data: Buffer, segmentSeconds: number): Buffer[] | undefined {
  if (data.length < 8 || data.toString('latin1', 4, 8) !== 'ftyp') return undefined;
  let track: AacTrack | undefined;
  try {
    const moov = findBox(data, { start: 0, end: data.length }, 'moov');
    if (!moov) return undefined;
    for (const box of boxes(data, moov)) {
      track = box.type === 'trak' ? readTrack(data, box) : undefined;
      if (track) break;
    }
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
  if (!track) return undefined;

  const rate = SAMPLE_RATES[track.rateIndex];
  const frames = audibleFrames(track.sizes, rate);
  const perSegment = Math.floor((segmentSeconds * rate) / SAMPLES_PER_FRAME);
  const segments: Buffer[] = [];
  let start = 0;
  while (start < frames.length) {
    const limit = start + perSegment;
    const end = limit < frames.length ? findCut(track.sizes, frames, limit, rate) : frames.length;
    segments.push(toAdts(data, track, frames.slice(start, end)));
    start = end;
  }
  return segments;
}
