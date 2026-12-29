import { createStore } from 'jotai';
import {
  noteFailedUploads,
  takeFailedUploads,
  clearFailedUploads,
  forgetFailedUpload,
} from '../failures';

const file = (name: string, size = 10) => ({ name, size });

describe('failed uploads', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('hands a conversation its refused files once', () => {
    const store = createStore();
    noteFailedUploads(store, 'convo-1', [file('a.pdf')], 'too large');

    expect(takeFailedUploads(store, 'convo-2')).toEqual([]);
    expect(takeFailedUploads(store, 'convo-1')).toEqual([
      { name: 'a.pdf', bytes: 10, reason: 'too large' },
    ]);
    expect(takeFailedUploads(store, 'convo-1')).toEqual([]);
  });

  it('keeps the last reason for a file picked twice', () => {
    const store = createStore();
    noteFailedUploads(store, null, [file('a.pdf'), file('b.pdf')], 'too large');
    noteFailedUploads(store, 'new', [file('a.pdf', 5)], 'offline');

    expect(takeFailedUploads(store, 'new')).toEqual([
      { name: 'b.pdf', bytes: 10, reason: 'too large' },
      { name: 'a.pdf', bytes: 5, reason: 'offline' },
    ]);
  });

  it('forgets a file that was attached after all', () => {
    const store = createStore();
    noteFailedUploads(store, 'convo-1', [file('a.pdf'), file('b.pdf')], 'too large');
    forgetFailedUpload(store, 'convo-1', 'a.pdf');

    expect(takeFailedUploads(store, 'convo-1').map(({ name }) => name)).toEqual(['b.pdf']);
  });

  it('leaves out a file refused long before the message', () => {
    jest.useFakeTimers();
    const store = createStore();
    noteFailedUploads(store, 'convo-1', [file('old.pdf')], 'too large');
    jest.advanceTimersByTime(31 * 60 * 1000);
    noteFailedUploads(store, 'convo-1', [file('new.pdf')], 'too large');

    expect(takeFailedUploads(store, 'convo-1').map(({ name }) => name)).toEqual(['new.pdf']);
  });

  it('is emptied for every conversation at a sign-out', () => {
    const store = createStore();
    noteFailedUploads(store, 'convo-1', [file('a.pdf')], 'too large');
    noteFailedUploads(store, 'new', [file('b.pdf')], 'too large');
    clearFailedUploads(store);

    expect(takeFailedUploads(store, 'convo-1')).toEqual([]);
    expect(takeFailedUploads(store, 'new')).toEqual([]);
  });
});
