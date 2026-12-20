import { useMemo, useCallback } from 'react';
import { isTarsLangflowAgentId } from 'librechat-data-provider';
import type { Agent, TTarsAgentOwnership } from 'librechat-data-provider';
import type { OptionWithIcon } from '~/common';
import {
  ownerLineOf,
  ownershipOf,
  OwnershipIcon,
  sortByOwnership,
  OwnershipFilter,
  OwnershipHeading,
  useOwnershipFilter,
  isAgentOwnershipFilter,
  matchesOwnershipFilter,
} from '~/components/Agents/Ownership';
import { useLocalize, useAuthContext } from '~/hooks';

/** Rows lead with the kind's icon; rows naming the owner under the name take two lines. */
const AGENT_ROW_HEIGHT = 40;
const OWNER_LINE_ROW_HEIGHT = 52;
const SECTION_ROW_HEIGHT = 32;

type ScheduleAgent = Pick<Agent, 'id' | 'name' | 'author' | 'tars_ownership' | 'tars_author_name'>;

const renderSection = (section: string, count: number) =>
  isAgentOwnershipFilter(section) && section !== 'all' ? (
    <OwnershipHeading ownership={section} count={count} />
  ) : (
    section
  );

/**
 * The schedule dialog's agent options: Agent Builder agents under the 我的 / 分享給我 /
 * 其他人 / 全部 filter the builder's agent select and the chat menu share. Workflow agents
 * mirrored from Langflow flows are left out, since a flow is a tool inside an agent; the
 * agent a schedule already runs, and the one picked, stay listed whatever they are, so an
 * edit never blanks the field.
 */
export default function useScheduleAgents(
  agents: ScheduleAgent[] | undefined,
  { selectedId, savedId }: { selectedId: string; savedId?: string },
) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const [filter, setFilter] = useOwnershipFilter();

  const listing = useMemo(() => {
    const kindById = new Map<string, TTarsAgentOwnership>();
    const ownerLines = new Map<string, string>();
    const listed: ScheduleAgent[] = [];
    let hasOthers = false;
    for (const agent of agents ?? []) {
      const kept = agent.id === selectedId || agent.id === savedId;
      if (!kept && isTarsLangflowAgentId(agent.id)) {
        continue;
      }
      const kind = ownershipOf(agent, user?.id);
      hasOthers ||= kind === 'other';
      if (!kept && !matchesOwnershipFilter(kind, filter)) {
        continue;
      }
      kindById.set(agent.id, kind);
      const line = ownerLineOf(kind, agent.tars_author_name, localize);
      if (line) {
        ownerLines.set(agent.id, line);
      }
      listed.push(agent);
    }
    const items: OptionWithIcon[] = sortByOwnership(
      listed,
      (agent) => kindById.get(agent.id) ?? 'mine',
      (agent) => agent.name || agent.id,
    ).map((agent) => ({ label: agent.name || agent.id, value: agent.id }));
    return { items, kindById, ownerLines, hasOthers };
  }, [agents, selectedId, savedId, filter, user?.id, localize]);

  const sectionOf = useCallback(
    (item: OptionWithIcon) => listing.kindById.get(String(item.value)),
    [listing.kindById],
  );

  const optionHeightOf = useCallback(
    (item: OptionWithIcon) =>
      listing.ownerLines.has(String(item.value)) ? OWNER_LINE_ROW_HEIGHT : AGENT_ROW_HEIGHT,
    [listing.ownerLines],
  );

  const renderOption = useCallback(
    (item: OptionWithIcon) => {
      const id = String(item.value);
      const ownerLine = listing.ownerLines.get(id);
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          <OwnershipIcon ownership={listing.kindById.get(id) ?? 'mine'} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{item.label}</span>
            {ownerLine && <span className="text-text-secondary truncate text-xs">{ownerLine}</span>}
          </span>
        </span>
      );
    },
    [listing.ownerLines, listing.kindById],
  );

  const listHeader = (
    <div className="px-2 pb-1.5">
      <OwnershipFilter value={filter} onChange={setFilter} hasOthers={listing.hasOthers} />
      {agents != null && listing.items.length === 0 && (
        <p className="text-text-secondary px-1 pt-2 text-xs">
          {localize('com_ui_tars_agent_filter_empty')}
        </p>
      )}
    </div>
  );

  return {
    items: listing.items,
    listProps: {
      listHeader,
      sectionOf,
      renderSection,
      sectionHeight: SECTION_ROW_HEIGHT,
      renderOption,
      optionHeight: AGENT_ROW_HEIGHT,
      optionHeightOf,
    },
  };
}
