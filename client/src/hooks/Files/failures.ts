import { atom } from 'jotai';
import { atomFamily } from 'jotai/utils';
import { Constants } from 'librechat-data-provider';
import type { TTarsFailedUpload } from 'librechat-data-provider';
import type { createStore } from 'jotai';

type JotaiStore = ReturnType<typeof createStore>;

/** Past this, a refused file is unlikely to be what the next message is about. */
const KEEP_MS = 30 * 60 * 1000;
/** The most librechat.yaml's `tars.failedUploads.maxFiles` allows. */
const MAX_KEPT = 50;

type NotedFailure = TTarsFailedUpload & { at: number };

/** Files refused since the last message, by the conversation whose composer they were picked in. */
const failedUploadsFamily = atomFamily((_conversationId: string) => atom<NotedFailure[]>([]));

const keyOf = (conversationId: string | null | undefined): string =>
  conversationId || (Constants.NEW_CONVO as string);

/** Keeps refused files for the next message, so the model can say why they are missing. */
export function noteFailedUploads(
  store: JotaiStore,
  conversationId: string | null | undefined,
  files: readonly { name: string; size: number }[],
  reason: string,
): void {
  const at = Date.now();
  const names = new Set(files.map(({ name }) => name));
  store.set(failedUploadsFamily(keyOf(conversationId)), (current) =>
    [
      ...current.filter(({ name }) => !names.has(name)),
      ...files.map(({ name, size }) => ({ name, bytes: size, reason, at })),
    ].slice(-MAX_KEPT),
  );
}

/** Forgets a refused file once one of that name is attached after all. */
export function forgetFailedUpload(
  store: JotaiStore,
  conversationId: string | null | undefined,
  uploaded: string,
): void {
  const family = failedUploadsFamily(keyOf(conversationId));
  if (store.get(family).some(({ name }) => name === uploaded)) {
    store.set(family, (current) => current.filter(({ name }) => name !== uploaded));
  }
}

/** The refused files the next message carries; they are told to the model once. */
export function takeFailedUploads(
  store: JotaiStore,
  conversationId: string | null | undefined,
): TTarsFailedUpload[] {
  const family = failedUploadsFamily(keyOf(conversationId));
  const noted = store.get(family);
  if (noted.length === 0) {
    return [];
  }
  store.set(family, []);
  const oldest = Date.now() - KEEP_MS;
  return noted.flatMap(({ at, ...failure }) => (at >= oldest ? [failure] : []));
}

/** Drops every conversation's refused files, so none reaches the next session's composer. */
export function clearFailedUploads(store: JotaiStore): void {
  for (const key of Array.from(failedUploadsFamily.getParams())) {
    store.set(failedUploadsFamily(key), []);
    failedUploadsFamily.remove(key);
  }
}
