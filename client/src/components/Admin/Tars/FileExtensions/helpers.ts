import { normalizeExtension, getFileExtensionProblem } from 'librechat-data-provider';
import type { FileExtensionProblem, TFileExtensionEntry } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

export type ExtensionProblem = FileExtensionProblem | 'duplicate';

export interface ParsedExtension {
  extension: string;
  problem: ExtensionProblem | null;
}

export const PROBLEM_LABELS: Record<ExtensionProblem, TranslationKeys> = {
  invalid: 'com_ui_tars_extensions_problem_invalid',
  blocked: 'com_ui_tars_extensions_problem_blocked',
  builtin: 'com_ui_tars_extensions_problem_builtin',
  duplicate: 'com_ui_tars_extensions_problem_duplicate',
};

const SEPARATORS = /[\s,，、;；]+/;

/** Each extension typed into the dialog, once, with what keeps it from being added. */
export function parseExtensions(text: string, existing: ReadonlySet<string>): ParsedExtension[] {
  const extensions = new Set(
    text
      .split(SEPARATORS)
      .filter((part) => part !== '')
      .map(normalizeExtension),
  );
  return Array.from(extensions, (extension) => ({
    extension,
    problem: existing.has(extension) ? 'duplicate' : getFileExtensionProblem(extension),
  }));
}

/** The rules whose extension or note holds the search, with or without the leading dot. */
export function filterExtensions(
  extensions: TFileExtensionEntry[],
  search: string,
): TFileExtensionEntry[] {
  const query = search.trim().toLowerCase();
  return query === ''
    ? extensions
    : extensions.filter(
        ({ extension, description }) =>
          `.${extension}`.includes(query) || description?.toLowerCase().includes(query),
      );
}

interface ExtensionErrorBody {
  extension?: string;
  problem?: ExtensionProblem;
}

/** The rule the server refused, when that is why a save failed. */
export function getRefusedExtension(error: unknown): ParsedExtension | null {
  const body = (error as { response?: { data?: ExtensionErrorBody } } | null)?.response?.data;
  return body?.extension != null && body.problem != null && body.problem in PROBLEM_LABELS
    ? { extension: body.extension, problem: body.problem }
    : null;
}

export const isConflict = (error: unknown): boolean =>
  (error as { response?: { status?: number } } | null)?.response?.status === 409;
