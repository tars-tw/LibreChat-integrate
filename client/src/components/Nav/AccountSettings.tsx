import { memo, useRef } from 'react';
import { useSetAtom } from 'jotai';
import { useSetRecoilState } from 'recoil';
import { useNavigate } from 'react-router-dom';
import * as Menu from '@ariakit/react/menu';
import { useNavigate } from 'react-router-dom';
import { GearIcon, Avatar } from '@librechat/client';
import { SystemRoles } from 'librechat-data-provider';
import {
  Archive,
  BrainCircuit,
  ChevronRight,
  CircleHelp,
  Files,
  Database,
  FileText,
  Keyboard,
  LifeBuoy,
  LogOut,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { filesDialogTriggerAtom, showFilesDialogAtom } from '~/store/filesDialog';
import useDirection, { inlineSide } from '~/hooks/Nav/useDirection';
import SidebarIcon from '~/components/UnifiedSidebar/icons/Icon';
import { cn, openInNewTab, policyUrls } from '~/utils';
import { useGetStartupConfig } from '~/data-provider';
import TarsAdminDialog from '~/components/Admin/Tars/TarsAdminDialog';
import { useAuthContext } from '~/hooks/AuthContext';
import { openSettingsAtom } from './Settings';
import { useLocalize } from '~/hooks';
import store from '~/store';

function HelpSubmenu({
  helpAndFaqURL,
  termsOfServiceURL,
  privacyPolicyURL,
  onShowShortcuts,
}: {
  helpAndFaqURL?: string;
  termsOfServiceURL?: string;
  privacyPolicyURL?: string;
  onShowShortcuts: () => void;
}) {
  const localize = useLocalize();
  const hasHelpFaq = !!helpAndFaqURL && helpAndFaqURL !== '/';
  const hasTos = !!termsOfServiceURL;
  const hasPrivacy = !!privacyPolicyURL;
  const showLegalDivider = (hasHelpFaq || true) && (hasTos || hasPrivacy);
  const submenuSide = inlineSide(useDirection(), 'end');
  const submenu = Menu.useMenuStore({ placement: `${submenuSide}-start` });
  const handleEscape = useMenuEscape(submenu);

  return (
    <Menu.MenuProvider store={submenu}>
      <Menu.MenuItem
        hideOnClick={false}
        render={
          <Menu.MenuButton className={cn(dropdownRowClasses, 'aria-expanded:bg-surface-hover')} />
        }
      >
        <SidebarIcon icon={CircleHelp} className="me-2 size-4 shrink-0" />
        <span className="flex-1 text-start">{localize('com_nav_help')}</span>
        <ChevronRight className="text-text-secondary h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
      </Menu.MenuItem>
      <Menu.Menu
        data-icon-motion-scope="account-menu"
        portal
        gutter={12}
        hideOnEscape={handleEscape}
        className="popover-ui popover-from-left z-[126] w-[min(15.25rem,90vw)]"
      >
        {hasHelpFaq && (
          <Menu.MenuItem onClick={() => openInNewTab(helpAndFaqURL)} className={dropdownRowClasses}>
            <LifeBuoy className="me-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_nav_help_faq')}
          </Menu.MenuItem>
        )}
        <Menu.MenuItem onClick={onShowShortcuts} className={dropdownRowClasses}>
          <SidebarIcon icon={Keyboard} className="me-2 size-4 shrink-0" />
          {localize('com_shortcut_keyboard_shortcuts')}
        </Menu.MenuItem>
        {showLegalDivider && (hasTos || hasPrivacy) && (
          <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
        )}
        {hasTos && (
          <Menu.MenuItem
            onClick={() => openInNewTab(termsOfServiceURL)}
            className={dropdownRowClasses}
          >
            <Scale className="me-2 size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_terms_of_service')}
          </Menu.MenuItem>
        )}
        {hasPrivacy && (
          <Menu.MenuItem
            onClick={() => openInNewTab(privacyPolicyURL)}
            className={dropdownRowClasses}
          >
            <SidebarIcon icon={ShieldCheck} className="me-2 size-4 shrink-0" />
            {localize('com_ui_privacy_policy')}
          </Menu.MenuItem>
        )}
      </Menu.Menu>
    </Menu.MenuProvider>
  );
}

function AccountSettings({ collapsed = false }: { collapsed?: boolean }) {
  const localize = useLocalize();
  const { user, logout } = useAuthContext();
  const navigate = useNavigate();
  const { data: startupConfig } = useGetStartupConfig();
  const { privacyPolicyUrl, termsOfServiceUrl } = policyUrls(startupConfig);
  const openSettings = useSetAtom(openSettingsAtom);
  const setShowFiles = useSetAtom(showFilesDialogAtom);
  const setFilesDialogTrigger = useSetAtom(filesDialogTriggerAtom);
  const setShowShortcutsDialog = useSetRecoilState(store.showShortcutsDialog);
  const [showArchived, setShowArchived] = useState(false);
  const [showTarsAdmin, setShowTarsAdmin] = useState(false);
  const accountSettingsButtonRef = useRef<HTMLButtonElement>(null);
  /** The collapsed rail opens the menu beside it, toward the content. */
  const railSide = inlineSide(useDirection(), 'end');
  const isTarsAdmin = user?.role === SystemRoles.ADMIN && user?.provider === 'tars';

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
        {/* A menu may only hold items and groups of them, so the email names the group. */}
        <Menu.MenuGroup className="flex min-w-0 shrink-0 flex-col">
          <TooltipAnchor
            description={accountEmail}
            side="top"
            focusable={false}
            render={
              <Menu.MenuGroupLabel
                dir={trimmedEmail ? 'ltr' : undefined}
                className="text-text-secondary min-w-0 cursor-default truncate px-3 py-2 text-sm md:px-2.5 rtl:text-right"
              >
                {accountEmail}
              </Menu.MenuGroupLabel>
            }
          />
          <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
          <HelpSubmenu
            helpAndFaqURL={startupConfig?.helpAndFaqURL}
            termsOfServiceURL={termsOfServiceUrl}
            privacyPolicyURL={privacyPolicyUrl}
            onShowShortcuts={() => setShowShortcutsDialog(true)}
          />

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
        {isTarsAdmin && (
          <Menu.MenuItem onClick={() => setShowTarsAdmin(true)} className="select-item text-sm">
            <BrainCircuit className="icon-md" aria-hidden="true" />
            {localize('com_nav_tars_admin')}
          </Menu.MenuItem>
        )}
        {isTarsAdmin && (
          <Menu.MenuItem
            onClick={() => navigate('/knowledge-bases')}
            className="select-item text-sm"
          >
            <Database className="icon-md" aria-hidden="true" />
            {localize('com_ui_tars_knowledge_bases')}
          </Menu.MenuItem>
        )}
        {isTarsAdmin && (
          <Menu.MenuItem onClick={() => navigate('/system-config')} className="select-item text-sm">
            <SlidersHorizontal className="icon-md" aria-hidden="true" />
            {localize('com_ui_tars_sys_config')}
          </Menu.MenuItem>
        )}
        {isTarsAdmin && (
          <Menu.MenuItem onClick={() => navigate('/mcp-settings')} className="select-item text-sm">
            <Wrench className="icon-md" aria-hidden="true" />
            {localize('com_ui_tars_mcp_settings')}
          </Menu.MenuItem>
        )}
        <Menu.MenuItem
          onClick={() => setShowSettings(true)}
          className="select-item text-sm"
          data-testid="nav-settings"
        >
          <GearIcon className="icon-md" aria-hidden="true" />
          {localize('com_nav_settings')}
        </Menu.MenuItem>
        <Menu.MenuSeparator className="bg-surface-hover -mx-1 my-1 h-px border-0" />
        <Menu.MenuItem onClick={() => logout()} className="select-item text-sm">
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
      {showTarsAdmin && (
        <TarsAdminDialog
          open={showTarsAdmin}
          onOpenChange={setShowTarsAdmin}
          triggerRef={accountSettingsButtonRef}
        />
      )}
    </Menu.MenuProvider>
  );
}

export default memo(AccountSettings);
