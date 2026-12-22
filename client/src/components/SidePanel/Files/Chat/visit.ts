import { focusTaskTarget } from '~/components/Chat/BackgroundTasks/jump';

/** The message rail glides for as long. */
const GLIDE_MS = 400;
/** Rows off screen have an estimated height until they come near: the place is held while the
 *  ones just passed settle. */
const SETTLE_MS = 200;
/** A long thread draws a few dozen rows at a time, so the message may not be there yet. */
const ARRIVE_MS = 3000;
const MARK_MS = 2000;

/** The reader taking over; whatever is left of the visit gives way to it. */
const TAKEOVERS = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;

let running: AbortController | undefined;

const frame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

async function arrival(messageId: string, signal: AbortSignal): Promise<HTMLElement | null> {
  const start = await frame();
  for (let now = start; now - start < ARRIVE_MS && !signal.aborted; now = await frame()) {
    const row = document.getElementById(messageId);
    if (row != null) {
      return row;
    }
  }
  return null;
}

/** Tints the row for a moment. In a short chat nothing scrolls, so this alone says which message
 *  it is. */
function mark(row: HTMLElement): void {
  const tint = { backgroundColor: 'rgb(var(--accent-primary) / 0.08)', borderRadius: '0.75rem' };
  row.animate?.([tint, { ...tint, offset: 0.6 }, { ...tint, backgroundColor: 'transparent' }], {
    duration: MARK_MS,
  });
}

/** Moves the thread until the message sits at its top, measuring again on every frame because the
 *  rows on the way change height as they are drawn. */
async function glideTo(messageId: string, signal: AbortSignal): Promise<void> {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const duration = still ? 0 : GLIDE_MS;
  const start = await frame();
  let from: number | undefined;
  for (
    let now = start;
    now - start <= duration + SETTLE_MS && !signal.aborted;
    now = await frame()
  ) {
    const row = document.getElementById(messageId);
    const thread = row?.closest<HTMLElement>('.scrollbar-gutter-stable');
    if (row == null || thread == null) {
      return;
    }
    from ??= thread.scrollTop;
    const margin = parseFloat(getComputedStyle(row).scrollMarginTop) || 0;
    const offset = row.getBoundingClientRect().top - thread.getBoundingClientRect().top - margin;
    const furthest = thread.scrollHeight - thread.clientHeight;
    const target = Math.max(0, Math.min(thread.scrollTop + offset, furthest));
    const left = duration === 0 ? 0 : Math.max(0, 1 - (now - start) / duration);
    thread.scrollTop = from + (target - from) * (1 - left ** 3);
  }
}

/**
 * Takes the reader to a message of the thread on screen: scrolls it to the top, tints it and
 * moves focus to it. A reader who scrolls, taps or types meanwhile stays where they went.
 */
export default async function visitMessage(messageId: string): Promise<void> {
  running?.abort();
  const visit = new AbortController();
  running = visit;
  /** The press that asked for the visit is still being handled, and is not a takeover. */
  await frame();
  for (const type of TAKEOVERS) {
    window.addEventListener(type, () => visit.abort(), {
      capture: true,
      passive: true,
      signal: visit.signal,
    });
  }
  const row = await arrival(messageId, visit.signal);
  if (row != null) {
    mark(row);
    await glideTo(messageId, visit.signal);
    const landed = document.getElementById(messageId);
    if (landed != null && !visit.signal.aborted) {
      focusTaskTarget(landed);
    }
  }
  visit.abort();
}
