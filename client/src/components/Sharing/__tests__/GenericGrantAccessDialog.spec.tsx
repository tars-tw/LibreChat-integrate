import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PrincipalType, ResourceType, TARS_MCP_SHARE_BLOCKED } from 'librechat-data-provider';
import '@testing-library/jest-dom/extend-expect';
import type { TPrincipal } from 'librechat-data-provider';
import GenericGrantAccessDialog from '../GenericGrantAccessDialog';
import translationEn from '~/locales/en/translation.json';

const mockShowToast = jest.fn();
const mockLocalize = jest.fn((key: string) => key);
let mockPicked: TPrincipal[] = [];

const mockRefetchPermissions = jest.fn();
const mockUseResourcePermissionState = jest.fn();
const mockUseAuthContext = jest.fn(() => ({ user: { id: 'me', role: 'ADMIN' } }));
const allScopes = () => ({
  scoped: true,
  types: ['user', 'group', 'role'],
  everyone: true,
  filter: null,
  canGrant: () => true,
});
const mockUseShareScopes = jest.fn(allScopes);
const mockUseGetStartupConfig = jest.fn(() => ({ data: {} as { tarsAuth?: boolean } }));

const config = {
  defaultViewerRoleId: 'viewer',
  defaultOwnerRoleId: 'owner',
  getShareMessage: () => 'Share Agent',
  getResourceUrl: () => 'http://localhost/agent/1',
  getCopyUrlMessage: () => 'Copied',
};

const baseState = (overrides: Record<string, unknown> = {}) => ({
  config,
  permissionsData: { principals: [], public: false },
  isLoadingPermissions: false,
  isFetchingPermissions: false,
  permissionsError: null,
  refetchPermissions: mockRefetchPermissions,
  updatePermissionsMutation: { isLoading: false, mutateAsync: jest.fn() },
  currentShares: [],
  currentIsPublic: false,
  currentPublicRole: 'viewer',
  isPublic: false,
  setIsPublic: jest.fn(),
  publicRole: 'viewer',
  setPublicRole: jest.fn(),
  ...overrides,
});

jest.mock('~/hooks', () => ({
  useAuthContext: () => mockUseAuthContext(),
  useLocalize: () => mockLocalize,
  useResourcePermissionState: (...args: unknown[]) => mockUseResourcePermissionState(...args),
  useShareScopes: () => mockUseShareScopes(),
  useCopyToClipboard: () => jest.fn(),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => mockUseGetStartupConfig(),
}));

/** Stands in for the directory picker: one button adds the queued picks, one only checks them,
 *  and like the real one it drops checked picks once the host lists them. */
jest.mock('../PeoplePicker/DirectoryPeoplePicker', () => ({
  __esModule: true,
  default: function MockPicker({
    onAddPeople,
    onPendingChange,
    excludeIds = [],
    allowSelectAllUsers,
  }: {
    onAddPeople: (people: TPrincipal[]) => void;
    onPendingChange?: (people: TPrincipal[]) => void;
    excludeIds?: (string | undefined)[];
    allowSelectAllUsers?: boolean;
  }) {
    const listed =
      mockPicked.length > 0 && mockPicked.every((pick) => excludeIds.includes(pick.idOnTheSource));
    const { useEffect } = jest.requireActual<typeof React>('react');
    useEffect(() => {
      if (listed) {
        onPendingChange?.([]);
      }
    }, [listed, onPendingChange]);
    return (
      <div data-testid="directory-people-picker" data-select-all={String(allowSelectAllUsers)}>
        <button type="button" data-testid="add-picks" onClick={() => onAddPeople(mockPicked)} />
        <button
          type="button"
          data-testid="check-picks"
          onClick={() => onPendingChange?.(mockPicked)}
        />
      </div>
    );
  },
}));

jest.mock('../PeoplePicker/UnifiedPeopleSearch', () => ({
  __esModule: true,
  default: () => <div data-testid="unified-people-search" />,
}));
jest.mock('../PublicSharingToggle', () => ({
  __esModule: true,
  default: () => <div data-testid="public-toggle" />,
}));
jest.mock('../PeoplePicker', () => ({
  __esModule: true,
  SelectedPrincipalsList: ({
    principles,
    onRoleChange,
  }: {
    principles: TPrincipal[];
    onRoleChange?: (key: string, role: string) => void;
  }) => (
    <ul data-testid="principals-list">
      {principles.map((principal) => (
        <li key={principal.name}>
          {principal.name}
          <button
            type="button"
            data-testid={`promote-${principal.name}`}
            onClick={() => onRoleChange?.(`${principal.type}-${principal.id}`, 'owner')}
          />
        </li>
      ))}
    </ul>
  ),
}));

const renderDialog = (
  onGrantAccess?: React.ComponentProps<typeof GenericGrantAccessDialog>['onGrantAccess'],
  props: { hidePublicSharing?: boolean; resourceType?: ResourceType } = {},
) =>
  render(
    <GenericGrantAccessDialog
      resourceDbId="agent-db-1"
      resourceId="agent-1"
      resourceName="Test Agent"
      resourceType={ResourceType.AGENT}
      onGrantAccess={onGrantAccess}
      {...props}
    />,
  );

describe('GenericGrantAccessDialog - permissions load failure', () => {
  beforeEach(() => {
    mockLocalize.mockReset().mockImplementation((key: string) => key);
    mockUseResourcePermissionState.mockReset();
    mockRefetchPermissions.mockReset();
    mockUseAuthContext.mockReturnValue({ user: { id: 'me', role: 'ADMIN' } });
    mockUseShareScopes.mockImplementation(allScopes);
    mockUseGetStartupConfig.mockReturnValue({ data: {} });
  });

  it('renders a compact alert button (not the share trigger, not raw text) when permissions fail to load', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({ permissionsError: new Error('boom'), permissionsData: undefined }),
    );

    const { container } = renderDialog();

    expect(
      screen.getByRole('button', { name: /com_ui_permissions_failed_load/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^com_ui_share_var/ })).not.toBeInTheDocument();
    expect(container.querySelector('.spinner')).not.toBeInTheDocument();
  });

  it('retries the permissions fetch when the alert button is clicked', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({ permissionsError: new Error('boom'), permissionsData: undefined }),
    );

    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /com_ui_permissions_failed_load/ }));
    expect(mockRefetchPermissions).toHaveBeenCalledTimes(1);
  });

  it('shows a spinner instead of the alert icon while refetching', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        permissionsError: new Error('boom'),
        permissionsData: undefined,
        isFetchingPermissions: true,
      }),
    );

    const { container } = renderDialog();

    expect(
      screen.getByRole('button', { name: /com_ui_permissions_failed_load/ }),
    ).toBeInTheDocument();
    expect(container.querySelector('.spinner')).toBeInTheDocument();
  });

  it('renders the normal share trigger and dialog body when permissions load successfully', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState());

    renderDialog();

    expect(
      screen.queryByRole('button', { name: /com_ui_permissions_failed_load/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.getByTestId('unified-people-search')).toBeInTheDocument();
    expect(screen.getByText('com_ui_no_individual_resource_access')).toBeInTheDocument();
    expect(screen.getByTestId('public-toggle')).toBeInTheDocument();
  });

  it('lets a resource say who has access while no person or group is added', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState());
    render(
      <GenericGrantAccessDialog
        resourceDbId="agent-db-1"
        resourceName="Test Agent"
        resourceType={ResourceType.AGENT}
        alone="Anyone with the link"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    expect(screen.getByText('Anyone with the link')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_no_individual_resource_access')).not.toBeInTheDocument();
  });

  it('lists the signed-in owner beside everyone else', () => {
    const owner = { type: 'user', id: 'me', name: 'Me', accessRoleId: 'owner' };
    const dustin = { type: 'user', id: 'u-2', name: 'Dustin Healy', accessRoleId: 'viewer' };
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        permissionsData: { principals: [owner, dustin], public: false },
        currentShares: [owner, dustin],
      }),
    );

    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    expect(screen.getByText('Me')).toBeInTheDocument();
    expect(screen.getByText('Dustin Healy')).toBeInTheDocument();
  });

  it('lets an admin manage agent principals without people picker or public sharing permissions', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState());
    mockUseShareScopes.mockReturnValue({ ...allScopes(), types: [], everyone: false });

    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.getByTestId('unified-people-search')).toBeInTheDocument();
    expect(screen.queryByTestId('public-toggle')).not.toBeInTheDocument();
  });

  it('keeps existing grants visible without search when only everyone sharing is enabled', () => {
    mockUseAuthContext.mockReturnValue({ user: { id: 'me', role: 'USER' } });
    const grant = { type: 'group', id: 'group-1', name: 'Team', accessRoleId: 'viewer' };
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        permissionsData: { principals: [grant], public: true },
        currentShares: [grant],
        isPublic: true,
        currentIsPublic: true,
      }),
    );
    mockUseShareScopes.mockReturnValue({ ...allScopes(), types: [], canGrant: () => false });

    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByTestId('public-toggle')).toBeInTheDocument();
    expect(screen.queryByTestId('unified-people-search')).not.toBeInTheDocument();
  });

  it('lists the pwc_tars directory to any user, without people picker permissions', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState());
    mockUseAuthContext.mockReturnValue({ user: { id: 'me', role: 'USER' } });
    mockUseShareScopes.mockReturnValue({
      ...allScopes(),
      types: [],
      everyone: false,
      canGrant: () => false,
    });
    mockUseGetStartupConfig.mockReturnValue({ data: { tarsAuth: true } });

    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.getByTestId('directory-people-picker')).toBeInTheDocument();
    expect(screen.queryByTestId('unified-people-search')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    [ResourceType.AGENT, 'true'],
    [ResourceType.PROMPTGROUP, 'false'],
  ])('offers selecting every user only for agents (%s)', (resourceType, offered) => {
    mockUseResourcePermissionState.mockReturnValue(baseState());
    mockUseGetStartupConfig.mockReturnValue({ data: { tarsAuth: true } });

    renderDialog(undefined, { resourceType });
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.getByTestId('directory-people-picker')).toHaveAttribute(
      'data-select-all',
      offered,
    );
  });

  it('keeps typed search without pwc_tars', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState());

    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

    expect(screen.getByTestId('unified-people-search')).toBeInTheDocument();
    expect(screen.queryByTestId('directory-people-picker')).not.toBeInTheDocument();
  });

  describe('picks left in the pwc_tars directory picker', () => {
    const owner: TPrincipal = {
      type: PrincipalType.USER,
      id: 'owner-1',
      name: 'Owner',
      source: 'tars',
      idOnTheSource: 't-owner',
      accessRoleId: 'owner' as TPrincipal['accessRoleId'],
    };
    const amy: TPrincipal = {
      type: PrincipalType.USER,
      name: 'Amy',
      source: 'tars',
      idOnTheSource: 't-amy',
    };
    const boss: TPrincipal = {
      type: PrincipalType.GROUP,
      name: 'BOSS專用',
      source: 'tars',
      idOnTheSource: 't-boss',
    };

    const openDirectoryDialog = (state: Record<string, unknown> = {}) => {
      const mutateAsync = jest.fn().mockResolvedValue({});
      mockUseGetStartupConfig.mockReturnValue({ data: { tarsAuth: true } });
      mockUseResourcePermissionState.mockReturnValue(
        baseState({
          permissionsData: { principals: [owner], public: false },
          currentShares: [owner],
          updatePermissionsMutation: { isLoading: false, mutateAsync },
          ...state,
        }),
      );
      renderDialog();
      fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
      return mutateAsync;
    };
    const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });

    beforeEach(() => {
      mockPicked = [amy, boss];
    });

    it('enables Save for checked picks and shares them with the default role', async () => {
      const mutateAsync = openDirectoryDialog();
      expect(saveButton()).toBeDisabled();

      fireEvent.click(screen.getByTestId('check-picks'));
      expect(saveButton()).not.toBeDisabled();
      await act(async () => {
        fireEvent.click(saveButton());
      });

      expect(mutateAsync).toHaveBeenCalledWith({
        resourceType: ResourceType.AGENT,
        resourceId: 'agent-db-1',
        data: {
          updated: [
            expect.objectContaining({ idOnTheSource: 't-amy', accessRoleId: 'viewer' }),
            expect.objectContaining({ idOnTheSource: 't-boss', accessRoleId: 'viewer' }),
          ],
          removed: [],
        },
      });
    });

    it('shares a pick once when it is both checked and added', async () => {
      const mutateAsync = openDirectoryDialog();

      fireEvent.click(screen.getByTestId('check-picks'));
      fireEvent.click(screen.getByTestId('add-picks'));
      await act(async () => {
        fireEvent.click(saveButton());
      });

      expect(mutateAsync.mock.calls[0][0].data.updated).toHaveLength(2);
    });

    it('names who a share was refused for and clears that with the draft', async () => {
      const mutateAsync = openDirectoryDialog();
      mutateAsync.mockRejectedValue({
        response: {
          data: {
            code: TARS_MCP_SHARE_BLOCKED,
            blocked: [
              {
                principal_type: 'user',
                idOnTheSource: 't-amy',
                name: 'Amy',
                servers: [
                  { mcp_server_id: 's1', server_name: 'Maps', no_access: true, tool_names: [] },
                ],
              },
            ],
          },
        },
      });

      fireEvent.click(screen.getByTestId('check-picks'));
      await act(async () => {
        fireEvent.click(saveButton());
      });

      /** Once in the refusal, once in the list the pick has joined. */
      expect(screen.getAllByText('Amy')).toHaveLength(2);
      expect(screen.getByText('com_ui_tars_mcp_share_blocked')).toBeInTheDocument();
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'com_ui_tars_mcp_share_blocked', status: 'error' }),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

      expect(screen.queryByText('com_ui_tars_mcp_share_blocked')).not.toBeInTheDocument();
    });

    const refusedFor = (idOnTheSource: string, name: string) => ({
      response: {
        data: {
          code: TARS_MCP_SHARE_BLOCKED,
          blocked: [{ principal_type: 'user', idOnTheSource, name, servers: [] }],
        },
      },
    });
    const leaveOut = () =>
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_mcp_share_remove_blocked' }));
    const save = () =>
      act(async () => {
        fireEvent.click(saveButton());
      });

    it.each(['check-picks', 'add-picks'])(
      'leaves the refused people out and shares with the rest (%s)',
      async (pick) => {
        const mutateAsync = openDirectoryDialog();
        mutateAsync.mockRejectedValueOnce(refusedFor('t-amy', 'Amy'));

        fireEvent.click(screen.getByTestId(pick));
        await save();
        leaveOut();

        expect(screen.queryByText('com_ui_tars_mcp_share_blocked')).not.toBeInTheDocument();
        await save();
        expect(mutateAsync.mock.calls[1][0].data).toEqual({
          updated: [expect.objectContaining({ idOnTheSource: 't-boss', accessRoleId: 'viewer' })],
          removed: [],
        });
      },
    );

    it('keeps the saved access of a refused person who was already shared with', async () => {
      const amy = {
        type: PrincipalType.USER,
        id: 'local-amy',
        idOnTheSource: 't-amy',
        name: 'Amy',
        accessRoleId: 'editor',
      };
      mockPicked = [boss];
      const mutateAsync = openDirectoryDialog({
        permissionsData: { principals: [owner, amy], public: false },
        currentShares: [owner, amy],
      });
      mutateAsync.mockRejectedValueOnce(refusedFor('t-amy', 'Amy'));

      fireEvent.click(screen.getByTestId('add-picks'));
      fireEvent.click(screen.getByTestId('promote-Amy'));
      await save();
      expect(mutateAsync.mock.calls[0][0].data.updated).toHaveLength(2);
      leaveOut();
      await save();

      expect(mutateAsync.mock.calls[1][0].data).toEqual({
        updated: [expect.objectContaining({ idOnTheSource: 't-boss' })],
        removed: [],
      });
    });

    it('drops the checked picks when the dialog is closed without saving', async () => {
      const mutateAsync = openDirectoryDialog();

      fireEvent.click(screen.getByTestId('check-picks'));
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));

      expect(saveButton()).toBeDisabled();
      expect(mutateAsync).not.toHaveBeenCalled();
    });
  });

  describe('public sharing on an agent bound to MCP tools', () => {
    const openDialog = (state: Record<string, unknown> = {}) => {
      mockUseResourcePermissionState.mockReturnValue(baseState(state));
      renderDialog(undefined, { hidePublicSharing: true });
      fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    };

    it('is not offered', () => {
      openDialog();

      expect(screen.queryByTestId('public-toggle')).not.toBeInTheDocument();
    });

    it('stays available to turn off on an agent that is already public', () => {
      openDialog({ currentIsPublic: true, isPublic: true });

      expect(screen.getByTestId('public-toggle')).toBeInTheDocument();
    });
  });

  describe('a project whose owner may no longer share', () => {
    const owner = { type: 'user', id: 'me', name: 'Me', accessRoleId: 'owner' };
    const dustin = { type: 'user', id: 'u-2', name: 'Dustin Healy', accessRoleId: 'viewer' };
    const open = (shares: object[], isPublic = false, resourceType = ResourceType.PROJECT) => {
      mockUseAuthContext.mockReturnValue({ user: { id: 'me', role: 'USER' } });
      mockUseShareScopes.mockReturnValue({
        ...allScopes(),
        types: [],
        everyone: false,
        canGrant: () => false,
      });
      mockUseResourcePermissionState.mockReturnValue(
        baseState({
          permissionsData: { principals: shares, public: isPublic },
          currentShares: shares,
          currentIsPublic: isPublic,
          isPublic,
        }),
      );
      render(<GenericGrantAccessDialog resourceDbId="p-1" resourceType={resourceType} />);
      const trigger = screen.queryByRole('button', { name: /^com_ui_share_var/ });
      if (trigger) {
        fireEvent.click(trigger);
      }
      return trigger != null;
    };

    it('still lists the members to remove, without a way to add any', () => {
      expect(open([owner, dustin])).toBe(true);
      expect(screen.getByText('Dustin Healy')).toBeInTheDocument();
      expect(screen.queryByTestId('unified-people-search')).not.toBeInTheDocument();
      expect(screen.queryByTestId('public-toggle')).not.toBeInTheDocument();
    });

    it('still offers to turn off access for everyone', () => {
      expect(open([owner], true)).toBe(true);
      expect(screen.getByTestId('public-toggle')).toBeInTheDocument();
    });

    it('stays away without members, and for other resources', () => {
      expect(open([owner])).toBe(false);
      expect(open([owner, dustin], true, ResourceType.SKILL)).toBe(false);
    });

    it('goes by the count it is given, and loads the members once it opens', () => {
      const withCount = (sharedWith: number) => {
        open([]);
        mockUseResourcePermissionState
          .mockReset()
          .mockReturnValue(baseState({ permissionsData: undefined, isLoadingPermissions: true }));
        return render(
          <GenericGrantAccessDialog
            compact
            resourceDbId="p-1"
            resourceType={ResourceType.PROJECT}
            sharedWith={sharedWith}
          />,
        );
      };
      const loads = () => mockUseResourcePermissionState.mock.lastCall[3];

      withCount(0).unmount();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();

      withCount(2);
      const trigger = screen.getByRole('button', { name: /^com_ui_share_var/ });
      expect(trigger).toHaveTextContent('com_ui_shared');
      /** The count takes all users for one, so it cannot tell them from chosen people. */
      expect(trigger).not.toHaveAccessibleName(/com_ui_share_some/);
      expect(loads()).toBe(false);
      fireEvent.click(trigger);
      expect(loads()).toBe(true);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  const me = { type: 'user', id: 'me', name: 'Me', accessRoleId: 'owner' };
  const other = { type: 'user', id: 'u-2', name: 'Dustin Healy', accessRoleId: 'owner' };
  const team = { type: 'group', id: 'g-1', name: 'Team', accessRoleId: 'viewer' };

  it.each([
    ['the owner alone', [me], false, 'Only you', 'Only you have access'],
    [
      'an admin looking at another owner’s item',
      [other],
      false,
      'Only the owner',
      'Only the owner has access',
    ],
    ['a second owner', [other, me], false, 'Shared', 'Shared with specific people or groups'],
    ['a group', [me, team], false, 'Shared', 'Shared with specific people or groups'],
    ['all users besides a group', [me, team], true, 'All users', 'Shared with all users'],
  ])('says on the button who has access: %s', (_case, shares, isPublic, label, detail) => {
    mockLocalize.mockImplementation((key) => (translationEn as Record<string, string>)[key] ?? key);
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        permissionsData: { principals: shares, public: isPublic },
        currentShares: shares,
        currentIsPublic: isPublic,
      }),
    );
    renderDialog();
    expect(screen.getByRole('button', { name: `Share {{0}}: ${detail}` })).toHaveTextContent(
      new RegExp(`^${label}$`),
    );
  });

  it('never calls an artifact private, which may have a public link', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        permissionsData: { principals: [me], public: false },
        currentShares: [me],
      }),
    );
    render(<GenericGrantAccessDialog resourceDbId="a-1" resourceType={ResourceType.ARTIFACT} />);
    expect(screen.getByRole('button', { name: 'com_ui_share_var' })).toHaveTextContent(
      /^com_ui_share$/,
    );
  });

  it('says that a public link opens it, whoever it is shared with', () => {
    for (const shares of [[me], [me, { ...me, id: 'u-2' }]]) {
      mockUseResourcePermissionState.mockReturnValue(
        baseState({
          permissionsData: { principals: shares, public: false },
          currentShares: shares,
        }),
      );
      const { unmount } = render(
        <GenericGrantAccessDialog
          isLinked
          resourceDbId="a-1"
          resourceType={ResourceType.ARTIFACT}
        />,
      );
      expect(
        screen.getByRole('button', { name: 'com_ui_share_var: com_ui_exhibit_public_mark_info' }),
      ).toHaveTextContent(/^com_ui_exhibit_public_mark$/);
      unmount();
    }
  });

  it('claims no audience until the permissions are there', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({ permissionsData: undefined, isLoadingPermissions: true }),
    );
    renderDialog();
    expect(screen.getByRole('button', { name: 'com_ui_share_var' })).toHaveTextContent(/^$/);
  });

  it('lets nobody change or save anything before the members are there', () => {
    mockUseResourcePermissionState.mockReturnValue(
      baseState({ isLoadingPermissions: true, isPublic: true }),
    );
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    expect(screen.queryByTestId('public-toggle')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('lets a change to everyone’s access be saved once they are', () => {
    mockUseResourcePermissionState.mockReturnValue(baseState({ isPublic: true }));
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    expect(screen.getByTestId('public-toggle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeEnabled();
  });

  it('discards the draft through the shared close path', () => {
    const setIsPublic = jest.fn();
    const setPublicRole = jest.fn();
    mockUseResourcePermissionState.mockReturnValue(baseState({ setIsPublic, setPublicRole }));

    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /^com_ui_share_var/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(setIsPublic).toHaveBeenCalledWith(false);
    expect(setPublicRole).toHaveBeenCalledWith('viewer');
  });

  it.each([
    ['RESOURCE_PERMISSIONS_BUSY', 'com_ui_permissions_busy'],
    ['RESOURCE_PERMISSIONS_UNAVAILABLE', 'com_ui_permissions_unavailable'],
    ['PERMISSION_AUDIT_UNAVAILABLE', 'com_ui_permissions_audit_unavailable'],
    ['PRINCIPAL_PREPARATION_FAILED', 'com_ui_permissions_principal_preparation_failed'],
    ['DIRECTORY_VERIFICATION_UNAVAILABLE', 'com_ui_permissions_directory_verification_unavailable'],
    ['SOMETHING_ELSE', 'com_ui_permissions_failed_update'],
  ])('shows the localized message for the %s failure code on save', async (code, key) => {
    const diagnostic = 'Internal database or directory provider diagnostic';
    const mutateAsync = jest.fn().mockRejectedValue({
      message: diagnostic,
      response: { data: { code, message: diagnostic, details: diagnostic } },
    });
    const onGrantAccess = jest.fn();
    mockLocalize.mockImplementation((key) => (translationEn as Record<string, string>)[key] ?? key);
    mockUseResourcePermissionState.mockReturnValue(
      baseState({
        isPublic: true,
        currentIsPublic: false,
        updatePermissionsMutation: { isLoading: false, mutateAsync },
      }),
    );
    mockShowToast.mockClear();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    renderDialog(onGrantAccess);
    fireEvent.click(screen.getByRole('button', { name: /^Share \{\{0\}\}/ }));
    fireEvent.click(screen.getByRole('button', { name: translationEn.com_ui_save }));

    const message = (translationEn as Record<string, string>)[key];
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith({ message, status: 'error' }));
    expect(message).toEqual(expect.any(String));
    expect(message).not.toContain(diagnostic);
    expect(mockLocalize).toHaveBeenCalledWith(key);
    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(onGrantAccess).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: translationEn.com_ui_save })).toBeEnabled();
  });
});
