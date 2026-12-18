import * as Tabs from '@radix-ui/react-tabs';
import userEvent from '@testing-library/user-event';
import { SettingsTabValues } from 'librechat-data-provider';
import type { SettingsContextValue } from '../types';
import { render, screen } from 'test/layout-test-utils';
import Sidebar from '../Sidebar';

const ctx: SettingsContextValue = {
  balanceEnabled: false,
  hasAnyPersonalizationFeature: false,
  hasMemoryOptOut: false,
  hasMemoryAccess: false,
  hasStatefulCodeSessions: false,
  hasRemoteAgents: false,
  hasUserProvidedEndpoints: false,
  hasMultiConvo: false,
  hasPrompts: false,
  isLocalProvider: true,
  emailEnabled: true,
  allowNameChange: true,
  allowEmailChange: true,
  passkeyLoginEnabled: false,
  hasEventConnections: false,
  hasPullRequestConnect: false,
  isTwoFactorPolicyProvider: true,
  twoFactorEnabled: false,
  allowAccountDeletion: true,
  mascotAllowed: true,
  sessionRailAutoOpenAllowed: true,
  engineSTT: 'browser',
  engineTTS: 'browser',
  langfuseConnectionAccess: false,
  adminPanelURL: '',
  replyTabBadgeAllowed: true,
  replyNotificationsAllowed: true,
  replyNotificationSoundAllowed: true,
  analyticsConfigured: false,
};

function setup(extra: Partial<SettingsContextValue> = {}, query = '') {
  const onQueryChange = jest.fn();
  render(
    <Tabs.Root value={SettingsTabValues.GENERAL}>
      <Sidebar
        ctx={{ ...ctx, ...extra }}
        query={query}
        onQueryChange={onQueryChange}
        onSelectTab={jest.fn()}
      />
    </Tabs.Root>,
  );
  return { onQueryChange };
}

describe('Sidebar', () => {
  it('does not offer an About tab, which TARS serves as its own page', () => {
    setup();
    expect(screen.queryByText('About')).not.toBeInTheDocument();
  });

  it('does not offer the Langfuse tab, even with Langfuse access', () => {
    setup({ langfuseConnectionAccess: true, langfusePromptSyncAccess: true });
    expect(screen.queryByText('Langfuse')).not.toBeInTheDocument();
  });

  it('does not offer the native Memories tab, whose memories pwc_tars keeps', () => {
    setup({ hasMemoryAccess: true, hasMemoryOptOut: true });
    expect(screen.queryByText('Memories')).not.toBeInTheDocument();
  });

  it('offers the Integrations tab only where there is something to connect', () => {
    setup();
    expect(screen.queryByText('Integrations')).not.toBeInTheDocument();
    setup({ hasPullRequestConnect: true });
    expect(screen.getByText('Integrations')).toBeInTheDocument();
  });

  it('does not offer the data controls tab', () => {
    setup();
    expect(screen.queryByText('Data & Privacy')).not.toBeInTheDocument();
  });

  it('forwards typing to onQueryChange', async () => {
    const { onQueryChange } = setup();
    await userEvent.type(screen.getByRole('textbox'), 'theme');
    expect(onQueryChange).toHaveBeenCalled();
  });

  it('Escape clears search when query is non-empty', async () => {
    const { onQueryChange } = setup({}, 'theme');
    const input = screen.getByRole('textbox');
    input.focus();
    await userEvent.keyboard('{Escape}');
    expect(onQueryChange).toHaveBeenCalledWith('');
  });

  it('Escape does not call onQueryChange when query is empty', async () => {
    const { onQueryChange } = setup({}, '');
    const input = screen.getByRole('textbox');
    input.focus();
    await userEvent.keyboard('{Escape}');
    expect(onQueryChange).not.toHaveBeenCalled();
  });

  it('shows a clear button that clears the query when there is text', async () => {
    const { onQueryChange } = setup({}, 'theme');
    await userEvent.click(screen.getByRole('button', { name: /clear search/i }));
    expect(onQueryChange).toHaveBeenCalledWith('');
  });

  it('hides the clear button when the query is empty', () => {
    setup({}, '');
    expect(screen.queryByRole('button', { name: /clear search/i })).not.toBeInTheDocument();
  });
});
