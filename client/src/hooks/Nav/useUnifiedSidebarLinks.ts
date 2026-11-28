import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { useLocation, useNavigate } from 'react-router-dom';
import { getConfigDefaults } from 'librechat-data-provider';
import { BarChart3, MessagesSquare, Workflow } from 'lucide-react';
import { useUserKeyQuery } from 'librechat-data-provider/react-query';
import type { TEndpointsConfig } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import {
  useTarsDomainsQuery,
  useGetStartupConfig,
  useTarsEdaAgentsQuery,
  useGetEndpointsQuery,
  useInsightsAccessQuery,
} from '~/data-provider';
import ConversationsSection from '~/components/UnifiedSidebar/ConversationsSection';
import { tarsEdaOwners } from '~/components/SidePanel/Eda/owners';
import useSideNavLinks from '~/hooks/Nav/useSideNavLinks';
import { getRoutePanelLinks } from './routePanels';
import { useAuthContext } from '~/hooks';
import store from '~/store';

const defaultInterface = getConfigDefaults().interface;

export default function useUnifiedSidebarLinks() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthContext();
  /** Selector instead of the full conversation atom: the links only depend on
   * the endpoint, so parameter edits and other conversation writes stay out. */
  const endpoint = useRecoilValue(store.conversationEndpointByIndex(0)) ?? undefined;
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();

  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? defaultInterface,
    [startupConfig],
  );
  const insightsFeatureEnabled = startupConfig?.insightsEnabled === true;
  const isInsightsRoute = location.pathname.startsWith('/insights');
  const { data: insightsAccess, isLoading: isInsightsAccessLoading } = useInsightsAccessQuery(
    user?.id,
    {
      enabled: !!user && insightsFeatureEnabled && !isInsightsRoute,
    },
  );

  const userProvidesKey = useMemo(
    () => !!(endpointsConfig?.[endpoint ?? '']?.userProvide ?? false),
    [endpointsConfig, endpoint],
  );

  const { data: keyExpiry = { expiresAt: undefined } } = useUserKeyQuery(endpoint ?? '');

  const keyProvided = useMemo(
    () => (userProvidesKey ? !!(keyExpiry.expiresAt ?? '') : true),
    [keyExpiry.expiresAt, userProvidesKey],
  );

  /** Shown to a user with an agent or a brain that carries the schematic tools, whatever the chat is on. */
  const { data: tarsEdaAgents } = useTarsEdaAgentsQuery({
    enabled: startupConfig?.tarsEdaEnabled === true,
  });
  const { data: tarsDomains } = useTarsDomainsQuery({
    enabled: startupConfig?.tarsEdaEnabled === true,
  });
  const tarsEdaEnabled = useMemo(
    () =>
      startupConfig?.tarsEdaEnabled === true &&
      tarsEdaOwners(tarsDomains, tarsEdaAgents).length > 0,
    [startupConfig?.tarsEdaEnabled, tarsDomains, tarsEdaAgents],
  );

  const allSideNavLinks = useSideNavLinks({
    keyProvided,
    endpoint,
    interfaceConfig,
    endpointsConfig,
    includeHidePanel: false,
    tarsMemoryEnabled: startupConfig?.tarsMemoryEnabled === true,
    tarsEdaEnabled,
  });
  const sideNavLinks = useMemo(
    () => getRoutePanelLinks(location.pathname, allSideNavLinks),
    [location.pathname, allSideNavLinks],
  );

  const links = useMemo(() => {
    const conversationLink: NavLink = {
      title: 'com_ui_chat_history',
      label: '',
      icon: MessagesSquare,
      id: 'conversations',
      Component: ConversationsSection,
    };

    const trailingLinks: NavLink[] =
      interfaceConfig.langflow === true
        ? [
            {
              title: 'com_ui_langflow',
              label: '',
              icon: Workflow,
              id: 'workflow',
              onClick: () => navigate('/workflow'),
            },
          ]
        : [];

    if (
      !insightsFeatureEnabled ||
      (!isInsightsRoute && !isInsightsAccessLoading && insightsAccess?.access !== true)
    ) {
      return [conversationLink, ...sideNavLinks, ...trailingLinks];
    }

    const insightsLink: NavLink = {
      title: 'com_insights_navigation',
      label: '',
      icon: BarChart3,
      id: 'insights',
      disabled: !isInsightsRoute && isInsightsAccessLoading,
      onClick: () => {
        if (!location.pathname.startsWith('/insights')) {
          navigate('/insights');
        }
      },
    };
    const mcpIndex = sideNavLinks.findIndex((link) => link.id === 'mcp-builder');
    const nextLinks = [...sideNavLinks];
    nextLinks.splice(mcpIndex >= 0 ? mcpIndex + 1 : nextLinks.length, 0, insightsLink);

    return [conversationLink, ...nextLinks, ...trailingLinks];
  }, [
    insightsAccess?.access,
    insightsFeatureEnabled,
    interfaceConfig.langflow,
    isInsightsAccessLoading,
    isInsightsRoute,
    location.pathname,
    navigate,
    sideNavLinks,
  ]);

  return links;
}
