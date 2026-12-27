import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type {
  TTarsModelProfile,
  TTarsLiteLLMMirror,
  TTarsModelPermission,
} from 'librechat-data-provider';
import ModelProfileManager from '../Manager';

type MutationOptions = {
  onSuccess?: (data: unknown) => void;
  onError?: (error: unknown) => void;
};

const profiles: TTarsModelProfile[] = [
  {
    id: 'p-2',
    name: 'qwen-local',
    version: 'v2',
    type: 'VLLM',
    description: '{"zh-TW":"地端模型","en-US":"On-prem model"}',
    status: 0,
    config: null,
    endpoint: 'http://10.0.0.5:8000',
    api_version: null,
    updated_at: '2026-09-01T00:00:00Z',
  },
  {
    id: 'p-1',
    name: 'gpt-5.4',
    display_name: '快速模型',
    version: null,
    type: 'CLOUD',
    description: 'Cloud model',
    status: 1,
    config: '{"max_token": 8192}',
    endpoint: 'https://api.openai.com/v1',
    api_version: '2024-10-21',
    updated_at: '2026-10-01T00:00:00Z',
  },
];

const mockShowToast = jest.fn();
let mockQuery: { data?: TTarsModelProfile[]; isLoading: boolean; isError: boolean };
let mockPermissions: { data?: TTarsModelPermission[]; isLoading: boolean; isError: boolean };
const mockCheckModels = jest.fn();
let mockChatModels: {
  data?: { models: string[] | null };
  isFetching: boolean;
  refetch: () => void;
};
const mockSetDefault = jest.fn();
let mockMirror: { data?: TTarsLiteLLMMirror };
const mockSync = jest.fn();

/** What pwc_tars answers while LiteLLM manages the models: one LiteLLM model is left out. */
const managedMirror: TTarsLiteLLMMirror = {
  managed: true,
  applied: false,
  adminUrl: 'https://litellm.example.com/ui',
  result: {
    models: 3,
    created: ['gpt-6-sol'],
    updated: [],
    removed: [],
    issues: [{ model: 'tts-1', id: 't', reason: 'TARS 不使用這個用途（mode=audio_speech）' }],
    errors: [],
  },
};

/** gpt-5.4 is assigned (one group, an active and a disabled user); qwen-local is open to everyone. */
const permissions: TTarsModelPermission[] = [
  { model_profile_id: 'p-2', everyone: true, principals: [] },
  {
    model_profile_id: 'p-1',
    everyone: false,
    principals: [
      { principal_type: 'group', principal_id: 'g1', name: 'BOSS', email: null, is_active: true },
      { principal_type: 'user', principal_id: 'u1', name: 'Amy', email: 'amy@x', is_active: true },
      { principal_type: 'user', principal_id: 'u2', name: 'Bob', email: null, is_active: false },
    ],
  },
];

jest.mock('~/data-provider', () => ({
  useTarsModelProfilesQuery: () => mockQuery,
  useTarsModelsQuery: () => mockChatModels,
  useTarsModelPermissionsQuery: () => mockPermissions,
  useTarsLiteLLMMirrorQuery: () => mockMirror,
  useSetTarsDefaultModelMutation: () => ({ mutate: mockSetDefault, isLoading: false }),
  useRunTarsLiteLLMMirrorMutation: (options: MutationOptions) => ({
    isLoading: false,
    mutate: () => {
      mockSync();
      options.onSuccess?.({ ...managedMirror, applied: true });
    },
  }),
}));

/** Stands in for the assign dialog; its own spec covers what happens inside. */
jest.mock('../Assign', () => ({
  __esModule: true,
  default: ({ profile, onClose }: { profile: TTarsModelProfile; onClose: () => void }) => (
    <div role="dialog" aria-label={`assign:${profile.name}`}>
      <button type="button" data-testid="close-assign" onClick={onClose} />
    </div>
  ),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

const bodyRows = () => screen.getAllByRole('row').slice(1);

describe('ModelProfileManager', () => {
  beforeEach(() => {
    mockShowToast.mockClear();
    mockQuery = { data: profiles, isLoading: false, isError: false };
    mockPermissions = { data: permissions, isLoading: false, isError: false };
    mockChatModels = { data: undefined, isFetching: false, refetch: mockCheckModels };
    mockCheckModels.mockClear();
    mockSetDefault.mockClear();
    mockMirror = { data: { managed: false, applied: false, adminUrl: null, result: null } };
    mockSync.mockClear();
  });

  it('shows nothing but the loader while the list loads', () => {
    mockQuery = { data: undefined, isLoading: true, isError: false };
    render(<ModelProfileManager />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_models_empty')).not.toBeInTheDocument();
  });

  it('tells a failed load apart from an empty list', () => {
    mockQuery = { data: undefined, isLoading: false, isError: true };
    render(<ModelProfileManager />);
    expect(screen.getByText('com_ui_tars_models_load_failed')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_models_empty')).not.toBeInTheDocument();
  });

  it('lists every profile by name with the description in the UI language', () => {
    render(<ModelProfileManager />);
    const rows = bodyRows();
    expect(within(rows[0]).getByText('gpt-5.4')).toBeInTheDocument();
    expect(within(rows[1]).getByText('qwen-local')).toBeInTheDocument();
    expect(within(rows[1]).getByText('On-prem model')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_models_total:2')).toBeInTheDocument();
  });

  it('shows the version under the name and the API version under the endpoint', () => {
    render(<ModelProfileManager />);
    const [gpt, qwen] = bodyRows();
    expect(within(qwen).getByText('com_ui_tars_models_version v2')).toBeInTheDocument();
    expect(within(gpt).getByText('com_ui_tars_models_api_version 2024-10-21')).toBeInTheDocument();
    expect(within(gpt).queryByText(/^com_ui_tars_models_version /)).not.toBeInTheDocument();
    expect(within(qwen).queryByText(/^com_ui_tars_models_api_version /)).not.toBeInTheDocument();
  });

  it('shows a display name under the model name, and none for a model without one', () => {
    render(<ModelProfileManager />);
    const [gpt, qwen] = bodyRows();
    expect(within(gpt).getByText('gpt-5.4')).toBeInTheDocument();
    expect(within(gpt).getByText('com_ui_tars_models_display_name 快速模型')).toBeInTheDocument();
    expect(within(qwen).queryByText(/^com_ui_tars_models_display_name /)).not.toBeInTheDocument();
  });

  it('finds a model by its display name', async () => {
    const user = userEvent.setup();
    render(<ModelProfileManager />);
    await user.type(screen.getByRole('textbox', { name: 'com_ui_tars_models_search' }), '快速');
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('gpt-5.4')).toBeInTheDocument();
  });

  it('marks a model open to everyone and counts the assignees of the rest', () => {
    render(<ModelProfileManager />);
    const [gpt, qwen] = bodyRows();
    const openToAll = within(qwen).getAllByRole('img', { name: 'com_ui_tars_models_open_to_all' });
    expect(openToAll).toHaveLength(2);
    openToAll.forEach((cell) => expect(cell).toHaveTextContent('\u221E'));
    expect(
      within(gpt).queryByRole('img', { name: 'com_ui_tars_models_open_to_all' }),
    ).not.toBeInTheDocument();
    expect(
      within(gpt).getByRole('button', { name: 'com_ui_tars_models_users_title:gpt-5.4,2' }),
    ).toHaveTextContent('2');
    expect(
      within(gpt).getByRole('button', { name: 'com_ui_tars_models_groups_title:gpt-5.4,1' }),
    ).toHaveTextContent('1');
  });

  it('lists the assigned users by name, disabled ones marked', async () => {
    const user = userEvent.setup();
    render(<ModelProfileManager />);
    await user.click(
      screen.getByRole('button', { name: 'com_ui_tars_models_users_title:gpt-5.4,2' }),
    );
    expect(screen.getByText('Amy')).toBeInTheDocument();
    expect(screen.getByText('amy@x')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_mcp_disabled')).toBeInTheDocument();
  });

  it('calls a model the overview does not list not open, since only administrators can use it', () => {
    mockPermissions = { data: [permissions[1]], isLoading: false, isError: false };
    render(<ModelProfileManager />);
    const [, qwen] = bodyRows();
    expect(within(qwen).getByText('com_ui_tars_models_closed')).toBeInTheDocument();
    expect(
      within(qwen).queryByRole('img', { name: 'com_ui_tars_models_open_to_all' }),
    ).not.toBeInTheDocument();
  });

  it('does not call a model open to everyone before its assignees have loaded', () => {
    mockPermissions = { data: undefined, isLoading: true, isError: false };
    render(<ModelProfileManager />);
    expect(
      screen.queryByRole('img', { name: 'com_ui_tars_models_open_to_all' }),
    ).not.toBeInTheDocument();
  });

  it('opens the assign dialog for the chosen model', async () => {
    const user = userEvent.setup();
    render(<ModelProfileManager />);
    await user.click(
      screen.getByRole('button', { name: 'com_ui_tars_models_assign_title:qwen-local' }),
    );
    expect(screen.getByRole('dialog', { name: 'assign:qwen-local' })).toBeInTheDocument();

    await user.click(screen.getByTestId('close-assign'));
    expect(screen.queryByRole('dialog', { name: 'assign:qwen-local' })).not.toBeInTheDocument();
  });

  it('searches across name, type, endpoint and description', async () => {
    const user = userEvent.setup();
    render(<ModelProfileManager />);
    await user.type(screen.getByRole('textbox', { name: 'com_ui_tars_models_search' }), '10.0.0');
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('qwen-local')).toBeInTheDocument();

    await user.clear(screen.getByRole('textbox', { name: 'com_ui_tars_models_search' }));
    await user.type(screen.getByRole('textbox', { name: 'com_ui_tars_models_search' }), 'nothing');
    expect(screen.getByText('com_ui_tars_models_empty')).toBeInTheDocument();
  });

  it("shows each model's status as text, with no enable switch", () => {
    render(<ModelProfileManager />);
    const [gpt, qwen] = bodyRows();
    expect(within(gpt).getByText('com_ui_tars_users_enabled')).toBeInTheDocument();
    expect(within(qwen).getByText('com_ui_tars_users_disabled')).toBeInTheDocument();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('only assigns: no add, edit or delete, whether or not LiteLLM is configured', () => {
    for (const mirror of [mockMirror, { data: managedMirror }]) {
      mockMirror = mirror;
      const { unmount } = render(<ModelProfileManager />);
      expect(screen.queryByRole('button', { name: /com_ui_tars_models_add/ })).toBeNull();
      expect(screen.queryAllByRole('button', { name: 'com_ui_edit' })).toHaveLength(0);
      expect(screen.queryAllByRole('button', { name: 'com_ui_delete' })).toHaveLength(0);
      expect(
        screen.getByRole('button', { name: 'com_ui_tars_models_assign_title:gpt-5.4' }),
      ).toBeEnabled();
      unmount();
    }
  });

  it('warns that no model can be called while LiteLLM is not configured', () => {
    render(<ModelProfileManager />);
    expect(screen.getByText('com_ui_tars_models_litellm_unconfigured')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_models_litellm_managed')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /com_ui_tars_models_litellm_sync/ }),
    ).not.toBeInTheDocument();
  });

  it('shows no LiteLLM panel before its state has loaded', () => {
    mockMirror = { data: undefined };
    render(<ModelProfileManager />);
    expect(screen.queryByText('com_ui_tars_models_litellm_unconfigured')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_models_litellm_managed')).not.toBeInTheDocument();
    expect(bodyRows()).toHaveLength(2);
  });

  describe('while LiteLLM manages the models', () => {
    beforeEach(() => {
      mockMirror = { data: managedMirror };
    });

    it('links to LiteLLM and lists the models TARS leaves out', () => {
      render(<ModelProfileManager />);
      expect(screen.getByText('com_ui_tars_models_litellm_managed')).toBeInTheDocument();
      expect(screen.queryByText('com_ui_tars_models_litellm_unconfigured')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: /com_ui_tars_models_litellm_open/ })).toHaveAttribute(
        'href',
        'https://litellm.example.com/ui',
      );
      expect(screen.getByText('com_ui_tars_models_litellm_pending:1,0,0')).toBeInTheDocument();
      expect(screen.getByText('tts-1')).toBeInTheDocument();
    });

    it('syncs on request and reports what changed', async () => {
      const user = userEvent.setup();
      render(<ModelProfileManager />);
      await user.click(screen.getByRole('button', { name: /com_ui_tars_models_litellm_sync/ }));
      expect(mockSync).toHaveBeenCalledTimes(1);
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_models_litellm_synced:1,0,0',
        status: 'success',
      });
    });
  });

  describe('default model', () => {
    const withDefault = (id: string) =>
      profiles.map((profile) => ({ ...profile, is_default: profile.id === id }));
    const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

    const starOf = (name: string, action: 'set' | 'clear') =>
      within(rowOf(name)).queryByRole('button', {
        name: `com_ui_tars_models_default_${action}:${name}`,
      });

    it('stars only the default model', () => {
      mockQuery.data = withDefault('p-2');
      render(<ModelProfileManager />);
      expect(starOf('qwen-local', 'clear')).toHaveAttribute('aria-pressed', 'true');
      expect(starOf('gpt-5.4', 'set')).toHaveAttribute('aria-pressed', 'false');
    });

    it('marks an enabled model open to everyone, and unmarks the default', async () => {
      const user = userEvent.setup();
      mockQuery.data = profiles.map((profile) => ({ ...profile, status: 1 }));
      const { unmount } = render(<ModelProfileManager />);
      await user.click(starOf('qwen-local', 'set') as HTMLElement);
      expect(mockSetDefault).toHaveBeenLastCalledWith({ modelProfileId: 'p-2', isDefault: true });
      unmount();

      mockQuery.data = withDefault('p-2');
      render(<ModelProfileManager />);
      await user.click(starOf('qwen-local', 'clear') as HTMLElement);
      expect(mockSetDefault).toHaveBeenLastCalledWith({ modelProfileId: 'p-2', isDefault: false });
    });

    it('refuses a model that is disabled or not open to everyone, saying why', () => {
      render(<ModelProfileManager />);
      expect(starOf('qwen-local', 'set')).toBeDisabled();
      expect(starOf('qwen-local', 'set')).toHaveAttribute(
        'title',
        'com_ui_tars_models_default_blocked_disabled',
      );
      expect(starOf('gpt-5.4', 'set')).toBeDisabled();
      expect(starOf('gpt-5.4', 'set')).toHaveAttribute(
        'title',
        'com_ui_tars_models_default_blocked_assigned',
      );
    });

    it('locks assign on the default, saying why', () => {
      mockQuery.data = withDefault('p-1');
      render(<ModelProfileManager />);
      expect(
        within(rowOf('gpt-5.4')).getByTitle('com_ui_tars_models_default_assign_blocked'),
      ).toBeDisabled();
      expect(within(rowOf('qwen-local')).getByTitle('com_ui_tars_models_assign')).toBeEnabled();
    });

    it('brings the default to the top when sorted by it', async () => {
      const user = userEvent.setup();
      mockQuery.data = withDefault('p-2');
      render(<ModelProfileManager />);
      expect(within(bodyRows()[0]).getByText('gpt-5.4')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'com_ui_tars_models_default' }));
      expect(within(bodyRows()[0]).getByText('qwen-local')).toBeInTheDocument();
    });

    describe('while it cannot be used', () => {
      const notice = 'com_ui_tars_models_default_unavailable:gpt-5.4';

      beforeEach(() => {
        mockQuery.data = withDefault('p-1');
        mockChatModels.data = { models: ['claude-sonnet-4-6'] };
      });

      it('warns that new chats use another model, checking anew on each visit', () => {
        render(<ModelProfileManager />);
        expect(screen.getByRole('status')).toHaveTextContent(notice);
        expect(mockCheckModels).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['the chat lists it, whatever the case', { data: { models: ['GPT-5.4'] } }],
        ['the list is unrestricted', { data: { models: null } }],
        ['the list is being read again', { isFetching: true }],
        ['the list failed to load', { data: undefined }],
      ])('says nothing when %s', (_name, change) => {
        Object.assign(mockChatModels, change);
        render(<ModelProfileManager />);
        expect(screen.queryByText(notice)).not.toBeInTheDocument();
      });

      it('says nothing about other models, or while no default is set', () => {
        mockQuery.data = profiles;
        render(<ModelProfileManager />);
        expect(screen.queryByText(/default_unavailable/)).not.toBeInTheDocument();
      });
    });
  });
});
