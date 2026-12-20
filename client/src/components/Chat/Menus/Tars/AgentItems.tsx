import { useMemo, useCallback } from 'react';
import * as Ariakit from '@ariakit/react';
import { CheckCircle2 } from 'lucide-react';
import { isTarsLangflowAgentId } from 'librechat-data-provider';
import type { TTarsAgentOwnership } from 'librechat-data-provider';
import type { Endpoint } from '~/common';
import {
  ownerLineOf,
  ownershipOf,
  OwnershipIcon,
  OwnershipFilter,
  OwnershipHeading,
  compareAgentNames,
  useOwnershipFilter,
  AGENT_OWNERSHIP_ORDER,
  matchesOwnershipFilter,
} from '~/components/Agents/Ownership';
import { EndpointModelItem } from '../Endpoints/components/EndpointModelItem';
import { useModelSelectorContext } from '../Endpoints/ModelSelectorContext';
import { useFavorites, useLocalize, useAuthContext } from '~/hooks';
import { CustomMenu as Menu } from '../Endpoints/CustomMenu';

type AgentRow = { id: string; name: string; kind: TTarsAgentOwnership; ownerLine?: string };

/** One icon element per kind, built once so the memoized rows keep stable props. */
const KIND_ICONS = Object.fromEntries(
  AGENT_OWNERSHIP_ORDER.map((kind) => [
    kind,
    <OwnershipIcon key={kind} ownership={kind} className="size-6" />,
  ]),
) as Record<TTarsAgentOwnership, React.ReactNode>;

/**
 * The agents submenu of the brain picker. Lists the Agent Builder agents the marketplace
 * would list (the endpoint is loaded with view permissions), filtered by the shared
 * 我的 / 分享給我 / 其他人 / 全部 choice the builder's agent select also uses, grouped by kind
 * and name-sorted within each (`compareAgentNames`, the builder's order too). Workflow agents
 * mirrored from Langflow flows are left out: a flow is used as a tool inside an agent, not
 * chatted with.
 */
function AgentItems({ endpoint }: { endpoint: Endpoint }) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const [ownershipFilter, setOwnershipFilter] = useOwnershipFilter();
  const { agentsMap, selectedValues, endpointSearchValues, setEndpointSearchValue } =
    useModelSelectorContext();
  /** Owned here rather than per row: each `useFavorites` call opens its own jotai and
   *  React Query subscriptions, which at agent-list scale is thousands of live ones. */
  const { isFavoriteAgent, toggleFavoriteAgent } = useFavorites();
  const {
    endpoint: selectedEndpoint,
    model: selectedModel,
    modelSpec: selectedSpec,
  } = selectedValues;

  const searchValue = endpointSearchValues[endpoint.value] || '';
  const isEndpointSelected = !selectedSpec && selectedEndpoint === endpoint.value;
  const selectedAgentId = isEndpointSelected ? selectedModel : null;

  const { groups, shownCount, hasOthers } = useMemo(() => {
    const term = searchValue.trim().toLowerCase();
    const buckets = new Map<TTarsAgentOwnership, AgentRow[]>(
      AGENT_OWNERSHIP_ORDER.map((kind) => [kind, []]),
    );
    let others = false;
    for (const model of endpoint.models ?? []) {
      if (isTarsLangflowAgentId(model.name)) {
        continue;
      }
      const agent = agentsMap?.[model.name];
      const kind = ownershipOf(agent, user?.id);
      others ||= kind === 'other';
      if (model.name !== selectedAgentId && !matchesOwnershipFilter(kind, ownershipFilter)) {
        continue;
      }
      const name = endpoint.agentNames?.[model.name] ?? model.name;
      if (term && !name.toLowerCase().includes(term)) {
        continue;
      }
      const ownerLine = ownerLineOf(kind, agent?.tars_author_name, localize) ?? undefined;
      buckets.get(kind)?.push({ id: model.name, name, kind, ownerLine });
    }
    const byKind = AGENT_OWNERSHIP_ORDER.flatMap((kind) => {
      const rows = buckets.get(kind) ?? [];
      return rows.length > 0
        ? [{ kind, rows: rows.sort((a, b) => compareAgentNames(a.name, b.name)) }]
        : [];
    });
    const count = byKind.reduce((total, group) => total + group.rows.length, 0);
    return { groups: byKind, shownCount: count, hasOthers: others };
  }, [
    endpoint.models,
    endpoint.agentNames,
    agentsMap,
    user?.id,
    ownershipFilter,
    selectedAgentId,
    searchValue,
    localize,
  ]);

  const onToggleFavorite = useCallback(
    (modelId: string) => toggleFavoriteAgent(modelId),
    [toggleFavoriteAgent],
  );

  const renderRow = (row: AgentRow) => (
    <EndpointModelItem
      key={`agent-${row.id}`}
      modelId={row.id}
      endpoint={endpoint}
      isFavorite={isFavoriteAgent(row.id)}
      onToggleFavorite={onToggleFavorite}
      leading={KIND_ICONS[row.kind]}
      description={row.ownerLine}
    />
  );

  return (
    <Menu
      id={`endpoint-${endpoint.value}-menu`}
      searchValue={searchValue}
      onSearch={(value) => setEndpointSearchValue(endpoint.value, value)}
      combobox={<input placeholder=" " />}
      comboboxLabel={localize('com_endpoint_search_var', { 0: endpoint.label })}
      label={
        <div className="group flex w-full min-w-0 items-center justify-between gap-1.5 py-1 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            {endpoint.icon && (
              <div className="flex shrink-0 items-center justify-center" aria-hidden="true">
                {endpoint.icon}
              </div>
            )}
            <span className="truncate text-left">{endpoint.label}</span>
          </div>
          {isEndpointSelected && (
            <>
              <CheckCircle2 className="text-text-primary size-4 shrink-0" aria-hidden="true" />
              <Ariakit.VisuallyHidden>{localize('com_a11y_selected')}</Ariakit.VisuallyHidden>
            </>
          )}
        </div>
      }
    >
      <div className="px-1.5 pb-1.5">
        <OwnershipFilter
          value={ownershipFilter}
          onChange={setOwnershipFilter}
          hasOthers={hasOthers}
        />
        {shownCount === 0 && (
          <p className="text-text-secondary px-1 pt-2 text-xs">
            {localize('com_ui_tars_agent_filter_empty')}
          </p>
        )}
      </div>
      {groups.length < 2
        ? groups.flatMap((group) => group.rows.map(renderRow))
        : groups.map((group, index) => (
            <Ariakit.ComboboxGroup
              key={group.kind}
              className={index > 0 ? 'border-border-light mt-1 border-t pt-1' : undefined}
            >
              <Ariakit.ComboboxGroupLabel className="px-3 pt-1 pb-1 text-xs">
                <OwnershipHeading ownership={group.kind} count={group.rows.length} />
              </Ariakit.ComboboxGroupLabel>
              {group.rows.map(renderRow)}
            </Ariakit.ComboboxGroup>
          ))}
    </Menu>
  );
}

export default AgentItems;
