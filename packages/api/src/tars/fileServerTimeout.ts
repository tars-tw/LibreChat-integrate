import { TARS_FILE_SERVER_TIMEOUT } from 'librechat-data-provider';
import { getTarsSysConfigValue } from './sysconfig';

/**
 * The wait a sys_config value asks for, in seconds. pwc_tars reads the same
 * value the same way: anything but a whole number means the default, and a
 * number out of range stops at the nearest bound.
 */
export const parseFileServerTimeoutSeconds = (value: string | undefined): number => {
  const text = value?.trim() ?? '';
  if (!/^[+-]?\d+$/.test(text)) {
    return TARS_FILE_SERVER_TIMEOUT.defaultSeconds;
  }
  return Math.min(
    TARS_FILE_SERVER_TIMEOUT.maxSeconds,
    Math.max(TARS_FILE_SERVER_TIMEOUT.minSeconds, Number(text)),
  );
};

/**
 * How long a connection test or file listing waits on pwc_tars. An admin's
 * change reaches here within the sys_config cache's 30 seconds; pwc_tars stops
 * its SMB test five seconds sooner so the reason reaches the form first.
 */
export async function getTarsFileServerTimeoutSeconds(): Promise<number> {
  return parseFileServerTimeoutSeconds(await getTarsSysConfigValue(TARS_FILE_SERVER_TIMEOUT.key));
}
