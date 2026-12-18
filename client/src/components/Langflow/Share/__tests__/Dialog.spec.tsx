import React from 'react';
import { PrincipalType } from 'librechat-data-provider';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import type {
  TPrincipal,
  TTarsWorkflowSharesResponse,
  TTarsWorkflowSharesSaveRequest,
} from 'librechat-data-provider';
import WorkflowShareDialog from '../Dialog';

const mockShowToast = jest.fn();
const mockMutate = jest.fn();
let mockShares: { data?: TTarsWorkflowSharesResponse; isLoading: boolean; isError: boolean };
let mockPicked: TPrincipal[] = [];

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(',')}` : key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
  useMediaQuery: () => false,
}));

jest.mock('~/data-provider', () => ({
  useTarsWorkflowSharesQuery: () => mockShares,
  usePrincipalDirectoryQuery: () => ({
    data: {
      enabled: true,
      users: [],
      groups: [{ type: 'group', idOnTheSource: 'g-1', name: '研發部', memberCount: 7 }],
    },
  }),
  useSaveTarsWorkflowSharesMutation: () => ({ mutate: mockMutate, isLoading: false }),
}));

/** Stands in for the directory picker: one button adds the picks, one only checks them. */
jest.mock('~/components/Sharing/PeoplePicker/DirectoryPeoplePicker', () => ({
  __esModule: true,
  default: ({
    onAddPeople,
    onPendingChange,
    excludeIds,
  }: {
    onAddPeople: (people: TPrincipal[]) => void;
    onPendingChange?: (people: TPrincipal[]) => void;
    excludeIds?: (string | undefined)[];
  }) => (
    <div data-testid="directory-people-picker" data-exclude={(excludeIds ?? []).join(',')}>
      <button type="button" data-testid="add-picks" onClick={() => onAddPeople(mockPicked)} />
      <button
        type="button"
        data-testid="check-picks"
        onClick={() => onPendingChange?.(mockPicked)}
      />
    </div>
  ),
}));

const PROJECT_ID = '36caa181-5172-4d37-9eb9-3aced42e82c1';
const REQUEST = { projectId: PROJECT_ID, projectName: 'Milk Project' };

const response = (
  overrides: Partial<TTarsWorkflowSharesResponse> = {},
): TTarsWorkflowSharesResponse => ({
  project: {
    projectId: PROJECT_ID,
    name: 'Milk Project',
    ownerTarsId: 'creator',
    ownerName: 'PwC_Milk',
    ownerIsSystem: false,
  },
  shares: [
    {
      principal_type: 'group',
      principal_id: 'g-1',
      role: 'editor',
      name: '研發部',
      is_active: true,
    },
    {
      principal_type: 'user',
      principal_id: 'u-gone',
      role: 'viewer',
      name: 'Gone',
      email: 'gone@example.com',
      is_active: false,
    },
  ],
  ...overrides,
});

const alice: TPrincipal = {
  type: PrincipalType.USER,
  id: 'mongo-id-of-alice',
  idOnTheSource: 'u-alice',
  name: 'Alice',
  source: 'tars',
};

const savedShares = () => (mockMutate.mock.calls[0][0] as TTarsWorkflowSharesSaveRequest).shares;

const renderDialog = (onClose = jest.fn()) => {
  render(<WorkflowShareDialog request={REQUEST} onClose={onClose} />);
  return onClose;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPicked = [];
  mockShares = { data: response(), isLoading: false, isError: false };
});

describe('WorkflowShareDialog', () => {
  it('shows the creator apart and the shares with their roles', () => {
    renderDialog();

    expect(screen.getByText('com_ui_langflow_share_title:Milk Project')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-share-creator')).toHaveTextContent(
      'com_ui_langflow_share_creator:PwC_Milk',
    );
    expect(screen.getByText('研發部')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'com_ui_role_select: 研發部 (com_ui_role_editor)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_langflow_share_disabled_role:com_ui_role_viewer'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('directory-people-picker')).toHaveAttribute(
      'data-exclude',
      'g-1,u-gone,creator',
    );
  });

  it('names the system account for its projects', () => {
    mockShares.data = response({
      project: { ...response().project, ownerTarsId: null, ownerName: null, ownerIsSystem: true },
    });
    renderDialog();

    expect(screen.getByTestId('workflow-share-creator')).toHaveTextContent(
      'com_ui_langflow_share_creator_system',
    );
  });

  it('saves nothing until something changes', () => {
    renderDialog();

    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('adds a pick as a viewer by its pwc_tars id, then closes on success', () => {
    mockPicked = [alice];
    mockMutate.mockImplementation((_body, options) => options.onSuccess());
    const onClose = renderDialog();

    fireEvent.click(screen.getByTestId('add-picks'));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(savedShares()).toEqual([
      { principal_type: 'group', principal_id: 'g-1', role: 'editor' },
      { principal_type: 'user', principal_id: 'u-gone', role: 'viewer' },
      { principal_type: 'user', principal_id: 'u-alice', role: 'viewer' },
    ]);
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_langflow_share_saved',
      status: 'success',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('includes people checked in the picker but not yet added', () => {
    mockPicked = [alice];
    renderDialog();

    fireEvent.click(screen.getByTestId('check-picks'));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(savedShares()).toContainEqual({
      principal_type: 'user',
      principal_id: 'u-alice',
      role: 'viewer',
    });
  });

  it('removes someone from the list', () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /Gone/ }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(savedShares()).toEqual([
      { principal_type: 'group', principal_id: 'g-1', role: 'editor' },
    ]);
  });

  it('lists the people refused for lacking Workflow and stays open', () => {
    mockPicked = [alice];
    mockMutate.mockImplementation((_body, options) =>
      options.onError({
        response: {
          status: 409,
          data: {
            error: 'TARS_WORKFLOW_SHARE_NO_ACCESS',
            blocked: [
              { principal_id: 'u-alice', name: 'Alice', standing: 'revoked' },
              { principal_id: 'u-off', name: 'Off', standing: 'disabled' },
            ],
          },
        },
      }),
    );
    const onClose = renderDialog();

    fireEvent.click(screen.getByTestId('add-picks'));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(screen.getByText('com_ui_langflow_share_blocked')).toBeInTheDocument();
    expect(screen.getByText('Alice', { selector: 'li' })).toBeInTheDocument();
    expect(screen.getByText('com_ui_langflow_share_blocked_disabled:Off')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('shows pwc_tars’s reason for refusing a save, or a generic line otherwise', () => {
    mockPicked = [alice];
    mockMutate.mockImplementationOnce((_body, options) =>
      options.onError({
        response: { status: 400, data: { error: '已停用的對象不可新增：Alice' } },
      }),
    );
    renderDialog();

    fireEvent.click(screen.getByTestId('add-picks'));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockShowToast).toHaveBeenLastCalledWith({
      message: '已停用的對象不可新增：Alice',
      status: 'error',
    });

    mockMutate.mockImplementationOnce((_body, options) =>
      options.onError({ response: { status: 502, data: { error: 'Failed to reach pwc_tars' } } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockShowToast).toHaveBeenLastCalledWith({
      message: 'com_ui_langflow_share_save_failed',
      status: 'error',
    });
  });

  it('says so when the share list cannot be read', () => {
    mockShares = { data: undefined, isLoading: false, isError: true };
    renderDialog();

    expect(screen.getByText('com_ui_langflow_share_load_failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });
});
