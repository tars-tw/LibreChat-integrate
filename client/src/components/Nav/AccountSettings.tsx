import { useState, memo, useRef, useCallback } from 'react';
import { useSetAtom } from 'jotai';
import * as Menu from '@ariakit/react/menu';
import { useNavigate } from 'react-router-dom';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { GearIcon, Avatar, Skeleton, TooltipAnchor, useMenuEscape } from '@librechat/client';
import {
  Archive,
  CircleHelp,
  Files,
  Keyboard,
  LifeBuoy,
  LogOut,
  Scale,
  ShieldCheck,
  Plug,
} from 'lucide-react';
import { ArchivedChatsModal } from '~/components/Nav/SettingsTabs/General/ArchivedChatsModal';
import { filesDialogTriggerAtom, showFilesDialogAtom } from '~/store/filesDialog';
import useDirection, { inlineSide } from '~/hooks/Nav/useDirection';
import SidebarIcon from '~/components/UnifiedSidebar/icons/Icon';
import { useEventSetupAccess } from '~/data-provider/Events';
import { ACTIVITY_PATH } from '~/components/Workspace/paths';
import useSidebarToggle from '~/hooks/Nav/useSidebarToggle';
import AdminMenu, { SubmenuGroup } from './Tars/AdminMenu';
import useSidebarState from '~/hooks/Nav/useSidebarState';
import { useLocalize, useTarsAdminAccess } from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import { useAuthContext } from '~/hooks/AuthContext';
import { openInNewTab, policyUrls } from '~/utils';
import { getHelpAndFaqURL } from '~/utils/manual';
import { settingsOpenAtom } from './Settings';
import store from '~/store';

function HelpSubmenu({
  helpAndFaqURL,
  termsOfServiceURL,
  privacyPolicyURL,
  onShowShortcuts,
  onNavigate,
}: {
  helpAndFaqURL?: string;
  termsOfServiceURL?: string;
  privacyPolicyURL?: string;
  onShowShortcuts: () => void;
  onNavigate: () => void;
}) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const helpURL = getHelpAndFaqURL(lang, helpAndFaqURL);
  const hasTos = !!termsOfServiceURL;
  const hasPrivacy = !!privacyPolicyURL;
  const showLegalDivider = hasTos || hasPrivacy;

  return (
    <SubmenuGroup icon={CircleHelp} label={localize('com_nav_help')}>
      <Menu.MenuItem
        onClick={() => {
          onNavigate();
          openInNewTab(helpURL);
        }}
        className="select-item text-sm"
      >
        <LifeBuoy className="icon-md" aria-hidden="true" />
        {localize('com_nav_help_faq')}
      </Menu.MenuItem>
      <Menu.MenuItem
        onClick={() => {
          onNavigate();
          onShowShortcuts();
        }}
        className="select-item text-sm"
      >
        <SidebarIcon icon={Keyboard} className="icon-md" />
        {localize('com_shortcut_keyboard_shortcuts')}
      </Menu.MenuItem>
      {showLegalDivider && (
        <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
      )}
      {hasTos && (
        <Menu.MenuItem
          onClick={() => {
            onNavigate();
            openInNewTab(termsOfServiceURL);
          }}
          className="select-item text-sm"
        >
          <Scale className="icon-md" aria-hidden="true" />
          {localize('com_ui_terms_of_service')}
        </Menu.MenuItem>
      )}
      {hasPrivacy && (
        <Menu.MenuItem
          onClick={() => {
            onNavigate();
            openInNewTab(privacyPolicyURL);
          }}
          className="select-item text-sm"
        >
          <SidebarIcon icon={ShieldCheck} className="icon-md" />
          {localize('com_ui_privacy_policy')}
        </Menu.MenuItem>
      )}
    </SubmenuGroup>
  );
}

function AccountSettings({ collapsed = false }: { collapsed?: boolean }) {
  const localize = useLocalize();
  const { user, logout } = useAuthContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { privacyPolicyUrl, termsOfServiceUrl } = policyUrls(startupConfig);
  const setShowSettings = useSetAtom(settingsOpenAtom);
  const setShowFiles = useSetAtom(showFilesDialogAtom);
  const setFilesDialogTrigger = useSetAtom(filesDialogTriggerAtom);
  const setShowShortcutsDialog = useSetRecoilState(store.showShortcutsDialog);
  const [showArchived, setShowArchived] = useState(false);
  /** Asked once the menu has opened, and only where the deployment has events on. */
  const [opened, setOpened] = useState(false);
  const navigate = useNavigate();
  const eventsEnabled =
    startupConfig?.agentEventsEnabled === true &&
    startupConfig.automationsUnavailable !== 'clustered';
  const events = useEventSetupAccess(opened && eventsEnabled);
  const setsUpEvents =
    eventsEnabled &&
    (events.data?.read === true || events.data?.manage === true || events.data?.use === true);
  const accountSettingsButtonRef = useRef<HTMLButtonElement>(null);
  /** The collapsed rail opens the menu beside it, toward the content. */
  const railSide = inlineSide(useDirection(), 'end');
  const loadingEvents = events.isInitialLoading;
  const trimmedEmail = user?.email?.trim();
  const accountName = user?.name?.trim() || user?.username?.trim() || localize('com_nav_user');
  const accountEmail = trimmedEmail || localize('com_nav_user');
  const menu = Menu.useMenuStore({
    placement: collapsed ? `${railSide}-end` : 'top-start',
    setOpen: (open) => open && setOpened(true),
  });
  const handleEscape = useMenuEscape(menu);
  const { hasAny: hasTarsMenuAccess } = useTarsAdminAccess();
  const { expanded: sidebarExpanded } = useSidebarState();
  const { setSidebarOpen } = useSidebarToggle();
  const collapseSidebarIfExpanded = useCallback(() => {
    if (sidebarExpanded) {
      setSidebarOpen(false);
    }
  }, [sidebarExpanded, setSidebarOpen]);

  return (
    <Menu.MenuProvider store={menu}>
      <TooltipAnchor
        description={localize('com_nav_account_settings')}
        side="right"
        /* Expanded, the button draws the account name itself. */
        enabled={collapsed}
        render={
          <Menu.MenuButton
            ref={accountSettingsButtonRef}
            aria-label={localize('com_nav_account_settings')}
            data-testid="nav-user"
            className="hover:bg-surface-nav-hover aria-[expanded=true]:bg-surface-nav-selected duration-theme-fast relative flex h-9 w-9 items-center rounded-lg ps-1 transition-colors ease-out motion-reduce:transition-none"
          >
            <div className="size-7 shrink-0">
              <div className="relative flex">
                <Avatar user={user} size={28} />
              </div>
            </div>
            {/* Always mounted: the rail fades and slides the name with its other labels. */}
            <span
              data-sidebar-navigation-label=""
              data-sidebar-label-fill=""
              aria-hidden={collapsed}
              dir="auto"
              className="text-text-primary text-sm ltr:text-left rtl:text-right"
            >
              <span className="block truncate">{accountName}</span>
            </span>
          </Menu.MenuButton>
        }
      />
      <Menu.Menu
        data-icon-motion-scope="account-menu"
        portal
        hideOnEscape={handleEscape}
        className="popover-ui z-[125] w-[min(19.0625rem,90vw)] md:w-[min(15.25rem,90vw)]"
        style={{
          transformOrigin: collapsed
            ? `${railSide === 'right' ? 'left' : 'right'} bottom`
            : 'bottom',
          translate: collapsed ? `${railSide === 'right' ? 4 : -4}px 0` : '0 -4px',
        }}
      >
        <TooltipAnchor
          description={accountEmail}
          side="top"
          focusable={false}
          render={
            <div
              dir={trimmedEmail ? 'ltr' : undefined}
              className="text-text-secondary ms-3 me-2 min-w-0 cursor-default truncate py-2 text-sm rtl:text-right"
              role="note"
            >
              {accountEmail}
            </div>
          }
        />
        <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
        <HelpSubmenu
          helpAndFaqURL={startupConfig?.helpAndFaqURL}
          termsOfServiceURL={termsOfServiceUrl}
          privacyPolicyURL={privacyPolicyUrl}
          onShowShortcuts={() => setShowShortcutsDialog(true)}
          onNavigate={collapseSidebarIfExpanded}
        />
        <Menu.MenuItem
          onClick={() => {
            collapseSidebarIfExpanded();
            setShowArchived(true);
          }}
          className="select-item text-sm"
        >
          <SidebarIcon icon={Archive} className="icon-md" />
          {localize('com_nav_archived_chats')}
        </Menu.MenuItem>

        <Menu.MenuItem
          onClick={() => {
            /** The menu is gone by the time the dialog captures focus, so the
             *  account button has to be named here or focus returns to the
             *  document body when the dialog closes. */
            setFilesDialogTrigger(accountSettingsButtonRef);
            setShowFiles(true);
          }}
          className="select-item text-sm"
          data-testid="nav-files"
        >
          <Files className="icon-md" aria-hidden="true" />
          {localize('com_nav_my_files')}
        </Menu.MenuItem>
        {setsUpEvents && (
          <Menu.MenuItem
            onClick={() => {
              collapseSidebarIfExpanded();
              navigate(ACTIVITY_PATH);
            }}
            className="select-item text-sm"
            data-testid="nav-event-connections"
          >
            <Plug className="icon-md" aria-hidden="true" />
            {localize('com_nav_event_connections')}
          </Menu.MenuItem>
        )}
        {!setsUpEvents && loadingEvents && (
          <div
            aria-hidden="true"
            data-testid="nav-event-connections-loading"
            className="select-item pointer-events-none cursor-default text-sm"
          >
            <Skeleton className="icon-md shrink-0 rounded" />
            <Skeleton className="h-5 w-24 rounded" />
          </div>
        )}
        <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
        {hasTarsMenuAccess && <AdminMenu onNavigate={collapseSidebarIfExpanded} />}
        <Menu.MenuItem
          onClick={() => {
            collapseSidebarIfExpanded();
            setShowSettings(true);
          }}
          className="select-item text-sm"
          data-testid="nav-settings"
        >
          <GearIcon className="icon-md" aria-hidden="true" />
          {localize('com_nav_settings')}
        </Menu.MenuItem>
        <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
        <Menu.MenuItem
          onClick={() => {
            collapseSidebarIfExpanded();
            logout();
          }}
          className="select-item text-sm"
        >
          <LogOut className="icon-md" aria-hidden="true" />
          {localize('com_nav_log_out')}
        </Menu.MenuItem>
      </Menu.Menu>
      {showArchived && (
        <ArchivedChatsModal
          open={showArchived}
          onOpenChange={setShowArchived}
          triggerRef={accountSettingsButtonRef}
        />
      )}
    </Menu.MenuProvider>
  );
}

export default memo(AccountSettings);
