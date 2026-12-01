import { Database, FileText, Globe, Server } from 'lucide-react';
import type {
  TTarsKnowledgeBase,
  TTarsPrincipalInfo,
  TTarsKnowledgeBaseGroup,
  TTarsKnowledgeBaseUser,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { PickerOption } from '../Audit/Picker';
import type { TranslationKeys } from '~/hooks';
import { pickerLabel } from '../Audit/Picker';

/**
 * The five dataset kinds a knowledge base can hold, in the order the original
 * page shows them. Each count comes straight from `knowledge_base/prepare_data`.
 */
export interface DatasetStat {
  key: 'documents' | 'websites' | 'apis' | 'fileSystems' | 'database';
  icon: LucideIcon;
  labelKey: TranslationKeys;
}

export const DATASET_STATS: DatasetStat[] = [
  { key: 'documents', icon: FileText, labelKey: 'com_ui_tars_kb_stat_documents' },
  { key: 'websites', icon: Globe, labelKey: 'com_ui_tars_kb_stat_websites' },
  // { key: 'apis', icon: Code, labelKey: 'com_ui_tars_kb_stat_apis' },
  { key: 'fileSystems', icon: Server, labelKey: 'com_ui_tars_kb_stat_file_systems' },
  { key: 'database', icon: Database, labelKey: 'com_ui_tars_kb_stat_database' },
];

/**
 * How many of a kind the base holds. The database column is a flag rather than
 * a count in pwc_tars, so it reports 1 or 0 and is rendered without a number.
 */
export const datasetCount = (kb: TTarsKnowledgeBase, key: DatasetStat['key']): number => {
  switch (key) {
    case 'documents':
      return kb.document_count ?? 0;
    case 'websites':
      return kb.website_count ?? 0;
    // case 'apis':
    //   return kb.api_count ?? 0;
    case 'fileSystems':
      return kb.fs_count ?? 0;
    default:
      return kb.has_sql_database === true ? 1 : 0;
  }
};

/** pwc_tars' own default when a base has never had one set. */
export const DEFAULT_MAX_RETRIEVE = 20;

/** Matches the original page: case-insensitive, name only. */
export const filterByName = (
  knowledgeBases: TTarsKnowledgeBase[],
  search: string,
): TTarsKnowledgeBase[] => {
  const query = search.trim().toLowerCase();
  if (query === '') {
    return knowledgeBases;
  }
  return knowledgeBases.filter((kb) => kb.name.toLowerCase().includes(query));
};

/**
 * Traditional-Chinese collation, so 知識庫 names sort the way an operator reads
 * them rather than by code point.
 */
const zhHant = (a: string, b: string): number => a.localeCompare(b, 'zh-Hant');

const byLabel = (a: PickerOption, b: PickerOption): number => zhHant(a.label, b.label);

/** The listing in name order, as pwc_tars's own page shows it; pwc_tars sends it newest first. */
export const sortByName = (knowledgeBases: TTarsKnowledgeBase[]): TTarsKnowledgeBase[] =>
  [...knowledgeBases].sort((a, b) => zhHant(a.name, b.name));

export const userPickerOptions = (users: TTarsKnowledgeBaseUser[]): PickerOption[] =>
  users
    .map((user) => ({
      value: user.id,
      label: pickerLabel(user.display_name, user.username, user.id),
    }))
    .sort(byLabel);

export const groupPickerOptions = (groups: TTarsKnowledgeBaseGroup[]): PickerOption[] =>
  groups
    .map((group) => ({ value: group.id, label: pickerLabel(group.name, group.id) }))
    .sort(byLabel);

/**
 * A knowledge base keeps two lists: `manage` (who sees and manages it in 知識庫清單;
 * empty = admins only) and `chat` (who may use it in chat; empty = nobody, admins
 * included).
 */
export type AccessKind = 'manage' | 'chat';

export const accessCounts = (
  kb: TTarsKnowledgeBase,
  kind: AccessKind,
): { users: number; groups: number } =>
  kind === 'manage'
    ? { users: kb.allowed_user_ids?.length ?? 0, groups: kb.allowed_user_group_ids?.length ?? 0 }
    : { users: kb.chat_user_count ?? 0, groups: kb.chat_user_group_count ?? 0 };

/** The reason pwc_tars gave for refusing a call, relayed by the `/api/tars` routes. */
export const relayedError = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

/** The HTTP status a failed `/api/tars` call answered with; 504 means pwc_tars ran out of time. */
export const relayedStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

/** A list of users and groups, as the access pickers edit it. */
export interface PrincipalLists {
  users: string[];
  groups: string[];
}

export const EMPTY_LISTS: PrincipalLists = { users: [], groups: [] };

export const listSize = (lists: PrincipalLists): number => lists.users.length + lists.groups.length;

export const listsOf = (principals: TTarsPrincipalInfo[] | undefined): PrincipalLists => ({
  users: (principals ?? []).filter((p) => p.principal_type === 'user').map((p) => p.principal_id),
  groups: (principals ?? []).filter((p) => p.principal_type === 'group').map((p) => p.principal_id),
});

const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

export const sameLists = (a: PrincipalLists, b: PrincipalLists): boolean =>
  sameIds(a.users, b.users) && sameIds(a.groups, b.groups);

export const toPrincipals = ({ users, groups }: PrincipalLists) => [
  ...users.map((principal_id) => ({ principal_type: 'user' as const, principal_id })),
  ...groups.map((principal_id) => ({ principal_type: 'group' as const, principal_id })),
];

/**
 * The pickers list active users and groups only. A principal already on a list but
 * missing there (a disabled one) joins its options, marked, so it shows by name and can
 * be taken off.
 */
export const withAssigned = (
  options: PickerOption[],
  assigned: TTarsPrincipalInfo[] | undefined,
  type: TTarsPrincipalInfo['principal_type'],
  disabledLabel: (name: string) => string,
): PickerOption[] => {
  const known = new Set(options.map((option) => option.value));
  const extra = (assigned ?? [])
    .filter((p) => p.principal_type === type && !known.has(p.principal_id))
    .map((p) => {
      const name = p.name || p.principal_id;
      return { value: p.principal_id, label: p.is_active ? name : disabledLabel(name) };
    });
  return extra.length > 0 ? [...options, ...extra] : options;
};
