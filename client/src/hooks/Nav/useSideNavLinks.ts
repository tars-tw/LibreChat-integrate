import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { OpenAIMinimalIcon } from '@librechat/client';
import {
  Permissions,
  EModelEndpoint,
  PermissionTypes,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import {
  Bot,
  Brain,
  Paperclip,
  NotebookPen,
  ScrollText,
  CircuitBoard,
  CalendarClock,
  ArrowRightToLine,
} from 'lucide-react';
import type { TInterfaceConfig, TEndpointsConfig } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import { useAgentCapabilities, useGetAgentsConfig, useHasAccess } from '~/hooks';
import { schedulesEnabled } from '~/components/SidePanel/Schedules/enabled';
import PromptsPanel from '~/components/SidePanel/Prompts/Panel';
import { useGetStartupConfig } from '~/data-provider';
import { SkillsAccordion } from '~/components/Skills';
import { lazyWithRecovery } from '~/lib/assets/lazy';

/** No panel renders until its tab is opened, so none of them belongs in the boot bundle. */
const AgentPanelSwitch = lazyWithRecovery(
  () => import('~/components/SidePanel/Agents/AgentPanelSwitch'),
);
const PanelSwitch = lazyWithRecovery(() => import('~/components/SidePanel/Builder/PanelSwitch'));
const FilesPanel = lazyWithRecovery(() => import('~/components/SidePanel/Files/Panel'));
const TarsMemoryPanel = lazyWithRecovery(
  () => import('~/components/SidePanel/Memories/Tars/Panel'),
);
const TarsEdaPanel = lazyWithRecovery(() => import('~/components/SidePanel/Eda/Panel'));

export default function useSideNavLinks({
  hidePanel,
  keyProvided,
  endpoint,
  interfaceConfig,
  endpointsConfig,
  includeHidePanel = true,
  workspace = false,
  tarsMemoryEnabled = false,
  tarsEdaEnabled = false,
}: {
  hidePanel?: () => void;
  keyProvided: boolean;
  endpoint?: EModelEndpoint | null;
  /** Upstream reads it for the parameters panel, which TARS does not offer. */
  endpointType?: EModelEndpoint | null;
  interfaceConfig: Partial<TInterfaceConfig>;
  endpointsConfig: TEndpointsConfig;
  includeHidePanel?: boolean;
  workspace?: boolean;
  tarsMemoryEnabled?: boolean;
  /** Whether one of the user's brains offers a schematic (EDA) screen. */
  tarsEdaEnabled?: boolean;
}) {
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
  const hasAccessToSchedules = useHasAccess({
    permissionType: PermissionTypes.SCHEDULES,
    permission: Permissions.USE,
  });
  const hasAccessToEvents = useHasAccess({
    permissionType: PermissionTypes.AGENT_EVENTS,
    permission: Permissions.USE,
  });
  const hasAccessToMemories = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.USE,
  });
  const hasAccessToReadMemories = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.READ,
  });
  const navigate = useNavigate();
  const { data: startupConfig } = useGetStartupConfig();
  const eventsEnabled = startupConfig?.agentEventsEnabled === true;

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
        icon: Bot,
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
        Component: PromptsPanel,
      });
    }

    // Schedules and event subscriptions are managed together on the Automations page. Scheduled
    // chats are default-OFF: `schedulesEnabled` mirrors the server's getLimits, so the entry never
    // offers what the backend rejects. Events count only where the deployment turned them on.
    if (
      (hasAccessToSchedules && schedulesEnabled(interfaceConfig.schedules)) ||
      (hasAccessToEvents && eventsEnabled)
    ) {
      links.push({
        title: 'com_ui_automations',
        label: '',
        icon: CalendarClock,
        id: 'automations',
        navigates: true,
        onClick: () => navigate('/automations'),
      });
    }

    links.push({
      title: 'com_sidepanel_attach_files',
      label: '',
      icon: Paperclip,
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
      tarsMemoryEnabled &&
      interfaceConfig.memories !== false &&
      hasAccessToMemories &&
      hasAccessToReadMemories
    ) {
      links.push({
        title: 'com_ui_tars_memory_title',
        label: '',
        icon: Brain,
        id: 'memories',
        Component: TarsMemoryPanel,
      });
    }

    if (tarsEdaEnabled) {
      links.push({
        title: 'com_ui_tars_eda_title',
        label: '',
        icon: CircuitBoard,
        id: 'tars-eda',
        Component: TarsEdaPanel,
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
    navigate,
    interfaceConfig.schedules,
    interfaceConfig.memories,
    tarsMemoryEnabled,
    tarsEdaEnabled,
    hasAccessToMemories,
    hasAccessToReadMemories,
    includeHidePanel,
    hidePanel,
  ]);

  return Links;
}
