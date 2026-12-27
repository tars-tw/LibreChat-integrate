import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
} from 'react';
import debounce from 'lodash/debounce';
import { useSetRecoilState } from 'recoil';
import {
  Constants,
  EModelEndpoint,
  PermissionBits,
  isAgentsEndpoint,
  getEndpointField,
} from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';
import type { ModelsNotice } from './notice';
import {
  useGetEndpointsQuery,
  useListAgentsQuery,
  useTarsModelsQuery,
  useTarsModelLabelsQuery,
  useTarsAllowedModelsQuery,
} from '~/data-provider';
import {
  useSelectorEffects,
  useKeyDialog,
  useEndpoints,
  useAuthContext,
  useLocalize,
} from '~/hooks';
import { useModelSelectorChatContext } from './ModelSelectorChatContext';
import { compareModelNames, isTarsProviderKeyMissing } from '~/utils';
import { useAgentsMapContext, useLiveAnnouncer } from '~/Providers';
import useSelectMention from '~/hooks/Input/useSelectMention';
import { useCatalogReady } from '~/hooks/useCatalogWarmup';
import { MODEL_ENDPOINT_ORDER } from '~/utils/startModel';
import { filterItems, getModelName } from './utils';
import useModelSpecs from '~/hooks/Agents/specs';
import useEndpointFallback from './fallback';
import { getModelsNotice } from './notice';
import { pickModelNames } from './labels';
import store from '~/store';

export type ModelTarget = { endpoint: Endpoint; model: string };

type ModelSelectorContextType = {
  // State
  searchValue: string;
  selectedValues: SelectedValues;
  endpointSearchValues: Record<string, string>;
  searchResults: (t.TModelSpec | Endpoint)[] | null;
  // LibreChat
  modelSpecs: t.TModelSpec[];
  mappedEndpoints: Endpoint[];
  /** The model an admin made the start of new chats, once an endpoint here lists it. */
  defaultTarget?: ModelTarget;
  /** Set while the models this user may pick are unknown: no model is offered then. */
  modelsNotice: ModelsNotice;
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

const ORDERED_MODEL_ENDPOINTS = new Set(MODEL_ENDPOINT_ORDER);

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

  /**
   * The brain menu lists what the marketplace lists — every agent the user may view,
   * not just the ones they may edit — since the marketplace row is gone from the menu.
   * The VIEW scope also shares one cache entry (and one paginated walk) with
   * `useAgentsMap` and `useMentions` instead of spawning a second full fetch.
   */
  const selectAgents = useCallback((data: t.AgentListResponse) => data?.data, []);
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

  const { data: tarsAllowedModels, isError: tarsModelsFailed } = useTarsAllowedModelsQuery();
  const modelsNotice = getModelsNotice({
    enabled: startupConfig?.tarsAuth === true,
    known: tarsAllowedModels !== undefined,
    failed: tarsModelsFailed,
  });
  const { data: tarsModelLabels } = useTarsModelLabelsQuery();
  const tarsDefaultModel = useTarsModelsQuery().data?.defaultModel?.toLowerCase();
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
      if (isAgentsEndpoint(endpoint.value)) {
        return false;
      }
      return !tarsAllowedSet.has(model.toLowerCase());
    },
    [tarsAllowedSet],
  );

  /** Models outside the model_profile whitelist are removed from the selector entirely;
   *  an endpoint left with no allowed model drops out with them. Each endpoint's models are
   *  listed newest first by the name they show (`compareModelNames`). */
  const allowedEndpoints = useMemo(
    () =>
      rawEndpoints.flatMap((endpoint) => {
        if (isAgentsEndpoint(endpoint.value)) {
          return endpoint;
        }
        if (!endpoint.hasModels || !endpoint.models?.length) {
          return endpoint;
        }
        if (!tarsAllowedSet) {
          return {
            ...endpoint,
            models: [...endpoint.models].sort((a, b) => compareModelNames(a.name, b.name)),
          };
        }
        const models = endpoint.models.filter((item) =>
          tarsAllowedSet.has(item.name.toLowerCase()),
        );
        if (!models.length) {
          return [];
        }
        const modelNames = pickModelNames(models, tarsModelLabels);
        const shownName = (model: string) => modelNames?.[model] ?? model;
        models.sort((a, b) => compareModelNames(shownName(a.name), shownName(b.name)));
        return { ...endpoint, models, modelNames };
      }),
    [rawEndpoints, tarsAllowedSet, tarsModelLabels],
  );

  /** The agents endpoint is rendered by the brain picker, not the model picker. */
  const agentsEndpoint = useMemo(
    () => allowedEndpoints.find((endpoint) => isAgentsEndpoint(endpoint.value)),
    [allowedEndpoints],
  );

  /** Specialized brains replace agent selection, so the model picker exposes only the
   *  raw providers, in the product's fixed order — followed by every custom endpoint
   *  (e.g. the pwc_tars-discovered vLLM host), which is config-driven and so has no
   *  slot in that fixed order. Custom endpoints are already availability-gated in
   *  `useEndpoints`, so anything reaching here has at least one loaded model. */
  const mappedEndpoints = useMemo(() => {
    const byValue = new Map<string, Endpoint>();
    const custom: Endpoint[] = [];
    for (const endpoint of allowedEndpoints) {
      if (isTarsProviderKeyMissing(endpointsConfig, endpoint.value, startupConfig?.tarsAuth)) {
        continue;
      }
      if (ORDERED_MODEL_ENDPOINTS.has(endpoint.value)) {
        byValue.set(endpoint.value, endpoint);
        continue;
      }
      if (getEndpointField(endpointsConfig, endpoint.value, 'type') === EModelEndpoint.custom) {
        custom.push(endpoint);
      }
    }
    return [...MODEL_ENDPOINT_ORDER.flatMap((value) => byValue.get(value) ?? []), ...custom];
  }, [allowedEndpoints, endpointsConfig, startupConfig?.tarsAuth]);

  const defaultTarget = useMemo((): ModelTarget | undefined => {
    if (!tarsDefaultModel) {
      return undefined;
    }
    for (const item of mappedEndpoints) {
      const match = item.models?.find(({ name }) => name.toLowerCase() === tarsDefaultModel);
      if (match) {
        return { endpoint: item, model: match.name };
      }
    }
    return undefined;
  }, [mappedEndpoints, tarsDefaultModel]);

  const getModelDisplayName = useCallback(
    (endpoint: Endpoint, model: string): string => {
      const customName = getModelName(endpoint, model);
      if (customName != null) {
        return customName;
      }

      if (isAgentsEndpoint(endpoint.value)) {
        return agentsMap?.[model]?.name ?? model;
      }

      return endpoint.modelNames?.[model] ?? model;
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
      if (onSelectModel) {
        onSelectModel(endpoint.value, model);
      } else if (isAgentsEndpoint(endpoint.value)) {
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
      getModelDisplayName,
      isModelLocked,
      localize,
      onSelectEndpoint,
      onSelectModel,
    ],
  );

  /** A stale default/last selection can point at a model the whitelist no longer exposes
   *  (e.g. from localStorage predating it, or a `?model=` link). A new chat takes the default
   *  model; otherwise the first remaining one is swapped in on the current conversation, not
   *  through `handleSelectModel`: starting a new conversation navigates, and the route then
   *  re-applies the remembered (stale) setup, which traded the two models back and forth until
   *  React aborted the render. Once per stale selection, so nothing that restores it can loop.
   *  A host keeps its own selection, so it is left to the host. */
  const setConversation = useSetRecoilState(store.conversationByIndex(0));
  const replacedLockedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!tarsAllowedSet || onSelectModel) {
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
    const conversationId = getConversation()?.conversationId ?? '';
    const preferred = conversationId === Constants.NEW_CONVO ? defaultTarget : undefined;
    const fallback = selectedEndpoint.models?.[0]?.name;
    const lockedKey = `${conversationId}|${endpointValue}|${selectedModel}`;
    if ((!preferred && !fallback) || replacedLockedRef.current === lockedKey) {
      return;
    }
    replacedLockedRef.current = lockedKey;
    if (preferred) {
      handleSelectModel(preferred.endpoint, preferred.model);
      return;
    }
    setConversation((prev) =>
      prev?.endpoint === endpointValue && prev.model === selectedModel
        ? { ...prev, model: fallback }
        : prev,
    );
    setSelectedValues({ endpoint: endpointValue, model: fallback ?? '', modelSpec: '' });
  }, [
    defaultTarget,
    onSelectModel,
    tarsAllowedSet,
    selectedValues,
    mappedEndpoints,
    isModelLocked,
    getConversation,
    setConversation,
    handleSelectModel,
  ]);

  useEndpointFallback({
    enabled: startupConfig?.tarsAuth === true && !onSelectModel && !spec && modelsNotice == null,
    endpoint,
    endpoints: mappedEndpoints,
    preferred: defaultTarget,
    onSelect: handleSelectModel,
    getConversation,
  });

  const value = useMemo(
    () => ({
      searchValue,
      searchResults,
      selectedValues,
      endpointSearchValues,
      agentsMap,
      modelSpecs,
      mappedEndpoints,
      defaultTarget,
      modelsNotice,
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
      defaultTarget,
      modelsNotice,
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
