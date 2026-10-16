import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MCPIcon, AttachmentIcon, OpenAIMinimalIcon } from '@librechat/client';
import { Bot, NotebookPen, ScrollText, CalendarClock, ArrowRightToLine } from 'lucide-react';
import {
  Permissions,
  EModelEndpoint,
  PermissionTypes,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type { TInterfaceConfig, TEndpointsConfig } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import {
  useAgentCapabilities,
  useMCPServerManager,
  useGetAgentsConfig,
  useHasAccess,
} from '~/hooks';
import FilesPanel from '~/components/SidePanel/Files/Panel';
import { PromptsAccordion } from '~/components/Prompts';
import { SkillsAccordion } from '~/components/Skills';
import { lazyWithRecovery } from '~/lib/assets/lazy';

/** No panel renders until its tab is opened, so none of them belongs in the boot bundle. */
const AgentPanelSwitch = lazyWithRecovery(
  () => import('~/components/SidePanel/Agents/AgentPanelSwitch'),
);
const PanelSwitch = lazyWithRecovery(() => import('~/components/SidePanel/Builder/PanelSwitch'));
const SchedulePanel = lazyWithRecovery(
  () => import('~/components/SidePanel/Schedules/SchedulePanel'),
);

export default function useSideNavLinks({
  hidePanel,
  keyProvided,
  endpoint,
  interfaceConfig,
  endpointsConfig,
  includeHidePanel = true,
  workspace = false,
}: {
  hidePanel?: () => void;
  keyProvided: boolean;
  endpoint?: EModelEndpoint | null;
  interfaceConfig: Partial<TInterfaceConfig>;
  endpointsConfig: TEndpointsConfig;
  includeHidePanel?: boolean;
  workspace?: boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const hasAccessToPrompts = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.USE,
  });
  const hasAccessToSkills = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const hasAccessToAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });
  const hasAccessToCreateAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const hasAccessToUseMCPSettings = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });
  const hasAccessToCreateMCP = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.CREATE,
  });
  const hasAccessToSchedules = useHasAccess({
    permissionType: PermissionTypes.SCHEDULES,
    permission: Permissions.USE,
  });
  const hasAccessToEvents = useHasAccess({
    permissionType: PermissionTypes.AGENT_EVENTS,
    permission: Permissions.USE,
  });
  const { data: startupConfig } = useGetStartupConfig();
  const eventsEnabled = startupConfig?.agentEventsEnabled === true;
  const { availableMCPServers, loadError } = useMCPServerManager();
  /** A list that could not be loaded keeps its link, which leads to the failed state. */
  const mcpFailed = loadError != null;

  const { agentsConfig } = useGetAgentsConfig({ endpointsConfig });
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);

  const Links = useMemo(() => {
    const links: NavLink[] = [];

    if (
      endpointsConfig?.[EModelEndpoint.agents] &&
      hasAccessToAgents &&
      (hasAccessToCreateAgents || workspace) &&
      endpointsConfig[EModelEndpoint.agents].disableBuilder !== true
    ) {
      links.push({
        title: 'com_sidepanel_agent_builder',
        label: '',
        icon: SectionIcons.agents,
        id: EModelEndpoint.agents,
        Component: AgentPanelSwitch,
      });
    }

    if (
      isAssistantsEndpoint(endpoint) &&
      ((endpoint === EModelEndpoint.assistants &&
        endpointsConfig?.[EModelEndpoint.assistants] &&
        endpointsConfig[EModelEndpoint.assistants].disableBuilder !== true) ||
        (endpoint === EModelEndpoint.azureAssistants &&
          endpointsConfig?.[EModelEndpoint.azureAssistants] &&
          endpointsConfig[EModelEndpoint.azureAssistants].disableBuilder !== true)) &&
      keyProvided
    ) {
      links.push({
        title: 'com_sidepanel_assistant_builder',
        label: '',
        icon: OpenAIMinimalIcon,
        id: EModelEndpoint.assistants,
        Component: PanelSwitch,
      });
    }

    if (hasAccessToPrompts) {
      links.push({
        title: 'com_ui_prompts',
        label: '',
        icon: NotebookPen,
        id: 'prompts',
        Component: PromptsAccordion,
      });
    }

    // Schedules and event subscriptions live in the Automations side panel (and /workspace/automations).
    // Scheduled chats are default-OFF: `schedulesEnabled` mirrors the server's getLimits, so the entry
    // never offers what the backend rejects. Events count only where the deployment turned them on.
    if (
      (hasAccessToSchedules && schedulesEnabled(interfaceConfig.schedules)) ||
      (hasAccessToEvents && eventsEnabled)
    ) {
      links.push({
        title: 'com_ui_automations',
        label: '',
        icon: Workflow,
        id: 'automations',
        Component: AutomationsPanel,
      });
    }

    links.push({
      title: 'com_sidepanel_attach_files',
      label: '',
      icon: AttachmentIcon,
      id: 'files',
      Component: FilesPanel,
    });

    if (hasAccessToSkills && skillsEnabled) {
      links.push({
        title: 'com_ui_skills',
        label: '',
        icon: ScrollText,
        id: 'skills',
        Component: SkillsAccordion,
      });
    }

    if (
      (hasAccessToUseMCPSettings && availableMCPServers && availableMCPServers.length > 0) ||
      hasAccessToCreateMCP
    ) {
      links.push({
        title: 'com_ui_mcp_servers',
        label: '',
        icon: SectionIcons.mcp,
        id: 'mcp-builder',
        onClick: () => {
          if (!location.pathname.startsWith('/mcp-settings')) {
            navigate('/mcp-settings');
          }
        },
      });
    }

    if (includeHidePanel && hidePanel) {
      links.push({
        title: 'com_sidepanel_hide_panel',
        label: '',
        icon: ArrowRightToLine,
        onClick: hidePanel,
        id: 'hide-panel',
      });
    }

    return links;
  }, [
    endpoint,
    endpointsConfig,
    keyProvided,
    hasAccessToAgents,
    hasAccessToCreateAgents,
    workspace,
    hasAccessToPrompts,
    hasAccessToSkills,
    skillsEnabled,
    hasAccessToSchedules,
    hasAccessToEvents,
    eventsEnabled,
    interfaceConfig.schedules,
    availableMCPServers,
    mcpFailed,
    hasAccessToUseMCPSettings,
    hasAccessToCreateMCP,
    includeHidePanel,
    hidePanel,
    navigate,
    location.pathname,
  ]);

  return Links;
}
