/** The knowledge-base detail page's tabs, in display order; `?tab=` opens one of them. */
export const KNOWLEDGE_BASE_TABS = [
  'documents',
  'websites',
  'databases',
  'file-systems',
  'schedules',
  'security',
] as const;

export type KnowledgeBaseTab = (typeof KNOWLEDGE_BASE_TABS)[number];

const TAB_SET: ReadonlySet<string> = new Set(KNOWLEDGE_BASE_TABS);

export const isKnowledgeBaseTab = (value: string | null | undefined): value is KnowledgeBaseTab =>
  value != null && TAB_SET.has(value);

export const knowledgeBasePath = (knowledgeBaseId: string, tab?: KnowledgeBaseTab): string => {
  const path = `/knowledge-bases/${encodeURIComponent(knowledgeBaseId)}`;
  return tab == null ? path : `${path}?tab=${tab}`;
};

/** Router state a link into the detail page carries, so its back button returns to the page it came from. */
export interface KnowledgeBaseLinkState {
  from: string;
}

/** The in-app path the detail page was opened from, or `null` to fall back to the list. */
export const returnPathOf = (state: unknown): string | null => {
  const from = (state as Partial<KnowledgeBaseLinkState> | null)?.from;
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) {
    return null;
  }
  return from;
};
