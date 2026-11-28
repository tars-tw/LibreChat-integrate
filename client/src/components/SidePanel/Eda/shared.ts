import type { AxiosError } from 'axios';

/** pwc_tars's own reason for a refused call, which names what the user can change. */
export const failureMessage = (failure: unknown, fallback: string): string => {
  const reason = (failure as AxiosError<{ error?: unknown }> | undefined)?.response?.data?.error;
  return typeof reason === 'string' && reason ? reason : fallback;
};

/** Hands a downloaded file to the browser under the given name. */
export const saveBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

export const formatDateTime = (value: string | null | undefined): string => {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB'];

export const formatSize = (bytes: number): string => {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${SIZE_UNITS[unit]}`;
};

/** The last segment of a path pwc_tars stores with either separator. */
export const baseName = (path: string | null | undefined): string =>
  (path ?? '').split(/[\\/]/).pop() ?? '';

/** Job states after which a screen stops asking; `interrupted` is the engine's own stop. */
const FINISHED_STATES = new Set(['done', 'failed', 'error', 'cancelled', 'interrupted']);

export const isJobFinished = (state: string | undefined): boolean =>
  state != null && FINISHED_STATES.has(state);
