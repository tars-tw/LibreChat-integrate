import type { TTarsScopedSource } from 'librechat-data-provider';
import type { PickerOption } from '../Audit/Picker';

/** Shared by every 資料源管理 master page: databases, document groups, websites. */
export const NAME_MIN = 2;
export const NAME_MAX = 40;
const PORT_MAX = 65535;

export const nameInvalid = (name: string): boolean => {
  const trimmed = name.trim();
  return trimmed.length < NAME_MIN || trimmed.length > NAME_MAX;
};

export const portInvalid = (port: string): boolean => {
  if (port.trim() === '') {
    return true;
  }
  const value = Number(port);
  return !Number.isInteger(value) || value < 0 || value > PORT_MAX;
};

/**
 * Names for the knowledge bases a source is granted to. Ids with no matching
 * base are kept as-is rather than dropped, so a grant pointing at a deleted
 * base stays visible instead of silently vanishing from the row.
 */
export const knowledgeBaseNames = (
  allowedKmIds: string[],
  namesById: Map<string, string>,
): string[] => allowedKmIds.map((id) => namesById.get(id) ?? id);

/** A knowledge base a source is granted to; `name` is absent when no listed base has the id. */
export interface GrantedKnowledgeBase {
  id: string;
  name?: string;
}

/** The same grants as `knowledgeBaseNames`, keeping each id so a known base can be linked to. */
export const grantedKnowledgeBases = (
  allowedKmIds: string[],
  namesById: ReadonlyMap<string, string>,
): GrantedKnowledgeBase[] => allowedKmIds.map((id) => ({ id, name: namesById.get(id) }));

const byLabel = (a: PickerOption, b: PickerOption): number =>
  a.label.localeCompare(b.label, 'zh-Hant');

export const knowledgeBasePickerOptions = (
  knowledgeBases: { id: string; name: string }[],
): PickerOption[] => knowledgeBases.map((kb) => ({ value: kb.id, label: kb.name })).sort(byLabel);

/**
 * How many of a row's grants the viewer does not manage. The list withholds them;
 * saving keeps them and the server refuses a delete while any remain.
 */
export const hiddenGrantCount = (row: TTarsScopedSource): number => row.hidden_km_count ?? 0;

/**
 * The knowledge bases the viewer may grant: every one when the list names no scope
 * (an admin), otherwise only those it names.
 */
export const grantableKnowledgeBases = <T extends { id: string }>(
  knowledgeBases: T[],
  scope: string[] | undefined,
): T[] => {
  if (scope == null) {
    return knowledgeBases;
  }
  const allowed = new Set(scope);
  return knowledgeBases.filter((kb) => allowed.has(kb.id));
};

/** The HTTP status a failed request answered with, when it got that far. */
export const errorStatus = (error: unknown): number | undefined => {
  const status = (error as { response?: { status?: unknown } })?.response?.status;
  return typeof status === 'number' ? status : undefined;
};

/** pwc_tars explains why it refused a connection; that beats a generic string. */
export const errorMessage = (error: unknown): string | null => {
  const response = (error as { response?: { data?: { error?: unknown } } })?.response;
  const detail = response?.data?.error;
  return typeof detail === 'string' && detail !== '' ? detail : null;
};
