import type { TTarsUser, TTarsRole, TTarsUserGroup } from 'librechat-data-provider';

export const ACTIVE = 'active';
export const INACTIVE = 'inactive';

export const isActive = (user: TTarsUser): boolean => user.status === ACTIVE;

/**
 * pwc_tars's AD accounts are exactly those with `is_sso_user`; `is_syncbyad` only
 * records how the row arrived. Their email comes from AD, so pwc_tars refuses edits to it.
 */
export const isAdAccount = (user: TTarsUser): boolean => user.is_sso_user === true;

/** pwc_tars stores multi-valued id columns as a trimmed comma-separated string. */
export const csvToIds = (raw: string | null | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export const idsToCsv = (ids: string[]): string | null => (ids.length > 0 ? ids.join(',') : null);

const NAME_PREVIEW_LIMIT = 5;

/** The first few usernames for a toast or warning, with an ellipsis when there are more. */
export const previewNames = (users: Array<Pick<TTarsUser, 'username'>>): string => {
  const names = users.slice(0, NAME_PREVIEW_LIMIT).map((user) => user.username);
  return users.length > NAME_PREVIEW_LIMIT ? `${names.join(', ')}, …` : names.join(', ');
};

export const toNameMap = <T extends { id: string | number; name: string }>(
  items: T[],
): Map<string, string> => new Map(items.map((item) => [String(item.id), item.name]));

/**
 * The role names shown on a row. pwc_tars precomputes `roles_names` as the
 * union of the account's own role and every role its groups grant; the direct
 * `role_id` lookup is the fallback for rows created before that field existed.
 */
export const resolveRoleNames = (user: TTarsUser, roles: Map<string, string>): string[] => {
  const precomputed = csvToIds(user.roles_names);
  if (precomputed.length > 0) {
    return precomputed;
  }
  const own = user.role_id != null ? roles.get(String(user.role_id)) : undefined;
  return own ? [own] : [];
};

export const resolveGroupNames = (user: TTarsUser, groups: Map<string, string>): string[] =>
  csvToIds(user.user_group_id)
    .map((id) => groups.get(id))
    .filter((name): name is string => !!name);

export const formatDateTime = (value: string | null | undefined, locale: string): string => {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

/** `YYYY-MM-DD` in the browser's own timezone, which is what `<input type="date">` reads. */
export const toDateValue = (date: Date): string => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

/** Byte-order mark: without it Excel reads the CJK columns as mojibake. */
const BOM = '\uFEFF';

/**
 * A cell Excel would read as a formula. Exports carry what users typed, so a
 * question starting with `=` must stay text rather than run (CWE-1236).
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
/** A signed number is data, not a formula; quoting it would turn it into text. */
const SIGNED_NUMBER = /^[+-]?\d+(\.\d+)?$/;

const escapeCsvCell = (raw: string): string => {
  const value = FORMULA_TRIGGER.test(raw) && !SIGNED_NUMBER.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
};

/**
 * Excel holds at most 32,767 characters in a cell, and opening a CSV with a longer one
 * spills the rest into the rows below, each line its own row, the cell's later columns
 * on the last of them. Under that, with room for a label and the formula guard.
 */
export const CSV_CELL_LIMIT = 32000;

/** How a row whose cell is too long for Excel continues on the rows below it. */
export interface CsvContinuation {
  /** Leads each later part of a split cell, e.g. 「（續上列 2/3）」. */
  label?: (part: number, total: number) => string;
  /** The columns a continuation row repeats; every column not split, when omitted. */
  keep?: ReadonlySet<number>;
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/** Cuts text into parts a cell can hold: at a line break in the second half, never inside a character. */
const splitCellText = (text: string): string[] => {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > CSV_CELL_LIMIT) {
    const lineBreak = rest.lastIndexOf('\n', CSV_CELL_LIMIT - 1);
    let cut = lineBreak >= CSV_CELL_LIMIT / 2 ? lineBreak + 1 : CSV_CELL_LIMIT;
    if (cut === CSV_CELL_LIMIT && isHighSurrogate(rest.charCodeAt(cut - 1))) {
      cut -= 1;
    }
    parts.push(rest.slice(0, cut).replace(/\r?\n$/, ''));
    rest = rest.slice(cut);
  }
  parts.push(rest);
  return parts;
};

/** One row, or the rows it takes once every cell too long for Excel is split. */
const toCsvRows = (row: string[], continuation?: CsvContinuation): string[][] => {
  const parts = row.map((cell) => (cell.length > CSV_CELL_LIMIT ? splitCellText(cell) : null));
  const total = parts.reduce((most, split) => Math.max(most, split?.length ?? 1), 1);
  if (total === 1) {
    return [row];
  }
  return Array.from({ length: total }, (_, index) =>
    row.map((cell, column) => {
      const split = parts[column];
      if (split == null) {
        return index === 0 || (continuation?.keep?.has(column) ?? true) ? cell : '';
      }
      const part = split[index];
      const label = index > 0 && part != null ? continuation?.label?.(index + 1, split.length) : '';
      return label ? `${label}\n${part}` : (part ?? '');
    }),
  );
};

/**
 * Builds a UTF-8 CSV with a BOM so Excel opens the CJK columns correctly —
 * the pwc_tars page shipped `.xlsx`, which would cost the client a spreadsheet
 * dependency for an export the browser can produce on its own (and `.xlsx` cells
 * have the same limit). A row with a cell over {@link CSV_CELL_LIMIT} continues
 * on the rows below it as `continuation` says.
 */
export const toCsvBlob = (
  headers: string[],
  rows: string[][],
  continuation?: CsvContinuation,
): Blob => {
  const lines = [headers, ...rows.flatMap((row) => toCsvRows(row, continuation))].map((row) =>
    row.map(escapeCsvCell).join(','),
  );
  return new Blob([`${BOM}${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
};

export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export type RoleOption = Pick<TTarsRole, 'id' | 'name'>;
export type GroupOption = Pick<TTarsUserGroup, 'id' | 'name' | 'is_syncbyad'>;
