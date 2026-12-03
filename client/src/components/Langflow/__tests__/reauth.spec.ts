import { framingPage, readReauth, requestReauth } from '../reauth';

const origin = window.location.origin;
const event = (data: unknown, source: unknown, from = origin) =>
  ({ data, source, origin: from }) as MessageEvent;

describe('Workflow reauth', () => {
  it('has no framing page at the top', () => {
    expect(framingPage()).toBeNull();
  });

  it('asks the framing page and hears its acknowledgement only from it', () => {
    const post = jest.spyOn(window, 'postMessage').mockImplementation(() => undefined);
    const onAck = jest.fn();
    const stop = requestReauth(window, '/flow/abc', onAck);

    expect(post).toHaveBeenCalledWith({ type: 'tars:workflow-reauth', next: '/flow/abc' }, origin);
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'tars:workflow-reauth-ack' },
        origin: 'https://evil.test',
        source: window,
      }),
    );
    expect(onAck).not.toHaveBeenCalled();
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'tars:workflow-reauth-ack' },
        origin,
        source: window,
      }),
    );
    expect(onAck).toHaveBeenCalledTimes(1);

    stop();
    post.mockRestore();
  });

  it('reads a request only from its own frame and the same origin, acknowledging it', () => {
    const frame = { postMessage: jest.fn() } as unknown as Window;
    const request = { type: 'tars:workflow-reauth', next: '/flow/abc' };

    expect(readReauth(event(request, {}), frame)).toBeNull();
    expect(readReauth(event(request, frame, 'http://localhost:7860'), frame)).toBeNull();
    expect(readReauth(event({ type: 'other' }, frame), frame)).toBeNull();
    expect(readReauth(event(request, frame), null)).toBeNull();
    expect(frame.postMessage).not.toHaveBeenCalled();

    expect(readReauth(event(request, frame), frame)).toEqual(request);
    expect(frame.postMessage).toHaveBeenCalledWith({ type: 'tars:workflow-reauth-ack' }, origin);
    expect(readReauth(event({ type: 'tars:workflow-reauth', next: 3 }, frame), frame)).toEqual({
      type: 'tars:workflow-reauth',
      next: undefined,
    });
  });
});
