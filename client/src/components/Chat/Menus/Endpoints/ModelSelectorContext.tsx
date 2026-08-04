import React, { createContext, useContext, useState, useMemo, useEffect, useCallback } from 'react';
import debounce from 'lodash/debounce';
import { EModelEndpoint, PermissionBits, isAgentsEndpoint } from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';
import {
  useAgentDefaultPermissionLevel,
  useSelectorEffects,
  useKeyDialog,
  useEndpoints,
  useAuthContext,
  useLocalize,
} from '~/hooks';
import { useAgentsMapContext, useAssistantsMapContext, useLiveAnnouncer } from '~/Providers';
import {
  useGetEndpointsQuery,
  useListAgentsQuery,
  useTarsAllowedModelsQuery,
} from '~/data-provider';
import { useModelSelectorChatContext } from './ModelSelectorChatContext';
import { useAgentsMapContext, useLiveAnnouncer } from '~/Providers';
import useSelectMention from '~/hooks/Input/useSelectMention';
import { useCatalogReady } from '~/hooks/useCatalogWarmup';
import useModelSpecs from '~/hooks/Agents/specs';

type ModelSelectorContextType = {
  // State
  searchValue: string;
  selectedValues: SelectedValues;
  endpointSearchValues: Record<string, string>;
  searchResults: (t.TModelSpec | Endpoint)[] | null;
  // LibreChat
  modelSpecs: t.TModelSpec[];
  mappedEndpoints: Endpoint[];
  agentsEndpoint: Endpoint | undefined;
  agentsMap: t.TAgentsMap | undefined;
  endpointsConfig: t.TEndpointsConfig;
  /** Read once here, for the rows whose descriptions say `{{user.name}}`. */
  viewerName?: string;

  // Functions
  endpointRequiresUserKey: (endpoint: string) => boolean;
  setSelectedValues: React.Dispatch<React.SetStateAction<SelectedValues>>;
  setSearchValue: (value: string) => void;
  setEndpointSearchValue: (endpoint: string, value: string) => void;
  handleSelectSpec: (spec: t.TModelSpec) => void;
  handleSelectEndpoint: (endpoint: Endpoint) => void;
  handleSelectModel: (endpoint: Endpoint, model: string) => void;
} & ReturnType<typeof useKeyDialog>;

/** Providers offered by the model picker, in display order. */
const MODEL_ENDPOINT_ORDER: string[] = [
  EModelEndpoint.openAI,
  EModelEndpoint.google,
  EModelEndpoint.anthropic,
];

const ModelSelectorContext = createContext<ModelSelectorContextType | undefined>(undefined);

const NO_SPECS: t.TModelSpec[] = [];

export function useModelSelectorContext() {
  const context = useContext(ModelSelectorContext);
  if (context === undefined) {
    throw new Error('useModelSelectorContext must be used within a ModelSelectorProvider');
  }
  return context;
}

interface ModelSelectorProviderProps {
  children: React.ReactNode;
  startupConfig: t.TStartupConfig | undefined;
}

export function ModelSelectorProvider({ children, startupConfig }: ModelSelectorProviderProps) {
  const agentsReady = useCatalogReady('agents');
  const agentsMap = useAgentsMapContext();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { endpoint, model, spec, agent_id, getConversation, newConversation, only, onSelectModel } =
    useModelSelectorChatContext();
  const localize = useLocalize();
  const viewerName = useAuthContext().user?.name;
  const { announcePolite } = useLiveAnnouncer();
  const configuredSpecs = useModelSpecs(startupConfig);
  /** A host that stores only an endpoint and a model has no use for a spec. */
  const modelSpecs = only ? NO_SPECS : configuredSpecs;

  const permissionLevel = useAgentDefaultPermissionLevel();
  /**
   * Always query the VIEW scope so this shares one cache entry (and one paginated walk)
   * with `useAgentsMap` and `useMentions`. Asking for EDIT here spawned a second full
   * fetch under its own key, holding a duplicate copy of the whole agent list. The
   * marketplace's "my agents" framing is preserved by filtering on `isEditable`, which
   * the list endpoint resolves from the same ACL read it already performs. Agents the
   * user pinned stay in the list too, so a pinned shared agent can be picked here.
   */
  const agentsAllowed =
    !!endpointsConfig?.[EModelEndpoint.agents] && (!only || only.includes(EModelEndpoint.agents));
  const wantsEditableOnly = permissionLevel === PermissionBits.EDIT;
  const needsPinnedAgents = wantsEditableOnly && agentsReady && agentsAllowed;
  const { data: favoritesQueryData } = useGetFavoritesQuery({ enabled: needsPinnedAgents });
  const favorites = needsPinnedAgents ? favoritesQueryData : undefined;
  const pinnedAgentIdsKey = useMemo(() => {
    if (!Array.isArray(favorites)) {
      return '';
    }
    const ids = Array.from(
      new Set(
        favorites
          .map((favorite) => favorite?.agentId)
          .filter((agentId): agentId is string => !!agentId),
      ),
    ).sort();
    return JSON.stringify(ids);
  }, [favorites]);
  const pinnedAgentIds = useMemo(
    () => new Set<string>(pinnedAgentIdsKey ? (JSON.parse(pinnedAgentIdsKey) as string[]) : []),
    [pinnedAgentIdsKey],
  );
  const selectAgents = useCallback(
    (data: t.AgentListResponse) =>
      filterSelectorAgents(data?.data, { editableOnly: wantsEditableOnly, pinnedAgentIds }),
    [wantsEditableOnly, pinnedAgentIds],
  );
  const agentsQuery = useListAgentsQuery(
    { requiredPermission: PermissionBits.VIEW },
    { select: selectAgents, enabled: agentsReady },
  );

  const { mappedEndpoints: rawEndpoints, endpointRequiresUserKey } = useEndpoints({
    agents: agentsQuery.data ?? null,
    agentsQuery,
    startupConfig,
    endpointsConfig,
    only,
  });

  const { data: tarsAllowedModels } = useTarsAllowedModelsQuery();
  const tarsAllowedSet = useMemo(() => {
    if (!tarsAllowedModels) {
      return null;
    }
    return new Set(tarsAllowedModels.map((name) => name.toLowerCase()));
  }, [tarsAllowedModels]);

  const isModelLocked = useCallback(
    (endpoint: Endpoint, model: string): boolean => {
      if (!tarsAllowedSet) {
        return false;
      }
      if (isAgentsEndpoint(endpoint.value) || isAssistantsEndpoint(endpoint.value)) {
        return false;
      }
      return !tarsAllowedSet.has(model.toLowerCase());
    },
    [tarsAllowedSet],
  );

  /** Models outside the model_profile whitelist are removed from the selector entirely;
   *  an endpoint left with no allowed model drops out with them. */
  const allowedEndpoints = useMemo(() => {
    if (!tarsAllowedSet) {
      return rawEndpoints;
    }
    return rawEndpoints.flatMap((endpoint) => {
      if (isAgentsEndpoint(endpoint.value) || isAssistantsEndpoint(endpoint.value)) {
        return endpoint;
      }
      if (!endpoint.hasModels || !endpoint.models?.length) {
        return endpoint;
      }
      const models = endpoint.models.filter((item) => tarsAllowedSet.has(item.name.toLowerCase()));
      return models.length ? { ...endpoint, models } : [];
    });
  }, [rawEndpoints, tarsAllowedSet]);

  /** The agents endpoint is rendered by the brain picker, not the model picker. */
  const agentsEndpoint = useMemo(
    () => allowedEndpoints.find((endpoint) => isAgentsEndpoint(endpoint.value)),
    [allowedEndpoints],
  );

  /** Specialized brains replace agent selection, so the model picker exposes only the
   *  raw providers, in the product's fixed order. */
  const mappedEndpoints = useMemo(() => {
    const byValue = new Map(allowedEndpoints.map((endpoint) => [endpoint.value, endpoint]));
    return MODEL_ENDPOINT_ORDER.flatMap((value) => byValue.get(value) ?? []);
  }, [allowedEndpoints]);

  const getModelDisplayName = useCallback(
    (endpoint: Endpoint, model: string): string => {
      const customName = getModelName(endpoint, model);
      if (customName != null) {
        return customName;
      }

      if (isAgentsEndpoint(endpoint.value)) {
        return agentsMap?.[model]?.name ?? model;
      }

      return model;
    },
    [agentsMap],
  );

  const { onSelectEndpoint, onSelectSpec } = useSelectMention({
    // presets,
    modelSpecs,
    getConversation,
    endpointsConfig,
    newConversation,
    returnHandlers: true,
  });

  // State
  const [selectedValues, setSelectedValues] = useState<SelectedValues>(() => {
    let initialModel = model || '';
    if (isAgentsEndpoint(endpoint) && agent_id) {
      initialModel = agent_id;
    }
    return {
      endpoint: endpoint || '',
      model: initialModel,
      modelSpec: spec || '',
    };
  });
  useSelectorEffects({
    agentsMap,
    conversation: endpoint
      ? ({
          endpoint: endpoint ?? null,
          model: model ?? null,
          spec: spec ?? null,
          agent_id: agent_id ?? null,
        } as any)
      : null,
    setSelectedValues,
  });

  const [searchValue, setSearchValueState] = useState('');
  const [endpointSearchValues, setEndpointSearchValues] = useState<Record<string, string>>({});

  const keyProps = useKeyDialog();

  /** Memoized search results */
  const searchResults = useMemo(() => {
    if (!searchValue) {
      return null;
    }
    const allItems = [...modelSpecs, ...mappedEndpoints];
    return filterItems(allItems, searchValue, agentsMap, localize);
  }, [searchValue, modelSpecs, mappedEndpoints, agentsMap, localize]);

  const setDebouncedSearchValue = useMemo(
    () =>
      debounce((value: string) => {
        setSearchValueState(value);
      }, 200),
    [],
  );
  const setEndpointSearchValue = useCallback((endpoint: string, value: string) => {
    setEndpointSearchValues((prev) => ({
      ...prev,
      [endpoint]: value,
    }));
  }, []);

  const handleSelectSpec = useCallback(
    (spec: t.TModelSpec) => {
      let model = spec.preset.model ?? null;
      onSelectSpec?.(spec);
      /** Specs arrive with `preset.endpoint` materialized at config load. */
      const endpoint = spec.preset.endpoint ?? null;
      if (isAgentsEndpoint(endpoint)) {
        model = spec.preset.agent_id ?? '';
      }
      setSelectedValues({
        endpoint,
        model,
        modelSpec: spec.name,
      });
    },
    [onSelectSpec],
  );

  const handleSelectEndpoint = useCallback(
    (endpoint: Endpoint) => {
      /** A host that needs a model cannot take an endpoint on its own. */
      if (onSelectModel) {
        return;
      }
      if (!endpoint.hasModels) {
        if (endpoint.value) {
          onSelectEndpoint?.(endpoint.value);
        }
        setSelectedValues({
          endpoint: endpoint.value,
          model: '',
          modelSpec: '',
        });
      }
    },
    [onSelectEndpoint, onSelectModel],
  );

  const handleSelectModel = useCallback(
    (endpoint: Endpoint, model: string) => {
      if (isModelLocked(endpoint, model)) {
        return;
      }
      if (isAgentsEndpoint(endpoint.value)) {
        onSelectEndpoint?.(endpoint.value, {
          agent_id: model,
          model: agentsMap?.[model]?.model ?? '',
        });
      } else if (endpoint.value) {
        onSelectEndpoint?.(endpoint.value, { model });
      }
      setSelectedValues({
        endpoint: endpoint.value,
        model,
        modelSpec: '',
      });

      const modelDisplayName = getModelDisplayName(endpoint, model);
      const announcement = localize('com_ui_model_selected', { 0: modelDisplayName });
      announcePolite({ message: announcement, isStatus: true });
    },
    [
      agentsMap,
      announcePolite,
      assistantsMap,
      getModelDisplayName,
      isModelLocked,
      localize,
      onSelectEndpoint,
    ],
  );

  /** A stale default/last selection can point at a model the whitelist no longer exposes
   *  (e.g. from localStorage predating it) — switch to the first remaining one. */
  useEffect(() => {
    if (!tarsAllowedSet) {
      return;
    }
    const { endpoint: endpointValue, model: selectedModel, modelSpec } = selectedValues;
    if (!endpointValue || !selectedModel || modelSpec) {
      return;
    }
    const selectedEndpoint = mappedEndpoints.find((item) => item.value === endpointValue);
    if (!selectedEndpoint || !isModelLocked(selectedEndpoint, selectedModel)) {
      return;
    }
    const fallback = selectedEndpoint.models?.[0];
    if (fallback) {
      handleSelectModel(selectedEndpoint, fallback.name);
    }
  }, [tarsAllowedSet, selectedValues, mappedEndpoints, isModelLocked, handleSelectModel]);

  const value = useMemo(
    () => ({
      searchValue,
      searchResults,
      selectedValues,
      endpointSearchValues,
      agentsMap,
      modelSpecs,
      mappedEndpoints,
      agentsEndpoint,
      endpointsConfig,
      viewerName,
      handleSelectSpec,
      handleSelectModel,
      setSelectedValues,
      handleSelectEndpoint,
      setEndpointSearchValue,
      endpointRequiresUserKey,
      setSearchValue: setDebouncedSearchValue,
      ...keyProps,
    }),
    [
      searchValue,
      searchResults,
      selectedValues,
      endpointSearchValues,
      agentsMap,
      modelSpecs,
      mappedEndpoints,
      agentsEndpoint,
      endpointsConfig,
      viewerName,
      handleSelectSpec,
      handleSelectModel,
      setSelectedValues,
      handleSelectEndpoint,
      setEndpointSearchValue,
      endpointRequiresUserKey,
      setDebouncedSearchValue,
      keyProps,
    ],
  );

  return <ModelSelectorContext.Provider value={value}>{children}</ModelSelectorContext.Provider>;
}
