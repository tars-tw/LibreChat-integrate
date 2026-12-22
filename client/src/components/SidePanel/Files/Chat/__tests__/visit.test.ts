import visitMessage from '../visit';

const VIEWPORT = 500;
const CONTENT = 5000;

/** One clock for the frames and the time they carry, so a glide takes no real time. */
let now = 0;
let queue: FrameRequestCallback[] = [];

/** Runs frames until the visit settles or `ms` have passed; each lets what awaited it go on. */
async function advance(ms: number): Promise<void> {
  const end = now + ms;
  while (now < end) {
    now += 16;
    const due = queue;
    queue = [];
    due.forEach((callback) => callback(now));
    await Promise.resolve();
    await Promise.resolve();
  }
}

/** The thread's scroller, with a layout jsdom does not have. */
function makeThread(): HTMLElement {
  const thread = document.createElement('div');
  thread.className = 'scrollbar-gutter-stable';
  Object.defineProperties(thread, {
    scrollHeight: { value: CONTENT },
    clientHeight: { value: VIEWPORT },
  });
  document.body.append(thread);
  return thread;
}

/** A message drawn `top` pixels down the thread's content. */
function addRow(thread: HTMLElement, id: string, top: number | (() => number)): HTMLElement {
  const row = document.createElement('div');
  row.id = id;
  const offset = typeof top === 'number' ? () => top : top;
  row.getBoundingClientRect = () => ({ top: offset() - thread.scrollTop }) as DOMRect;
  thread.append(row);
  return row;
}

function setReducedMotion(reduced: boolean): void {
  jest
    .spyOn(window, 'matchMedia')
    .mockImplementation(
      (query) =>
        ({ matches: reduced && query.includes('prefers-reduced-motion') }) as MediaQueryList,
    );
}

beforeEach(() => {
  now = 0;
  queue = [];
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    queue.push(callback);
    return queue.length;
  });
  setReducedMotion(false);
});

afterEach(async () => {
  window.dispatchEvent(new Event('wheel'));
  await advance(64);
  document.body.innerHTML = '';
});

describe('visitMessage', () => {
  it('glides the message to the top of the thread and hands it focus', async () => {
    const thread = makeThread();
    const row = addRow(thread, 'message-9', 2000);

    void visitMessage('message-9');
    await advance(200);
    expect(thread.scrollTop).toBeGreaterThan(0);
    expect(thread.scrollTop).toBeLessThan(2000);

    await advance(800);
    expect(thread.scrollTop).toBe(2000);
    expect(row).toHaveFocus();
  });

  it('leaves the room the row asks for above it, and stops where the thread ends', async () => {
    const thread = makeThread();
    addRow(thread, 'middle', 2000).style.scrollMarginTop = '64px';
    addRow(thread, 'last', 4900);

    void visitMessage('middle');
    await advance(1000);
    expect(thread.scrollTop).toBe(2000 - 64);

    void visitMessage('last');
    await advance(1000);
    expect(thread.scrollTop).toBe(CONTENT - VIEWPORT);
  });

  it('lands on the message when the rows on the way change height as they are drawn', async () => {
    const thread = makeThread();
    let top = 2000;
    addRow(thread, 'message-9', () => top);

    void visitMessage('message-9');
    await advance(300);
    top = 2600;
    await advance(200);
    top = 2700;
    await advance(500);

    expect(thread.scrollTop).toBe(2700);
  });

  it('waits for a message the thread has not drawn yet', async () => {
    const thread = makeThread();

    void visitMessage('message-9');
    await advance(1000);
    expect(thread.scrollTop).toBe(0);

    const row = addRow(thread, 'message-9', 1500);
    await advance(1000);
    expect(thread.scrollTop).toBe(1500);
    expect(row).toHaveFocus();
  });

  it('gives up on a message that never arrives', async () => {
    const thread = makeThread();

    const visit = visitMessage('gone');
    await advance(3200);
    await visit;
    addRow(thread, 'gone', 1500);
    await advance(1000);

    expect(thread.scrollTop).toBe(0);
  });

  it('tints the message for a moment, since a short chat has nothing to scroll', async () => {
    const thread = makeThread();
    const row = addRow(thread, 'message-1', 0);
    const animate = jest.fn();
    row.animate = animate;

    void visitMessage('message-1');
    await advance(1000);

    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith(expect.any(Array), { duration: 2000 });
  });

  it('goes straight there for a reader who asked for less motion', async () => {
    setReducedMotion(true);
    const thread = makeThread();
    addRow(thread, 'message-9', 2000);

    void visitMessage('message-9');
    await advance(80);

    expect(thread.scrollTop).toBe(2000);
  });

  it.each(['wheel', 'touchmove', 'pointerdown', 'keydown'])(
    'leaves the reader where they went on %s',
    async (type) => {
      const thread = makeThread();
      const row = addRow(thread, 'message-9', 2000);

      void visitMessage('message-9');
      await advance(200);
      window.dispatchEvent(new Event(type));
      thread.scrollTop = 40;
      await advance(1000);

      expect(thread.scrollTop).toBe(40);
      expect(row).not.toHaveFocus();
    },
  );

  it('does not take the press that asked for the visit for the reader taking over', async () => {
    const thread = makeThread();
    addRow(thread, 'message-9', 2000);

    void visitMessage('message-9');
    window.dispatchEvent(new Event('keydown'));
    await advance(1000);

    expect(thread.scrollTop).toBe(2000);
  });

  it('goes to the message asked for last', async () => {
    const thread = makeThread();
    const first = addRow(thread, 'message-3', 3000);
    const second = addRow(thread, 'message-1', 400);
    const focusFirst = jest.spyOn(first, 'focus');

    void visitMessage('message-3');
    await advance(100);
    void visitMessage('message-1');
    await advance(1000);

    expect(thread.scrollTop).toBe(400);
    expect(second).toHaveFocus();
    expect(focusFirst).not.toHaveBeenCalled();
  });
});
