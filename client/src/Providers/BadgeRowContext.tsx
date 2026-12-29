import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { useSetRecoilState } from 'recoil';
import {
  Tools,
  Constants,
  EModelEndpoint,
  LocalStorageKeys,
  AgentCapabilities,
  TARS_DESIGNER_TOGGLE,
} from 'librechat-data-provider';
import type { TAgentsEndpoint, TEphemeralAgent } from 'librechat-data-provider';
import {
  useMCPServerManager,
  useSearchApiKeyForm,
  useGetAgentsConfig,
  useToolToggle,
} from '~/hooks';
import useTarsPluginTools from '~/hooks/Tars/useTarsPluginTools';
import useTarsMcpTools from '~/hooks/MCP/useTarsMcpTools';
import { getTimestampedValue } from '~/utils/timestamps';
import { useGetStartupConfig } from '~/data-provider';
import { ephemeralAgentByConvoId } from '~/store';

interface BadgeRowContextType {
  conversationId?: string | null;
  storageContextKey?: string;
  agentsConfig?: TAgentsEndpoint | null;
  skills: ReturnType<typeof useToolToggle>;
  memory: ReturnType<typeof useToolToggle>;
  webSearch: ReturnType<typeof useToolToggle>;
  /** Web search runs on OpenAI's own tool for this chat, so the search provider's key is not needed. */
  nativeWebSearch: boolean;
  /** The country OpenAI's own web search runs in (`OPENAI_WEB_SEARCH_COUNTRIES`). */
  webSearchCountry: ReturnType<typeof useToolToggle>;
  sqlAgent: ReturnType<typeof useToolToggle>;
  ragAgent: ReturnType<typeof useToolToggle>;
  chartAgent: ReturnType<typeof useToolToggle>;
  fileAgent: ReturnType<typeof useToolToggle>;
  scenarioDesigner: ReturnType<typeof useToolToggle>;
  artifacts: ReturnType<typeof useToolToggle>;
  fileSearch: ReturnType<typeof useToolToggle>;
  codeInterpreter: ReturnType<typeof useToolToggle>;
  searchApiKeyForm: ReturnType<typeof useSearchApiKeyForm>;
  mcpServerManager: ReturnType<typeof useMCPServerManager>;
  tarsMcpTools: ReturnType<typeof useTarsMcpTools>;
  tarsPlugins: ReturnType<typeof useTarsPluginTools>;
}

const BadgeRowContext = createContext<BadgeRowContextType | undefined>(undefined);

export function useBadgeRowContext() {
  return useContext(BadgeRowContext);
}

interface BadgeRowProviderProps {
  children: React.ReactNode;
  isSubmitting?: boolean;
  conversationId?: string | null;
  specName?: string | null;
  /** The chat's endpoint, which decides whether OpenAI's own web search applies. */
  endpoint?: string | null;
  observeToolAuthorization?: boolean;
}

export default function BadgeRowProvider({
  children,
  isSubmitting,
  conversationId,
  specName,
  endpoint,
  observeToolAuthorization = false,
}: BadgeRowProviderProps) {
  const lastContextKeyRef = useRef<string>('');
  const hasInitializedRef = useRef(false);
  const { agentsConfig } = useGetAgentsConfig();
  const { data: startupConfig } = useGetStartupConfig();
  const key = conversationId ?? Constants.NEW_CONVO;
  const hasModelSpecs = (startupConfig?.modelSpecs?.list?.length ?? 0) > 0;

  /**
   * Compute the storage context key for non-spec persistence:
   * - `__defaults__`: specs configured but none active → shared defaults key
   * - undefined: spec active (no persistence) or no specs configured (original behavior)
   *
   * When a spec is active, tool/MCP state is NOT persisted — the admin's spec
   * configuration is always applied fresh. Only non-spec user preferences persist.
   */
  const storageContextKey = useMemo(() => {
    if (!specName && hasModelSpecs) {
      return Constants.spec_defaults_key as string;
    }
    return undefined;
  }, [specName, hasModelSpecs]);

  /**
   * Compute the storage suffix for reading localStorage defaults:
   * - New conversations read from environment key (spec or non-spec defaults)
   * - Existing conversations read from conversation key (per-conversation state)
   */
  const isNewConvo = key === Constants.NEW_CONVO;
  const storageSuffix = isNewConvo && storageContextKey ? storageContextKey : key;

  const setEphemeralAgent = useSetRecoilState(ephemeralAgentByConvoId(key));

  /** Initialize ephemeralAgent from localStorage on mount and when conversation/spec changes.
   *  Skipped when a spec is active — applyModelSpecEphemeralAgent handles both new conversations
   *  (pure spec values) and existing conversations (spec values + localStorage overrides). */
  useEffect(() => {
    if (isSubmitting) {
      return;
    }
    if (specName) {
      // Spec active: applyModelSpecEphemeralAgent handles all state (spec base + localStorage
      // overrides for existing conversations). Reset init flag so switching back to non-spec
      // triggers a fresh re-init.
      hasInitializedRef.current = false;
      return;
    }
    // Check if this is a new conversation/spec or the first load
    if (!hasInitializedRef.current || lastContextKeyRef.current !== storageSuffix) {
      hasInitializedRef.current = true;
      lastContextKeyRef.current = storageSuffix;

      const codeToggleKey = `${LocalStorageKeys.LAST_CODE_TOGGLE_}${storageSuffix}`;
      const webSearchToggleKey = `${LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_}${storageSuffix}`;
      const webSearchCountryKey = `${LocalStorageKeys.LAST_WEB_SEARCH_COUNTRY_}${storageSuffix}`;
      const fileSearchToggleKey = `${LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_}${storageSuffix}`;
      const artifactsToggleKey = `${LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_}${storageSuffix}`;
      const skillsToggleKey = `${LocalStorageKeys.LAST_SKILLS_TOGGLE_}${storageSuffix}`;
      const memoryToggleKey = `${LocalStorageKeys.LAST_MEMORY_TOGGLE_}${storageSuffix}`;
      const sqlAgentToggleKey = `${LocalStorageKeys.LAST_SQL_AGENT_TOGGLE_}${storageSuffix}`;
      const ragAgentToggleKey = `${LocalStorageKeys.LAST_RAG_AGENT_TOGGLE_}${storageSuffix}`;
      const chartAgentToggleKey = `${LocalStorageKeys.LAST_CHART_AGENT_TOGGLE_}${storageSuffix}`;
      const fileAgentToggleKey = `${LocalStorageKeys.LAST_FILE_AGENT_TOGGLE_}${storageSuffix}`;
      const scenarioDesignerToggleKey = `${LocalStorageKeys.LAST_SCENARIO_DESIGNER_TOGGLE_}${storageSuffix}`;

      const codeToggleValue = getTimestampedValue(codeToggleKey);
      const webSearchToggleValue = getTimestampedValue(webSearchToggleKey);
      const webSearchCountryValue = getTimestampedValue(webSearchCountryKey);
      const fileSearchToggleValue = getTimestampedValue(fileSearchToggleKey);
      const artifactsToggleValue = getTimestampedValue(artifactsToggleKey);
      const skillsToggleValue = getTimestampedValue(skillsToggleKey);
      const memoryToggleValue = getTimestampedValue(memoryToggleKey);
      const sqlAgentToggleValue = getTimestampedValue(sqlAgentToggleKey);
      const ragAgentToggleValue = getTimestampedValue(ragAgentToggleKey);
      const chartAgentToggleValue = getTimestampedValue(chartAgentToggleKey);
      const fileAgentToggleValue = getTimestampedValue(fileAgentToggleKey);
      /** 情境設計師 is turned on per chat: a new chat never restores it. */
      const scenarioDesignerToggleValue = isNewConvo
        ? null
        : getTimestampedValue(scenarioDesignerToggleKey);

      const initialValues: Record<string, boolean | string> = {};

      if (codeToggleValue !== null) {
        try {
          initialValues[Tools.execute_code] = JSON.parse(codeToggleValue);
        } catch (e) {
          console.error('Failed to parse code toggle value:', e);
        }
      }

      if (webSearchToggleValue !== null) {
        try {
          initialValues[Tools.web_search] = JSON.parse(webSearchToggleValue);
        } catch (e) {
          console.error('Failed to parse web search toggle value:', e);
        }
      }

      if (webSearchCountryValue !== null) {
        try {
          initialValues.web_search_country = JSON.parse(webSearchCountryValue);
        } catch (e) {
          console.error('Failed to parse web search country value:', e);
        }
      }

      if (fileSearchToggleValue !== null) {
        try {
          initialValues[Tools.file_search] = JSON.parse(fileSearchToggleValue);
        } catch (e) {
          console.error('Failed to parse file search toggle value:', e);
        }
      }

      if (artifactsToggleValue !== null) {
        try {
          initialValues[AgentCapabilities.artifacts] = JSON.parse(artifactsToggleValue);
        } catch (e) {
          console.error('Failed to parse artifacts toggle value:', e);
        }
      }

      if (skillsToggleValue !== null) {
        try {
          initialValues[AgentCapabilities.skills] = JSON.parse(skillsToggleValue);
        } catch (e) {
          console.error('Failed to parse skills toggle value:', e);
        }
      }

      if (memoryToggleValue !== null) {
        try {
          initialValues[Tools.memory] = JSON.parse(memoryToggleValue);
        } catch (e) {
          console.error('Failed to parse memory toggle value:', e);
        }
      }

      if (sqlAgentToggleValue !== null) {
        try {
          initialValues[Tools.sql_agent] = JSON.parse(sqlAgentToggleValue);
        } catch (e) {
          console.error('Failed to parse SQL agent toggle value:', e);
        }
      }

      if (ragAgentToggleValue !== null) {
        try {
          initialValues[Tools.rag_agent] = JSON.parse(ragAgentToggleValue);
        } catch (e) {
          console.error('Failed to parse RAG agent toggle value:', e);
        }
      }

      if (chartAgentToggleValue !== null) {
        try {
          initialValues[Tools.chart_agent] = JSON.parse(chartAgentToggleValue);
        } catch (e) {
          console.error('Failed to parse chart agent toggle value:', e);
        }
      }

      if (fileAgentToggleValue !== null) {
        try {
          initialValues[AgentCapabilities.file_agent] = JSON.parse(fileAgentToggleValue);
        } catch (e) {
          console.error('Failed to parse file agent toggle value:', e);
        }
      }

      if (scenarioDesignerToggleValue !== null) {
        try {
          initialValues[TARS_DESIGNER_TOGGLE] = JSON.parse(scenarioDesignerToggleValue);
        } catch (e) {
          console.error('Failed to parse scenario designer toggle value:', e);
        }
      }

      const hasOverrides = Object.keys(initialValues).length > 0;

      /** Read persisted MCP values from localStorage */
      let mcpOverrides: string[] | null = null;
      const mcpStorageKey = `${LocalStorageKeys.LAST_MCP_}${storageSuffix}`;
      const mcpRaw = localStorage.getItem(mcpStorageKey);
      if (mcpRaw !== null) {
        try {
          const parsed = JSON.parse(mcpRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            mcpOverrides = parsed;
          }
        } catch (e) {
          console.error('Failed to parse MCP values:', e);
        }
      }

      setEphemeralAgent((prev) => {
        if (prev == null) {
          /** ephemeralAgent is null — use localStorage defaults */
          if (hasOverrides || mcpOverrides) {
            const result: TEphemeralAgent = { ...initialValues };
            if (mcpOverrides) {
              result.mcp = mcpOverrides;
            }
            return result;
          }
          return prev;
        }
        /** ephemeralAgent already has values (from prior state).
         *  Only fill in undefined keys from localStorage. */
        let changed = false;
        const result = { ...prev };
        for (const [toolKey, value] of Object.entries(initialValues)) {
          if (result[toolKey] === undefined) {
            result[toolKey] = value;
            changed = true;
          }
        }
        if (mcpOverrides && result.mcp === undefined) {
          result.mcp = mcpOverrides;
          changed = true;
        }
        return changed ? result : prev;
      });
    }
  }, [storageSuffix, isNewConvo, specName, isSubmitting, setEphemeralAgent]);

  /** A new chat's switches are what the next new chat starts with, and 情境設計師 must not be one
   *  of them. The sent message has taken its copy by the time the chat gets its own id, so the
   *  switch is cleared from the new chat's state on the way out. */
  useEffect(() => {
    if (!isNewConvo) {
      return;
    }
    return () =>
      setEphemeralAgent((prev) =>
        prev?.[TARS_DESIGNER_TOGGLE] === true ? { ...prev, [TARS_DESIGNER_TOGGLE]: false } : prev,
      );
  }, [isNewConvo, setEphemeralAgent]);

  /** CodeInterpreter hook — sandbox auth is handled server-side by the
   *  agents library, so the toggle no longer has an auth dialog gate. */
  const codeInterpreter = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.execute_code,
    localStorageKey: LocalStorageKeys.LAST_CODE_TOGGLE_,
    isAuthenticated: true,
  });

  /** WebSearch hooks */
  const searchApiKeyForm = useSearchApiKeyForm({});
  const { setIsDialogOpen: setWebSearchDialogOpen } = searchApiKeyForm;

  /** `endpoints.openAI.nativeWebSearch`: OpenAI models search with OpenAI's own tool, so the
   *  switch works there without the search provider's key. No other endpoint gets the exception. */
  const openAINativeWebSearch = startupConfig?.openAINativeWebSearch === true;
  const nativeWebSearch = openAINativeWebSearch && endpoint === EModelEndpoint.openAI;

  const webSearch = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.web_search,
    localStorageKey: LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_,
    isAuthenticated: nativeWebSearch ? true : undefined,
    setIsDialogOpen: setWebSearchDialogOpen,
    authConfig: {
      toolId: Tools.web_search,
      queryOptions: { retry: 1 },
    },
  });

  const webSearchCountry = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: 'web_search_country',
    localStorageKey: LocalStorageKeys.LAST_WEB_SEARCH_COUNTRY_,
    isAuthenticated: true,
  });

  /** TARS: while the admin's key is missing, web search cannot run, so it leaves the bar —
   *  unless OpenAI models can still search on their own tool. */
  const webSearchMissingKey = webSearch.authData?.missingKeyProvider != null;
  const { isPinned: webSearchPinned, setIsPinned: setWebSearchPinned } = webSearch;
  useEffect(() => {
    if (webSearchMissingKey && !openAINativeWebSearch && webSearchPinned) {
      setWebSearchPinned(false);
    }
  }, [webSearchMissingKey, openAINativeWebSearch, webSearchPinned, setWebSearchPinned]);

  /** Search switched on for an OpenAI model is switched off once the chat moves to an endpoint
   *  that needs the missing key, so the request never asks for a search that cannot run. */
  const webSearchOn = webSearch.toggleState === true;
  useEffect(() => {
    if (!openAINativeWebSearch || nativeWebSearch || endpoint == null) {
      return;
    }
    if (webSearchMissingKey && webSearchOn) {
      setEphemeralAgent((prev) => ({ ...(prev || {}), [Tools.web_search]: false }));
    }
  }, [
    openAINativeWebSearch,
    nativeWebSearch,
    endpoint,
    webSearchMissingKey,
    webSearchOn,
    setEphemeralAgent,
  ]);

  /** FileSearch hook */
  /** pwc_tars SQL agent (資料庫查詢) — a plain capability toggle like web search. */
  const sqlAgent = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.sql_agent,
    localStorageKey: LocalStorageKeys.LAST_SQL_AGENT_TOGGLE_,
    isAuthenticated: true,
  });

  /** pwc_tars RAG agent (知識庫檢索) — a plain capability toggle like the SQL agent. */
  const ragAgent = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.rag_agent,
    localStorageKey: LocalStorageKeys.LAST_RAG_AGENT_TOGGLE_,
    isAuthenticated: true,
  });

  /** pwc_tars chart agent (產生圖表) — a plain capability toggle like the SQL agent. */
  const chartAgent = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.chart_agent,
    localStorageKey: LocalStorageKeys.LAST_CHART_AGENT_TOGGLE_,
    isAuthenticated: true,
  });

  /** pwc_tars file generation (產生檔案) — its own switch, never implied by the others. */
  const fileAgent = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: AgentCapabilities.file_agent,
    localStorageKey: LocalStorageKeys.LAST_FILE_AGENT_TOGGLE_,
    isAuthenticated: true,
  });

  /** 情境設計師: equips the tools that design, build and verify a saved agent. */
  const scenarioDesigner = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: TARS_DESIGNER_TOGGLE,
    localStorageKey: LocalStorageKeys.LAST_SCENARIO_DESIGNER_TOGGLE_,
    isAuthenticated: true,
  });

  const fileSearch = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.file_search,
    localStorageKey: LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_,
    isAuthenticated: true,
  });

  /** Artifacts hook - using a custom key since it's not a Tool but a capability */
  const artifacts = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: AgentCapabilities.artifacts,
    localStorageKey: LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_,
    isAuthenticated: true,
  });

  /** Skills hook - using a custom key since it's not a Tool but a capability */
  const skills = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: AgentCapabilities.skills,
    localStorageKey: LocalStorageKeys.LAST_SKILLS_TOGGLE_,
    isAuthenticated: true,
  });

  /** Memory hook - per-conversation toggle for the inline memory tools */
  const memory = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.memory,
    localStorageKey: LocalStorageKeys.LAST_MEMORY_TOGGLE_,
    isAuthenticated: true,
  });

  const mcpServerManager = useMCPServerManager({
    conversationId,
    storageContextKey,
    specName,
    ownsChatSelection: true,
    observeToolAuthorization,
  });
  const tarsMcpTools = useTarsMcpTools({ conversationId, storageContextKey });
  /** pwc_tars plugin tools (tars_tool_sdk) the active brain offers. */
  const tarsPlugins = useTarsPluginTools({ conversationId, storageContextKey });

  /* Memoized because this is an inline child of `ChatForm`, which re-renders on
     every keystroke: a fresh value here invalidated every consumer's memo, and
     the palette rebuilt its whole tool, skill and server catalog per character
     typed. */
  const value = useMemo<BadgeRowContextType>(
    () => ({
      skills,
      memory,
      webSearch,
      nativeWebSearch,
      webSearchCountry,
      artifacts,
      fileSearch,
      agentsConfig,
      conversationId,
      storageContextKey,
      codeInterpreter,
      searchApiKeyForm,
      mcpServerManager,
      tarsMcpTools,
      tarsPlugins,
      sqlAgent,
      ragAgent,
      chartAgent,
      fileAgent,
      scenarioDesigner,
    }),
    [
      skills,
      memory,
      webSearch,
      nativeWebSearch,
      webSearchCountry,
      artifacts,
      fileSearch,
      agentsConfig,
      conversationId,
      storageContextKey,
      codeInterpreter,
      searchApiKeyForm,
      mcpServerManager,
      tarsMcpTools,
      tarsPlugins,
      sqlAgent,
      ragAgent,
      chartAgent,
      fileAgent,
      scenarioDesigner,
    ],
  );

  return <BadgeRowContext.Provider value={value}>{children}</BadgeRowContext.Provider>;
}
