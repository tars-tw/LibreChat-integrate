const STAMP_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
};

function isTimeZone(value: string | undefined): value is string {
  if (typeof value !== 'string' || !value) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * `YYYY/MM/DD HH:mm` in the caller's time zone. The server runs in UTC, so a stamp formatted in
 * its own zone reads eight hours early in Taiwan; an absent or unknown zone falls back to it.
 */
export function formatTarsDuplicateStamp(date: Date, timeZone?: string): string {
  const format = new Intl.DateTimeFormat('en-US', {
    ...STAMP_OPTIONS,
    timeZone: isTimeZone(timeZone) ? timeZone : undefined,
  });
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of format.formatToParts(date)) {
    parts[type] = value;
  }
  return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

/** Name of an agent copy: the source name plus when it was copied, e.g. `報表 (2026/12/08 22:21)`. */
export function tarsDuplicateAgentName(
  name: string,
  { timeZone, now = new Date() }: { timeZone?: string; now?: Date } = {},
): string {
  return `${name} (${formatTarsDuplicateStamp(now, timeZone)})`;
}
