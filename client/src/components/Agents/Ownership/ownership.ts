import { TARS_AGENT_OWNERSHIP } from 'librechat-data-provider';
import type { Agent, TTarsAgentOwnership } from 'librechat-data-provider';
import type { TAgentOwnershipFilter } from '~/store/ownership';
import type { LocalizeFunction } from '~/common';
import type { TranslationKeys } from '~/hooks';

type OwnedAgent = Pick<Agent, 'author' | 'tars_ownership' | 'tars_author_name'>;

/** The order the kinds are listed in, and the order of their sections. */
export const AGENT_OWNERSHIP_ORDER: readonly TTarsAgentOwnership[] = [
  TARS_AGENT_OWNERSHIP.mine,
  TARS_AGENT_OWNERSHIP.shared,
  TARS_AGENT_OWNERSHIP.other,
];

export const AGENT_OWNERSHIP_FILTERS: readonly TAgentOwnershipFilter[] = [
  ...AGENT_OWNERSHIP_ORDER,
  'all',
];

export const OWNERSHIP_FILTER_LABELS: Record<TAgentOwnershipFilter, TranslationKeys> = {
  mine: 'com_ui_tars_agent_filter_mine',
  shared: 'com_ui_tars_agent_filter_shared',
  other: 'com_ui_tars_agent_filter_others',
  all: 'com_ui_tars_agent_filter_all',
};

export const OWNERSHIP_SECTION_LABELS: Record<TTarsAgentOwnership, TranslationKeys> = {
  mine: 'com_ui_tars_agent_section_mine',
  shared: 'com_ui_tars_agent_section_shared',
  other: 'com_ui_tars_agent_section_others',
};

export const isAgentOwnershipFilter = (value: unknown): value is TAgentOwnershipFilter =>
  typeof value === 'string' && (AGENT_OWNERSHIP_FILTERS as readonly string[]).includes(value);

/**
 * Whose agent this is for the caller. A server that does not label its list leaves the
 * author check: the caller's own, or one that reached them by a share.
 */
export function ownershipOf(
  agent: OwnedAgent | null | undefined,
  userId: string | undefined,
): TTarsAgentOwnership {
  if (agent?.tars_ownership) {
    return agent.tars_ownership;
  }
  if (agent?.author == null || userId == null || String(agent.author) === userId) {
    return TARS_AGENT_OWNERSHIP.mine;
  }
  return TARS_AGENT_OWNERSHIP.shared;
}

export const matchesOwnershipFilter = (
  ownership: TTarsAgentOwnership,
  filter: TAgentOwnershipFilter,
): boolean => filter === 'all' || ownership === filter;

/** Lists the kinds in `AGENT_OWNERSHIP_ORDER`, keeping each kind's own order. */
export function sortByOwnership<T>(items: T[], kindOf: (item: T) => TTarsAgentOwnership): T[] {
  const buckets = new Map<TTarsAgentOwnership, T[]>(
    AGENT_OWNERSHIP_ORDER.map((kind) => [kind, []]),
  );
  for (const item of items) {
    buckets.get(kindOf(item))?.push(item);
  }
  return AGENT_OWNERSHIP_ORDER.flatMap((kind) => buckets.get(kind) ?? []);
}

/** The line naming who an agent belongs to, or `null` for the caller's own. */
export function ownerLineOf(
  ownership: TTarsAgentOwnership,
  authorName: string | undefined,
  localize: LocalizeFunction,
): string | null {
  if (ownership === TARS_AGENT_OWNERSHIP.mine) {
    return null;
  }
  const name = authorName || localize('com_ui_tars_agent_unknown_author');
  return localize(
    ownership === TARS_AGENT_OWNERSHIP.shared
      ? 'com_ui_tars_agent_shared_by'
      : 'com_ui_tars_agent_created_by',
    { 0: name },
  );
}
