import React, { useMemo, useEffect, useRef, useCallback } from 'react';
import { useAtom } from 'jotai';
import { useSetRecoilState } from 'recoil';
import { SectionIcons } from '@librechat/client';
import { pendingManualSkillsByConvoId } from '@librechat/chat/react';
import {
  X,
  Brain,
  Globe,
  Layers,
  Puzzle,
  KeyRound,
  BookOpen,
  Database,
  Settings,
  BarChart3,
  FileOutput,
  DraftingCompass,
  FolderSearch,
  SquareChevronRight,
} from 'lucide-react';
import {
  AuthType,
  Permissions,
  ArtifactModes,
  PermissionBits,
  PermissionTypes,
  hasPermissions,
  SkillsScope,
  resolveAppUrl,
  tarsPluginToolName,
  isEphemeralAgentId,
  defaultAgentCapabilities,
  resolveAgentSkillsScope,
  OPENAI_WEB_SEARCH_COUNTRIES,
} from 'librechat-data-provider';
import type {
  TSkillSummary,
  TToolFavoriteType,
  OpenAIWebSearchCountry,
} from 'librechat-data-provider';
import type { PaletteEntryView } from '@librechat/chat/react';
import type { TranslationKeys } from '~/hooks/useLocalize';
import {
  useHasAccess,
  useAuthContext,
  useHasMemoryAccess,
  useAgentCapabilities,
  useSkillActiveState,
} from '~/hooks';
import {
  getStatusColor,
  getMCPServerAction,
  getMCPStatusLabelKey,
} from '~/components/MCP/mcpServerUtils';
import { filterSkillsForPopover } from '~/components/Chat/Input/SkillsCommand';
import { useSkillsInfiniteQuery, useGetStartupConfig } from '~/data-provider';
import useTarsAgentKnowledge from '~/hooks/Tars/useTarsAgentKnowledge';
import { useAgentsMapContext, useBadgeRowContext } from '~/Providers';
import { ephemeralAgentByConvoId } from '~/store';
import { favoriteKey } from './useToolFavorites';
import useLocalize from '~/hooks/useLocalize';

export type PaletteSection = 'tool' | 'skill' | 'mcp';

const WEB_SEARCH_COUNTRY_LABELS: Record<OpenAIWebSearchCountry, TranslationKeys> = {
  TW: 'com_ui_web_search_country_tw',
  JP: 'com_ui_web_search_country_jp',
  US: 'com_ui_web_search_country_us',
};

/**
 * One selectable row in the composer palette. Tools, skills and MCP servers are
 * normalized to the same shape so search, favouriting and rendering each run
 * once over a single list rather than per source.
 */
export interface PaletteMode {
  id: string;
  label: string;
  active: boolean;
  onSelect: () => void;
  /** When set, the palette row renders this instead of the text pill (e.g. a
   *  gear for Configure). Icon modes stay off the bar chip so they do not
   *  open a Configure/chevron menu. */
  icon?: React.ReactNode;
}

export interface PaletteEntry {
  key: string;
  itemType: TToolFavoriteType;
  itemId: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  section: PaletteSection;
  active: boolean;
  /** Keeps an inactive built-in available as a prompt-bar quick control. */
  pinned: boolean;
  /** Temporary catalog placeholders do not have a durable favorite identity. */
  favoritable?: boolean;
  onSelect: () => void;
  /** Stores the persistent pin without changing the tool's active state: the
   *  palette row's toggle and the chip's remove button share this one writer. */
  onPinChange?: (pinned: boolean) => void;
  /** Refinements of this tool, rendered as inline pills on the row while it is
   *  on. Not separately favouritable: they only exist within the parent. */
  modes?: PaletteMode[];
  /** Independent on/off choices carried only on the bar chip, as a checklist
   *  (a pwc_tars gateway server's tools): too many to sit on the palette row. */
  toolModes?: PaletteMode[];
  /** What the bar chip's checklist button reads in place of the default tool count. */
  toolModesSummary?: string;
  /** The catalog record behind a skill row, for the "Show all" dialog's card. */
  skill?: TSkillSummary;
  /** A server's own branding, for the "Show all" dialog's card. */
  iconUrl?: string;
  /** Authored (skill) or owned (MCP server) by the signed-in user, for the
   *  "Show all" dialog's "Made by you" view. */
  ownedByUser?: boolean;
  /** Connection state of an MCP server, drawn on the row and its card. */
  status?: PaletteEntryView['status'];
  /** TARS: why the tool cannot be used (an admin-managed key is missing); shown in red
   *  under the dimmed label, and selecting the row does nothing. */
  unavailableReason?: string;
}

/** Accumulates skill pages so client-side search covers the full catalog. */
function useAllSkills(enabled: boolean, openRevision: number) {
  const { data, isError, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } =
    useSkillsInfiniteQuery({ limit: 50 }, { enabled });

  /* Circuit breaker: once any page request fails, stop auto-fetching so a
     transient API error does not turn into an unbounded retry loop. A later
     successful fetch (React Query refetching in the background, or the user
     reopening the palette) re-arms pagination; a repeat failure re-trips it. */
  const blockedRef = useRef(false);
  const previousOpenRevisionRef = useRef(openRevision);
  useEffect(() => {
    if (isError) {
      blockedRef.current = true;
    } else if (data != null) {
      blockedRef.current = false;
    }
  }, [isError, data]);

  useEffect(() => {
    if (previousOpenRevisionRef.current === openRevision) {
      return;
    }
    previousOpenRevisionRef.current = openRevision;
    if (enabled && isError) {
      blockedRef.current = false;
      void refetch();
    }
  }, [enabled, isError, openRevision, refetch]);

  useEffect(() => {
    if (blockedRef.current || isError || !enabled) {
      return;
    }
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [enabled, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  const skills = useMemo(() => {
    if (!data?.pages) {
      return [];
    }
    const all: TSkillSummary[] = [];
    for (const page of data.pages) {
      for (const skill of page.skills) {
        all.push(skill);
      }
    }
    return all;
  }, [data?.pages]);
  return { skills, retrySkills: enabled && isError ? refetch : undefined };
}

export default function usePaletteEntries({
  conversationId,
  agentId,
  enabled = true,
  toolsEnabled = enabled,
  catalogEnabled = true,
  catalogOpenRevision = 0,
  favoriteKeys,
}: {
  conversationId: string;
  agentId?: string | null;
  /** Endpoints without a tool row discard these, so there is nothing to fetch
   *  or build for them. */
  enabled?: boolean;
  /** Whether ephemeral built-ins and MCP servers belong to this endpoint. */
  toolsEnabled?: boolean;
  /** Whether to walk the full skills catalog. The bar keeps this off until the
   *  palette has actually been opened: following every cursor on mount pulled
   *  a deployment's whole catalog into every composer that was merely visited. */
  catalogEnabled?: boolean;
  /** Increments on each palette open so a failed catalog walk can retry. */
  catalogOpenRevision?: number;
  /** Favorited `${itemType}:${itemId}` keys, so a name shared by several skill
   *  records is represented by the one the user starred. */
  favoriteKeys?: ReadonlySet<string>;
}) {
  const localize = useLocalize();
  const context = useBadgeRowContext();
  const agentsMap = useAgentsMapContext();
  const { isActive } = useSkillActiveState();
  const setEphemeralAgent = useSetRecoilState(ephemeralAgentByConvoId(conversationId));
  const [pendingManualSkills, setPendingManualSkills] = useAtom(
    pendingManualSkillsByConvoId(conversationId),
  );

  const {
    codeEnabled,
    memoryEnabled,
    webSearchEnabled,
    artifactsEnabled,
    fileSearchEnabled,
    skillsEnabled,
    sqlAgentEnabled,
    ragAgentEnabled,
    chartAgentEnabled,
    fileAgentEnabled,
  } = useAgentCapabilities(context?.agentsConfig?.capabilities ?? defaultAgentCapabilities);

  const canUseWebSearch = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const canUseFileSearch = useHasAccess({
    permissionType: PermissionTypes.FILE_SEARCH,
    permission: Permissions.USE,
  });
  const canUseMcp = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });
  const canUseSkills = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const canUseSqlAgent = useHasAccess({
    permissionType: PermissionTypes.SQL_AGENT,
    permission: Permissions.USE,
  });
  const canUseRagAgent = useHasAccess({
    permissionType: PermissionTypes.RAG_AGENT,
    permission: Permissions.USE,
  });
  const canUseChartAgent = useHasAccess({
    permissionType: PermissionTypes.CHART_AGENT,
    permission: Permissions.USE,
  });
  const canUseFileAgent = useHasAccess({
    permissionType: PermissionTypes.FILE_AGENT,
    permission: Permissions.USE,
  });
  const { data: startupConfig } = useGetStartupConfig();
  const tarsEnabled = startupConfig?.tarsAuth === true;
  const scenarioDesignerEnabled = startupConfig?.tarsScenarioDesignerEnabled === true;
  const { user } = useAuthContext();
  /* Personalization is the user's own opt-out and the backend refuses to
     register the memory tools once it is off, so role access and the global
     capability are not enough to offer the toggle. */
  const canUseMemory = useHasMemoryAccess() && user?.personalization?.memories !== false;
  /* TARS: a saved agent's 知識庫檢索 chip, which narrows the knowledge bases it searches. */
  const tarsAgentKnowledge = useTarsAgentKnowledge({
    conversationId,
    agentId,
    enabled: enabled && !toolsEnabled && tarsEnabled && canUseRagAgent && ragAgentEnabled,
  });

  /* Mirrors backend `resolveAgentScopedSkillIds`: ephemeral agents see the full
     catalog; persisted agents gate on `skills_enabled` and the resolved scope,
     and fail closed while `agentsMap` is hydrating or when the agent is missing
     from it. */
  const agentSkillIds = useMemo<string[] | null | undefined>(() => {
    if (!agentId || isEphemeralAgentId(agentId)) {
      return undefined;
    }
    if (!agentsMap) {
      return [];
    }
    const agent = agentsMap[agentId];
    if (!agent || agent.skills_enabled !== true) {
      return [];
    }
    const scope = resolveAgentSkillsScope(agent.skills, agent.skills_enabled, agent.skills_scope);
    if (scope === SkillsScope.none) {
      return [];
    }
    if (scope === SkillsScope.all) {
      return undefined;
    }
    return agent.skills ?? [];
  }, [agentId, agentsMap]);

  /* A saved agent whose scope admits no skill renders no skill rows, so the
     catalog is not paged in for it. */
  const skillsListable = enabled && canUseSkills && skillsEnabled;
  const { skills: allSkills, retrySkills } = useAllSkills(
    skillsListable && catalogEnabled && agentSkillIds?.length !== 0,
    catalogOpenRevision,
  );

  /* A toggle, like every other row: picking a skill used to be one-way, so the
     only way to undo a mis-click was to find the chip in the tray. */
  const toggleSkill = useCallback(
    (name: string) => {
      if (pendingManualSkills.includes(name)) {
        setPendingManualSkills((prev) => prev.filter((staged) => staged !== name));
        return;
      }
      setEphemeralAgent((agent) =>
        agent?.skills === true ? agent : { ...(agent ?? {}), skills: true },
      );
      setPendingManualSkills((prev) => (prev.includes(name) ? prev : [...prev, name]));
    },
    [pendingManualSkills, setEphemeralAgent, setPendingManualSkills],
  );

  const entries = useMemo(() => {
    const entries: PaletteEntry[] = [];
    if (!context || !enabled) {
      return entries;
    }

    const {
      webSearch,
      nativeWebSearch,
      webSearchCountry,
      codeInterpreter,
      fileSearch,
      skills,
      memory,
      artifacts,
      mcpServerManager,
      searchApiKeyForm,
      sqlAgent,
      ragAgent,
      chartAgent,
      fileAgent,
      scenarioDesigner,
      tarsPlugins,
      tarsMcpTools,
    } = context;

    const pushTool = (
      itemId: string,
      label: string,
      icon: React.ReactNode,
      active: boolean,
      pinned: boolean,
      onSelect: () => void,
      onPinChange: (pinned: boolean) => void,
      modes?: PaletteMode[],
      unavailableReason?: string,
    ) => {
      entries.push({
        key: `builtin:${itemId}`,
        itemType: 'builtin',
        itemId,
        label,
        icon,
        section: 'tool',
        active,
        pinned,
        onSelect,
        onPinChange,
        modes,
        unavailableReason,
      });
    };

    if (toolsEnabled && canUseWebSearch && webSearchEnabled) {
      /* Same rule the old tools menu used for its gear: only credentials the
         user can actually provide are editable. Toggling opens the key dialog
         on its own while unauthenticated, so this pill is what keeps existing
         credentials reachable: editing, switching provider or revoking. */
      const authTypes = webSearch.authData?.authTypes ?? [];
      const searchConfigurable =
        authTypes.length === 0 ||
        !authTypes.every(([, authType]) => authType === AuthType.SYSTEM_DEFINED);
      const missingKeyProvider = nativeWebSearch
        ? undefined
        : webSearch.authData?.missingKeyProvider;
      const searchUnavailable = missingKeyProvider != null;
      const searchOn = !searchUnavailable && webSearch.toggleState === true;
      /* OpenAI's own search takes the country it searches from; picking the chosen one
         again hands it back to OpenAI to infer. */
      const countryModes =
        nativeWebSearch && searchOn
          ? OPENAI_WEB_SEARCH_COUNTRIES.map(
              (country): PaletteMode => ({
                id: `country_${country}`,
                label: localize(WEB_SEARCH_COUNTRY_LABELS[country]),
                active: webSearchCountry.toggleState === country,
                onSelect: () =>
                  webSearchCountry.debouncedChange({
                    value: webSearchCountry.toggleState === country ? '' : country,
                  }),
              }),
            )
          : undefined;
      pushTool(
        'web_search',
        localize('com_ui_web_search'),
        <Globe className="icon-md" aria-hidden="true" />,
        searchOn,
        !searchUnavailable && webSearch.isPinned === true,
        searchUnavailable
          ? () => undefined
          : () => webSearch.debouncedChange({ value: !webSearch.toggleState }),
        webSearch.setIsPinned,
        !searchUnavailable && !nativeWebSearch && searchConfigurable && searchApiKeyForm != null
          ? [
              {
                id: 'configure',
                label: localize('com_ui_configure'),
                active: false,
                icon: <Settings className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => searchApiKeyForm.setIsDialogOpen(true),
              },
            ]
          : countryModes,
        searchUnavailable
          ? localize('com_ui_tools_missing_api_key', { provider: missingKeyProvider })
          : undefined,
      );
    }

    /* pwc_tars capabilities, in the order the old tools menu listed them. Charts
       and files reach pwc_tars only, so they also need a linked deployment. */
    const tarsToggles = [
      {
        id: 'sql_agent',
        toggle: sqlAgent,
        available: canUseSqlAgent && sqlAgentEnabled,
        label: localize('com_ui_tars_sql_agent'),
        icon: <Database className="icon-md" aria-hidden="true" />,
      },
      {
        id: 'rag_agent',
        toggle: ragAgent,
        available: canUseRagAgent && ragAgentEnabled,
        label: localize('com_ui_tars_rag_agent'),
        icon: <BookOpen className="icon-md" aria-hidden="true" />,
      },
      {
        id: 'chart_agent',
        toggle: chartAgent,
        available: canUseChartAgent && chartAgentEnabled && tarsEnabled,
        label: localize('com_ui_tars_chart_agent'),
        icon: <BarChart3 className="icon-md" aria-hidden="true" />,
      },
      {
        id: 'file_agent',
        toggle: fileAgent,
        available: canUseFileAgent && fileAgentEnabled && tarsEnabled,
        label: localize('com_ui_tars_file_agent'),
        icon: <FileOutput className="icon-md" aria-hidden="true" />,
      },
      {
        id: 'scenario_designer',
        toggle: scenarioDesigner,
        available: scenarioDesignerEnabled && tarsEnabled,
        label: localize('com_ui_tars_scenario_designer'),
        icon: <DraftingCompass className="icon-md" aria-hidden="true" />,
      },
    ];
    const hiddenTools = new Set(context.agentsConfig?.hiddenTools);
    for (const { id, toggle, available, label, icon } of tarsToggles) {
      if (!toolsEnabled || !available || toggle == null || hiddenTools.has(id)) {
        continue;
      }
      pushTool(
        id,
        label,
        icon,
        toggle.toggleState === true,
        toggle.isPinned === true,
        () => toggle.debouncedChange({ value: !toggle.toggleState }),
        toggle.setIsPinned,
      );
    }

    if (tarsAgentKnowledge != null) {
      entries.push(tarsAgentKnowledge);
    }

    /* The plugin tools the active brain offers, each its own switch. */
    if (toolsEnabled && tarsEnabled && tarsPlugins != null) {
      for (const plugin of tarsPlugins.tools) {
        const itemId = tarsPluginToolName(plugin.name);
        entries.push({
          key: `tool:${itemId}`,
          itemType: 'tool',
          itemId,
          label: plugin.display_name || plugin.name,
          description: plugin.description,
          icon: <Puzzle className="icon-md" aria-hidden="true" />,
          section: 'tool',
          active: tarsPlugins.isSelected(plugin.name),
          pinned: tarsPlugins.isPinned(plugin.name),
          onSelect: () => tarsPlugins.toggle(plugin.name),
          onPinChange: (pinned) => tarsPlugins.setPinned(plugin.name, pinned),
        });
      }
    }

    if (toolsEnabled && canRunCode && codeEnabled) {
      pushTool(
        'execute_code',
        localize('com_ui_run_code'),
        <SquareChevronRight className="icon-md" aria-hidden="true" />,
        codeInterpreter.toggleState === true,
        codeInterpreter.isPinned === true,
        () => codeInterpreter.debouncedChange({ value: !codeInterpreter.toggleState }),
        codeInterpreter.setIsPinned,
      );
    }

    if (toolsEnabled && canUseFileSearch && fileSearchEnabled) {
      pushTool(
        'file_search',
        localize('com_ui_tool_name_file_search'),
        <FolderSearch className="icon-md" aria-hidden="true" />,
        fileSearch.toggleState === true,
        fileSearch.isPinned === true,
        () => fileSearch.debouncedChange({ value: !fileSearch.toggleState }),
        fileSearch.setIsPinned,
      );
    }

    if (toolsEnabled && skillsListable) {
      pushTool(
        'skills',
        localize('com_ui_skills'),
        <SectionIcons.skills className="icon-md" aria-hidden="true" />,
        skills.toggleState === true,
        skills.isPinned === true,
        () => skills.debouncedChange({ value: !skills.toggleState }),
        skills.setIsPinned,
      );
    }

    if (toolsEnabled && canUseMemory && memoryEnabled) {
      pushTool(
        'memory',
        localize('com_ui_memory'),
        <Brain className="icon-md" aria-hidden="true" />,
        memory.toggleState === true,
        memory.isPinned === true,
        () => memory.debouncedChange({ value: !memory.toggleState }),
        memory.setIsPinned,
      );
    }

    if (toolsEnabled && artifactsEnabled) {
      const stored = artifacts.toggleState;
      const mode = stored == null || stored === false ? '' : String(stored);
      const artifactsOn = mode !== '';
      /* Anything on that is not an explicit generation mode counts as Default:
         the toggle has historically also held a bare `true`, which would
         otherwise leave every mode unchecked. */
      const isDefault =
        artifactsOn && mode !== ArtifactModes.SHADCNUI && mode !== ArtifactModes.CUSTOM;
      /* The two generation modes only mean anything once artifacts are on, and
         each toggles back to DEFAULT rather than off; same semantics the old
         `ArtifactsSubMenu` had, as inline pills instead of two long rows. */
      const buildMode = (id: string, label: string, target: string): PaletteMode => ({
        id,
        label,
        active: mode === target,
        onSelect: () =>
          artifacts.debouncedChange({ value: mode === target ? ArtifactModes.DEFAULT : target }),
      });
      pushTool(
        'artifacts',
        localize('com_ui_artifacts'),
        <Layers className="icon-md" aria-hidden="true" />,
        artifactsOn,
        artifacts.isPinned === true,
        () => artifacts.debouncedChange({ value: artifactsOn ? '' : ArtifactModes.DEFAULT }),
        artifacts.setIsPinned,
        artifactsOn
          ? [
              {
                id: 'default',
                label: localize('com_ui_default'),
                active: isDefault,
                onSelect: () => artifacts.debouncedChange({ value: ArtifactModes.DEFAULT }),
              },
              buildMode('shadcn', localize('com_ui_shadcnui'), ArtifactModes.SHADCNUI),
              buildMode('custom', localize('com_ui_custom_prompt'), ArtifactModes.CUSTOM),
            ]
          : undefined,
      );
    }

    if (skillsListable) {
      const staged = new Set(pendingManualSkills);
      /* Manual skills are primed by name server-side (`resolveManualSkills`),
         so records sharing a name are one selectable thing however many of them
         the catalog holds. Listed once each: otherwise every copy lit up when
         any was picked, while the tray (keyed by name) showed a single chip. */
      const listed = new Map<string, TSkillSummary>();
      const isFavorite = (skill: TSkillSummary) =>
        favoriteKeys?.has(favoriteKey('skill', skill._id)) === true;
      for (const skill of filterSkillsForPopover(allSkills, { agentSkillIds, isActive })) {
        const held = listed.get(skill.name);
        /* The favorite is keyed by id, so the copy the user starred represents
           the name; keeping the first copy dropped the star and the favorite. */
        if (held == null || (!isFavorite(held) && isFavorite(skill))) {
          listed.set(skill.name, skill);
        }
      }
      for (const skill of listed.values()) {
        entries.push({
          key: `skill:${skill._id}`,
          itemType: 'skill',
          itemId: skill._id,
          label: skill.displayTitle ?? skill.name,
          description: skill.description,
          icon: <SectionIcons.skills className="icon-md" aria-hidden="true" />,
          section: 'skill',
          active: staged.has(skill.name),
          pinned: false,
          onSelect: () => toggleSkill(skill.name),
          skill,
          ownedByUser: user?.id != null && skill.author === user.id,
        });
      }
      /* Skills staged by name (the slash command, or a draft restored before
         the catalog loads) still need an entry, or their chips in the bar
         would vanish while the catalog is not held. */
      for (const name of staged) {
        if (listed.has(name)) {
          continue;
        }
        entries.push({
          key: `skill:staged:${name}`,
          itemType: 'skill',
          itemId: name,
          label: name,
          icon: <SectionIcons.skills className="icon-md" aria-hidden="true" />,
          section: 'skill',
          active: true,
          pinned: false,
          favoritable: false,
          onSelect: () => toggleSkill(name),
        });
      }
    }

    const {
      selectableServers,
      mcpValues,
      toggleServerSelection,
      connectionStatus,
      connectionViews,
      initializeServer,
      isInitializing,
      getServerStatusIconProps,
    } = mcpServerManager ?? {};
    const getServerStatus = (serverName: string): NonNullable<PaletteEntryView['status']> => {
      const view = connectionViews?.[serverName];
      const key = getMCPStatusLabelKey(
        connectionStatus?.[serverName],
        isInitializing?.(serverName),
        view,
      );
      return {
        label: key && localize(key),
        tone: getStatusColor(serverName, connectionStatus, isInitializing, view),
      };
    };
    if (toolsEnabled && canUseMcp && selectableServers) {
      const selected = new Set(mcpValues ?? []);
      const syntheticClick = {
        stopPropagation: () => {},
        preventDefault: () => {},
      } as React.MouseEvent;
      for (const server of selectableServers) {
        /* pwc_tars gateway entries the active brain does not grant are hidden. */
        if (tarsMcpTools != null && !tarsMcpTools.isServerAllowed(server.serverName)) {
          continue;
        }
        const title = server.config?.title || server.serverName;
        const statusProps = getServerStatusIconProps?.(server.serverName);
        const canUse =
          connectionViews?.[server.serverName]?.canUse ??
          connectionStatus?.[server.serverName]?.connectionState === 'connected';
        /* A row for a server that is not ready routes through the manager
           instead of blindly selecting: credentials first when the server wants
           custom variables, otherwise a reinitialize, which runs the OAuth
           flow when needed and selects the server itself once it is ready.
           Selecting an unusable server here used to be a dead end: every
           connect, authenticate and retry control lived in the menu this
           palette replaced. */
        const selectServer = () => {
          if (selected.has(server.serverName)) {
            toggleServerSelection?.(server.serverName);
            return;
          }
          if (!canUse) {
            if (statusProps?.isInitializing) {
              return;
            }
            if (statusProps?.hasCustomUserVars) {
              statusProps.onConfigClick(syntheticClick);
              return;
            }
            void initializeServer?.(server.serverName);
            return;
          }
          toggleServerSelection?.(server.serverName);
        };
        const credentialsStatus = tarsMcpTools?.getCredentialsStatus(server.serverName);
        const credentialsMode: PaletteMode | undefined =
          credentialsStatus == null || tarsMcpTools == null
            ? undefined
            : {
                id: 'credentials',
                label: localize(
                  credentialsStatus === 'needed'
                    ? 'com_ui_tars_mcp_creds_needed'
                    : 'com_ui_tars_mcp_creds_set',
                ),
                active: false,
                icon: <KeyRound className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => tarsMcpTools.openCredentials(server.serverName),
              };
        const isSelected = selected.has(server.serverName);
        const domainTools = isSelected
          ? tarsMcpTools?.getDomainTools(server.serverName)
          : undefined;
        const selectedToolKeys = tarsMcpTools?.getSelectedToolKeys(server.serverName);
        const toolModes = domainTools?.map<PaletteMode>((tool) => ({
          id: tool.tool_key,
          label: tool.name,
          active: selectedToolKeys == null || selectedToolKeys.has(tool.tool_key),
          onSelect: () => tarsMcpTools?.toggleToolSelection(server.serverName, tool.tool_key),
        }));
        const withCredentials = (modes?: PaletteMode[]) =>
          credentialsMode == null ? modes : [...(modes ?? []), credentialsMode];
        /* Per-user variables stay editable in every settled state: a selected server
           that rejects its saved credentials can only be deselected by the row itself. */
        const getServerModes = (): PaletteMode[] | undefined => {
          const action = statusProps && getMCPServerAction(statusProps);
          if (action === 'cancel') {
            return [
              {
                id: 'cancel',
                label: localize('com_ui_cancel'),
                active: false,
                icon: <X className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => statusProps.onCancel(syntheticClick),
              },
            ];
          }
          if (action === 'configure') {
            return [
              {
                id: 'configure',
                label: localize('com_ui_configure'),
                active: false,
                icon: <Settings className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => statusProps.onConfigClick(syntheticClick),
              },
            ];
          }
          return undefined;
        };
        entries.push({
          key: `mcp:${server.serverName}`,
          itemType: 'mcp',
          itemId: server.serverName,
          label: title,
          description: server.config?.description,
          /* Servers ship their own branding; fall back to the generic MCP mark
             so a server without `iconPath` still reads as an MCP server rather
             than borrowing an unrelated tool glyph. */
          icon:
            server.config?.iconPath != null && server.config.iconPath !== '' ? (
              <img
                src={resolveAppUrl(server.config.iconPath)}
                alt=""
                aria-hidden="true"
                className="h-4 w-4 rounded-sm object-contain"
              />
            ) : (
              <SectionIcons.mcp className="h-4 w-4" aria-hidden="true" />
            ),
          section: 'mcp',
          active: isSelected,
          pinned: false,
          onSelect: selectServer,
          modes: withCredentials(getServerModes()),
          toolModes: toolModes != null && toolModes.length > 0 ? toolModes : undefined,
          iconUrl: server.config?.iconPath,
          /* Only the owner role carries Share, so it separates a server this
             user made from one merely shared with them. */
          ownedByUser: hasPermissions(server.effectivePermissions, PermissionBits.SHARE),
          status: getServerStatus(server.serverName),
        });
      }
    }

    /* Servers the brain grants but the user has not opted into yet: picking one
       opts in (`sys_user_mcp.is_enabled`), after which it lists like the rest. */
    if (toolsEnabled && canUseMcp && tarsMcpTools != null) {
      for (const server of tarsMcpTools.pendingServers) {
        const enabling = tarsMcpTools.enablingServerId === server.id;
        const toolCount = server.tool_count ?? 0;
        entries.push({
          key: `mcp:pending:${server.id}`,
          itemType: 'mcp',
          itemId: server.gateway_name,
          label: server.name,
          description:
            toolCount > 0
              ? localize('com_ui_tars_mcp_enable_hint_count', { count: toolCount })
              : localize('com_ui_tars_mcp_enable_hint'),
          icon: <SectionIcons.mcp className="h-4 w-4" aria-hidden="true" />,
          section: 'mcp',
          active: false,
          pinned: false,
          favoritable: false,
          onSelect: () => {
            if (!enabling) {
              tarsMcpTools.enableServer(server.id);
            }
          },
          status: {
            label: enabling
              ? localize('com_ui_connecting')
              : localize('com_ui_tars_mcp_enable_server'),
            tone: enabling ? 'bg-status-info' : 'bg-status-neutral',
          },
        });
      }
    }

    return entries;
  }, [
    context,
    enabled,
    toolsEnabled,
    localize,
    canUseMcp,
    canRunCode,
    codeEnabled,
    allSkills,
    isActive,
    toggleSkill,
    favoriteKeys,
    pendingManualSkills,
    canUseMemory,
    memoryEnabled,
    agentSkillIds,
    skillsListable,
    canUseWebSearch,
    webSearchEnabled,
    artifactsEnabled,
    canUseFileSearch,
    fileSearchEnabled,
    canUseSqlAgent,
    sqlAgentEnabled,
    canUseRagAgent,
    ragAgentEnabled,
    canUseChartAgent,
    chartAgentEnabled,
    canUseFileAgent,
    fileAgentEnabled,
    scenarioDesignerEnabled,
    tarsEnabled,
    tarsAgentKnowledge,
    user?.id,
  ]);
  return { entries, retrySkills };
}
