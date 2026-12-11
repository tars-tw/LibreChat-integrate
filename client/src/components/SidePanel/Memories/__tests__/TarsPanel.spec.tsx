import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { Permissions } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TTarsMemory } from 'librechat-data-provider';
import TarsMemoryPanel from '../Tars/Panel';

const mockMutatePreference = jest.fn();
const mockRefetch = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockShowToast = jest.fn();
const mockMutateAutoUpdate = jest.fn();
const mockCreate = jest.fn();
const mockClear = jest.fn();
const mockGetConversation = jest.fn();
const mockNavigate = jest.fn();
let mockDisabled = false;
let mockRole = 'USER';
let mockRefreshMs = 30000;
type QueryOptions = {
  refetchOnWindowFocus: boolean;
  refetchInterval: (data: unknown, query: { state: { status: string } }) => number | false;
};
let mockLastOptions: QueryOptions;
let mockQuery: { data?: TTarsMemory[]; isLoading: boolean; isError: boolean };
let mockPersonalization: { memories?: boolean; memoryAutoUpdate?: boolean } | undefined;
let mockAccess = true;
let mockDenied = new Set<string>();
let mockCreateLoading = false;

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getConversationById: (id: string) => mockGetConversation(id),
    },
  };
});

jest.mock('../AdminSettings', () => ({
  __esModule: true,
  default: ({ trigger }: { trigger: React.ReactNode }) => (
    <div data-testid="admin-settings">{trigger}</div>
  ),
}));

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks', () => ({
  useScrollFade: () => ({ attach: jest.fn(), hasMore: false }),
  useLocalize: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useAuthContext: () => ({ user: { role: mockRole } }),
  useHasAccess: ({ permission }: { permission: string }) =>
    mockAccess && !mockDenied.has(permission),
}));

jest.mock('~/data-provider', () => ({
  useGetUserQuery: () => ({ data: { personalization: mockPersonalization } }),
  useGetStartupConfig: () => ({ data: { tarsMemoryRefreshMs: mockRefreshMs } }),
  useTarsMemoriesQuery: (options: QueryOptions) => {
    mockLastOptions = options;
    const { data, ...rest } = mockQuery;
    return {
      ...rest,
      data: data && { memories: data, disabled: mockDisabled },
      refetch: mockRefetch,
      isFetching: false,
    };
  },
  useClearTarsMemoriesMutation: () => ({ mutate: mockClear, isLoading: false }),
  useUpdateMemoryPreferencesMutation: () => ({ mutateAsync: mockMutatePreference }),
  useUpdateTarsMemoryPreferencesMutation: () => ({ mutateAsync: mockMutateAutoUpdate }),
  useCreateTarsMemoryMutation: () => ({ mutate: mockCreate, isLoading: mockCreateLoading }),
  useUpdateTarsMemoryMutation: () => ({ mutate: mockUpdate, isLoading: false }),
  useDeleteTarsMemoryMutation: () => ({ mutate: mockDelete, isLoading: false }),
  useUpdateMemoryPermissionsMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const record = (overrides: Partial<TTarsMemory>): TTarsMemory => ({
  id: '1',
  conversation_id: null,
  memory_type: 'semantic',
  content: '',
  items: null,
  category: null,
  reason: null,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  ...overrides,
});

const profile = record({
  id: '10',
  memory_type: 'profile',
  content: '- 偏好繁體中文\n- 回答要簡潔',
  items: ['偏好繁體中文', '回答要簡潔'],
});
const semantic = record({
  id: '20',
  conversation_id: 'c-1',
  content: '常查詢品質異常流程',
  category: 'requirement',
  reason: '之後可優先整理檢核重點',
});

describe('TarsMemoryPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccess = true;
    mockDenied = new Set();
    mockCreateLoading = false;
    mockDisabled = false;
    mockRole = 'USER';
    mockRefreshMs = 30000;
    mockPersonalization = undefined;
    mockQuery = { data: [semantic, profile], isLoading: false, isError: false };
  });

  it('lists each preference and highlight as its own row, preferences first', () => {
    render(<TarsMemoryPanel />);
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('偏好繁體中文');
    expect(rows[1]).toContain('回答要簡潔');
    expect(rows[2]).toContain('常查詢品質異常流程');
    expect(screen.getByText('com_ui_tars_memory_category_requirement')).toBeInTheDocument();
  });

  it('offers the type filter only when both kinds exist', () => {
    const { rerender } = render(<TarsMemoryPanel />);
    expect(screen.getByTestId('tars-memory-type-filter')).toBeInTheDocument();
    mockQuery = { data: [profile], isLoading: false, isError: false };
    rerender(<TarsMemoryPanel />);
    expect(screen.queryByTestId('tars-memory-type-filter')).toBeNull();
  });

  const chooseMode = async (name: string) => {
    fireEvent.click(screen.getByTestId('tars-memory-mode'));
    fireEvent.click(await screen.findByRole('option', { name }));
  };

  it('shows one mode from the two stored preferences', () => {
    const { rerender } = render(<TarsMemoryPanel />);
    const mode = () => screen.getByTestId('tars-memory-mode');
    expect(mode()).toHaveTextContent('com_ui_tars_memory_mode_auto');
    expect(screen.getByText('com_ui_tars_memory_intro')).toBeInTheDocument();

    mockPersonalization = { memoryAutoUpdate: false };
    rerender(<TarsMemoryPanel />);
    expect(mode()).toHaveTextContent('com_ui_tars_memory_mode_manual');
    expect(screen.getByText('com_ui_tars_memory_intro_manual')).toBeInTheDocument();

    mockPersonalization = { memories: false, memoryAutoUpdate: false };
    rerender(<TarsMemoryPanel />);
    expect(mode()).toHaveTextContent('com_ui_tars_memory_mode_off');
    expect(screen.getByText('com_ui_tars_memory_intro_off')).toBeInTheDocument();
  });

  it('going manual changes only the upkeep preference', async () => {
    render(<TarsMemoryPanel />);
    await chooseMode('com_ui_tars_memory_mode_manual');
    await waitFor(() => expect(mockMutateAutoUpdate).toHaveBeenCalledWith(false));
    expect(mockMutatePreference).not.toHaveBeenCalled();
  });

  it('turning off keeps the upkeep preference for when memory returns', async () => {
    render(<TarsMemoryPanel />);
    await chooseMode('com_ui_tars_memory_mode_off');
    await waitFor(() => expect(mockMutatePreference).toHaveBeenCalledWith({ memories: false }));
    expect(mockMutateAutoUpdate).not.toHaveBeenCalled();
  });

  it('coming back from off sets upkeep before memory', async () => {
    mockPersonalization = { memories: false };
    const order: string[] = [];
    mockMutateAutoUpdate.mockImplementationOnce(async () => order.push('upkeep'));
    mockMutatePreference.mockImplementationOnce(async () => order.push('memories'));
    render(<TarsMemoryPanel />);
    await chooseMode('com_ui_tars_memory_mode_manual');
    await waitFor(() => expect(order).toEqual(['upkeep', 'memories']));
  });

  it('reports a failed change and returns to the stored mode', async () => {
    mockMutateAutoUpdate.mockRejectedValueOnce(new Error('down'));
    render(<TarsMemoryPanel />);
    await chooseMode('com_ui_tars_memory_mode_manual');
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_error_updating_preferences',
        status: 'error',
      }),
    );
    expect(screen.getByTestId('tars-memory-mode')).toHaveTextContent(
      'com_ui_tars_memory_mode_auto',
    );
  });

  it('explains an empty list by mode', () => {
    mockQuery = { data: [], isLoading: false, isError: false };
    mockPersonalization = { memoryAutoUpdate: false };
    const { rerender } = render(<TarsMemoryPanel />);
    expect(screen.getByText('com_ui_tars_memory_empty_manual')).toBeInTheDocument();
    mockPersonalization = { memories: false };
    rerender(<TarsMemoryPanel />);
    expect(screen.getByText('com_ui_tars_memory_empty_off')).toBeInTheDocument();
  });

  it('warns about AI rewrites only while the AI maintains memory', async () => {
    mockPersonalization = { memoryAutoUpdate: false };
    mockQuery = { data: [profile], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_edit_memory' })[0]);
    expect(
      await screen.findByText('com_ui_tars_memory_edit_notice_profile_manual'),
    ).toBeInTheDocument();
  });

  const openEditor = async (buttonName = 'com_ui_tars_memory_profile_title') => {
    fireEvent.click(screen.getByRole('button', { name: buttonName }));
    return screen.findByRole('textbox', { name: 'com_ui_tars_memory_profile_new' });
  };

  it('turns each line typed into its own item and appends them on save', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    expect(screen.getByText('com_ui_tars_memory_profile_notice_auto')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '回答時先列出依據文件' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field).toHaveValue('');
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*依據文件/ }),
    ).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '甲\n乙' } });
    fireEvent.change(field, { target: { value: '丙' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(mockCreate).toHaveBeenCalledWith('回答時先列出依據文件\n甲\n乙\n丙', expect.any(Object));
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('never commits a line while an IME is composing', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '偏好' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(field).toHaveValue('偏好');
  });

  it('pulls the newest item back into an empty field with Backspace', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '甲' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.keyDown(field, { key: 'Backspace' });
    expect(field).toHaveValue('甲');
  });

  it('marks a line the profile already holds and saves nothing for it', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '偏好繁體中文' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByText('com_ui_tars_memory_profile_exists')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(screen.getByText('com_ui_tars_memory_profile_error_exists')).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('rewrites the profile when an existing item is edited or removed', async () => {
    render(<TarsMemoryPanel />);
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    );
    const editor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(editor, { target: { value: '回答要精簡' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(screen.getByText('com_ui_tars_memory_profile_editing')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_remove_item:.*繁體中文/ }),
    );
    expect(screen.getByText('com_ui_tars_memory_profile_removing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).toHaveBeenCalledWith(
      { id: '10', content: '回答要精簡' },
      expect.any(Object),
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('deletes the profile once every item is removed', async () => {
    render(<TarsMemoryPanel />);
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    for (const name of [/remove_item:.*繁體中文/, /remove_item:.*簡潔/]) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockDelete).toHaveBeenCalledWith('10', expect.any(Object));
  });

  it('lists existing items read-only with an add title without the right to change them', async () => {
    mockDenied = new Set([Permissions.UPDATE]);
    render(<TarsMemoryPanel />);
    const field = await openEditor('com_ui_tars_memory_profile_add_title');
    expect(
      screen.getByRole('heading', { name: 'com_ui_tars_memory_profile_add_title' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    expect(screen.getByText('回答要簡潔', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove_item/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /edit_item/ })).toBeNull();
    expect(field).toBeInTheDocument();
  });

  it('blocks saving and offers reload when the profile changes in the background', async () => {
    const { rerender } = render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '保留的新項目' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.change(field, { target: { value: '尚在輸入框' } });

    mockQuery = {
      data: [semantic, { ...profile, id: '11', items: ['偏好繁體中文', 'AI 新增項目'] }],
      isLoading: false,
      isError: false,
    };
    rerender(<TarsMemoryPanel />);

    expect(screen.getByText('com_ui_tars_memory_profile_stale')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_profile_reload' }));
    expect(screen.queryByText('com_ui_tars_memory_profile_stale')).toBeNull();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeEnabled();
    expect(field).toHaveValue('尚在輸入框');
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*保留的新項目/ }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*AI 新增項目/ }),
    ).toBeInTheDocument();
  });

  it('blocks saving when the stored profile disappears while editing', async () => {
    const { rerender } = render(<TarsMemoryPanel />);
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_remove_item:.*繁體中文/ }),
    );

    mockQuery = { data: [], isLoading: false, isError: false };
    rerender(<TarsMemoryPanel />);

    expect(screen.getByText('com_ui_tars_memory_profile_stale_changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('clears an active search filter and warns about dropped held edits on stale reload', async () => {
    const { rerender } = render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '保留新項目' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    const search = screen.getByLabelText('com_ui_tars_memory_profile_search');
    fireEvent.change(search, { target: { value: '簡潔' } });
    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_remove_item:.*簡潔/ }),
    );

    mockQuery = {
      data: [{ ...profile, id: '12', items: ['偏好繁體中文'] }],
      isLoading: false,
      isError: false,
    };
    rerender(<TarsMemoryPanel />);

    expect(screen.getByText('com_ui_tars_memory_profile_stale_changes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_profile_reload' }));

    expect(screen.queryByLabelText('com_ui_tars_memory_profile_search')).toBeNull();
    expect(screen.queryByText(/^com_ui_tars_memory_profile_no_match/)).toBeNull();
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*偏好繁體中文/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*保留新項目/ }),
    ).toBeInTheDocument();

    mockQuery = {
      data: [{ ...profile, id: '13', items: [] }],
      isLoading: false,
      isError: false,
    };
    rerender(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_profile_reload' }));
    expect(screen.getByText('com_ui_tars_memory_profile_held_empty')).toBeInTheDocument();
    expect(screen.queryByText(/^com_ui_tars_memory_profile_no_match/)).toBeNull();
  });

  it('adopts the loaded profile when opened before the initial fetch settles', async () => {
    mockQuery = { data: undefined, isLoading: true, isError: false };
    const { rerender } = render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '先輸入的項目' } });

    mockQuery = { data: [profile], isLoading: false, isError: false };
    rerender(<TarsMemoryPanel />);

    expect(screen.queryByText('com_ui_tars_memory_profile_stale')).toBeNull();
    expect(field).toHaveValue('先輸入的項目');
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    ).toBeInTheDocument();
  });

  it('outlines an over-long held edit in red, keeps the empty input valid, and reopens held on save', async () => {
    const tooLong = '長'.repeat(201);
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    const toggle = screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ });
    fireEvent.click(toggle);

    const search = screen.getByLabelText('com_ui_tars_memory_profile_search');
    fireEvent.change(search, { target: { value: '簡潔' } });
    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    );
    const editor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(editor, { target: { value: tooLong } });
    fireEvent.keyDown(editor, { key: 'Enter' });

    const editedButton = screen.getByRole('button', {
      name: new RegExp(`^com_ui_tars_memory_profile_edit_item:.*${tooLong}`),
    });
    expect(editedButton.closest('li')).toHaveClass('border-border-destructive');

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_error_length:.*"count":1/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_tars_memory_profile_search')).toHaveValue('');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('auto-expands existing items when an over-limit profile rejects a new addition', async () => {
    const overItems = Array.from({ length: 32 }, (_, i) => `item ${i}`);
    mockQuery = {
      data: [{ ...profile, items: overItems, content: overItems.map((i) => `- ${i}`).join('\n') }],
      isLoading: false,
      isError: false,
    };
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: 'one more' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(
      screen.getByText(/^com_ui_tars_memory_error_profile_held:.*"held":32/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_tars_memory_profile_search')).toBeInTheDocument();
  });

  it('does not outline a grandfathered existing long line or a duplicate long line in red', async () => {
    const grandfathered = '舊'.repeat(205);
    const freshLong = '新'.repeat(205);
    mockQuery = {
      data: [{ ...profile, items: [grandfathered], content: `- ${grandfathered}` }],
      isLoading: false,
      isError: false,
    };
    render(<TarsMemoryPanel />);
    const field = await openEditor();

    fireEvent.change(field, { target: { value: grandfathered } });
    fireEvent.keyDown(field, { key: 'Enter' });
    const existingRow = screen
      .getByRole('button', {
        name: new RegExp(`^com_ui_tars_memory_profile_edit_item:.*${grandfathered}`),
      })
      .closest('li');
    expect(existingRow).not.toHaveClass('border-border-destructive');
    expect(screen.getByText('com_ui_tars_memory_profile_exists')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: freshLong } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.change(field, { target: { value: freshLong } });
    fireEvent.keyDown(field, { key: 'Enter' });

    const freshRows = screen
      .getAllByRole('button', {
        name: new RegExp(`^com_ui_tars_memory_profile_edit_item:.*${freshLong}`),
      })
      .map((button) => button.closest('li'));
    expect(freshRows).toHaveLength(2);
    expect(freshRows[0]).not.toHaveClass('border-border-destructive');
    expect(freshRows[1]).toHaveClass('border-border-destructive');
    expect(screen.getByText('com_ui_tars_memory_profile_repeat')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_error_length:.*"count":1/),
    ).toBeInTheDocument();
  });

  it('preserves position when splitting an earlier added item inline', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '第一項' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.change(field, { target: { value: '第二項' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*第一項/ }),
    );
    const editor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(editor, { target: { value: '第一之一\n第一之二' } });
    fireEvent.keyDown(editor, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledWith('第一之一\n第一之二\n第二項', expect.any(Object));
  });

  it('closes on save success and ignores a stale success after reopen', async () => {
    let firstSuccess: (() => void) | undefined;
    mockCreate.mockImplementationOnce((_content, { onSuccess }) => {
      firstSuccess = onSuccess;
    });
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '甲' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const reopenedField = await openEditor();
    expect(reopenedField).toHaveValue('');

    firstSuccess?.();
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'com_ui_saved', status: 'success' });
    expect(
      screen.getByRole('textbox', { name: 'com_ui_tars_memory_profile_new' }),
    ).toBeInTheDocument();

    mockCreate.mockImplementationOnce((_content, { onSuccess }) => onSuccess());
    fireEvent.change(reopenedField, { target: { value: '乙' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'com_ui_tars_memory_profile_new' })).toBeNull(),
    );
  });

  it('shows a mapped toast and keeps the draft when saving fails', async () => {
    mockCreate.mockImplementationOnce((_content, { onError }) =>
      onError({ response: { status: 504 } }),
    );
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '保留內容' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_memory_error_timeout',
      status: 'error',
    });
    expect(field).toHaveValue('保留內容');
  });

  it('pauses refreshes while the profile editor is open and cancels only inline edit on Escape', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    expect(nextRefresh()).toBe(false);
    expect(mockLastOptions.refetchOnWindowFocus).toBe(false);

    fireEvent.change(field, { target: { value: '原字' } });
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    expect(field).toHaveValue('原字');

    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*原字/ }),
    );
    const editor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(editor, { target: { value: '改壞' } });
    fireEvent.keyDown(editor, { key: 'Escape' });

    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*原字/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('textbox', { name: 'com_ui_tars_memory_profile_new' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*原字/ }),
    );
    const blurredEditor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(blurredEditor, { target: { value: '失去焦點送出' } });
    fireEvent.blur(blurredEditor);
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*失去焦點送出/ }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(nextRefresh()).toBe(30000));
  });

  it('ignores Escape during IME composition in the main input', async () => {
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '組字中' } });
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(field, { key: 'Escape', keyCode: 229 });
    expect(screen.getByRole('textbox', { name: 'com_ui_tars_memory_profile_new' })).toHaveValue(
      '組字中',
    );
  });

  it('keeps caret position on refocus, exits inline edit on undo or lost permission, and keeps Shift+Enter open', async () => {
    const { rerender } = render(<TarsMemoryPanel />);
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    );
    const editor = screen.getByRole('textbox', {
      name: 'com_ui_tars_memory_content',
    }) as HTMLTextAreaElement;
    expect(editor.selectionStart).toBe('回答要簡潔'.length);
    editor.setSelectionRange(1, 1);
    fireEvent.focus(editor);
    expect(editor.selectionStart).toBe(1);

    fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true });
    expect(screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' })).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: '回答要精簡' } });
    fireEvent.keyDown(editor, { key: 'Enter' });

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要精簡/ }),
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' }), {
      target: { value: '暫改未送' },
    });
    const undo = screen.getByRole('button', {
      name: /^com_ui_tars_memory_profile_restore_item:.*回答要簡潔/,
    });
    const down = fireEvent.mouseDown(undo);
    expect(down).toBe(false);
    fireEvent.click(undo);
    expect(screen.queryByRole('textbox', { name: 'com_ui_tars_memory_content' })).toBeNull();
    expect(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    );
    mockDenied = new Set([Permissions.UPDATE]);
    rerender(<TarsMemoryPanel />);
    expect(screen.queryByRole('textbox', { name: 'com_ui_tars_memory_content' })).toBeNull();
    expect(screen.getByText('回答要簡潔', { selector: 'span' })).toBeInTheDocument();
  });

  it('discards staged existing-item changes when UPDATE access is revoked mid-session', async () => {
    const { rerender } = render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: '保留的新項目' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_remove_item:.*繁體中文/ }),
    );
    expect(screen.getByText('com_ui_tars_memory_profile_removing')).toBeInTheDocument();

    mockDenied = new Set([Permissions.UPDATE]);
    rerender(<TarsMemoryPanel />);
    expect(screen.queryByText('com_ui_tars_memory_profile_removing')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledWith('保留的新項目', expect.any(Object));
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('shows a character counter for uncommitted input near or over the limit', async () => {
    const tooLong = '長'.repeat(201);
    render(<TarsMemoryPanel />);
    const field = await openEditor();

    fireEvent.change(field, { target: { value: '字'.repeat(180) } });
    expect(screen.getByText(/^com_ui_tars_memory_profile_length:.*"count":180/)).not.toHaveClass(
      'text-text-destructive',
    );

    fireEvent.change(field, { target: { value: tooLong } });
    expect(screen.getByText(/^com_ui_tars_memory_profile_length:.*"count":201/)).toHaveClass(
      'text-text-destructive',
    );
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_length:.*"count":201/),
    ).toBeInTheDocument();
  });

  it('highlights search matches, splits edits, undoes changes, and handles empty or bullet-only input', async () => {
    const nearLimit = '字'.repeat(180);
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    const addButton = screen.getByRole('button', { name: 'com_ui_add' });

    fireEvent.change(field, { target: { value: '- ' } });
    expect(addButton).toBeDisabled();

    fireEvent.change(field, { target: { value: nearLimit } });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_length:.*"count":180/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`^com_ui_tars_memory_profile_remove_item:.*${nearLimit}`),
      }),
    );
    expect(screen.queryByText(/^com_ui_tars_memory_profile_length:/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_memory_profile_held/ }));
    const search = screen.getByLabelText('com_ui_tars_memory_profile_search');
    fireEvent.change(search, { target: { value: '簡潔' } });
    expect(screen.getByText('簡潔', { selector: 'mark' })).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_edit_item:.*回答要簡潔/ }),
    );
    const editor = screen.getByRole('textbox', { name: 'com_ui_tars_memory_content' });
    fireEvent.change(editor, { target: { value: '分段一\n分段二' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_editing_split:.*"count":2/),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /^com_ui_tars_memory_profile_restore_item:.*回答要簡潔/ }),
    );
    expect(screen.queryByText(/^com_ui_tars_memory_profile_editing_split:/)).toBeNull();
  });

  it('hides existing items with no profile, uses manual notice, and disables Save while saving', async () => {
    mockPersonalization = { memoryAutoUpdate: false };
    mockQuery = { data: [], isLoading: false, isError: false };
    mockCreateLoading = true;
    render(<TarsMemoryPanel />);
    await openEditor();

    expect(screen.getByText('com_ui_tars_memory_profile_notice')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /com_ui_tars_memory_profile_held/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('refuses a save past the profile limit and opens the existing items', async () => {
    const items = Array.from({ length: 30 }, (_, i) => `item ${i}`);
    mockQuery = {
      data: [{ ...profile, items, content: items.map((item) => `- ${item}`).join('\n') }],
      isLoading: false,
      isError: false,
    };
    render(<TarsMemoryPanel />);
    const field = await openEditor();
    fireEvent.change(field, { target: { value: 'one more' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(
      screen.getByText(/^com_ui_tars_memory_profile_error_items:.*"over":1/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_tars_memory_profile_search')).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('offers adding in manual upkeep, where nothing else fills memory', () => {
    mockPersonalization = { memoryAutoUpdate: false };
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(
      screen.getByRole('button', { name: 'com_ui_tars_memory_profile_title' }),
    ).toBeInTheDocument();
  });

  it('leaves search out while there is nothing to narrow', () => {
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(screen.queryByLabelText('com_ui_memories_filter')).toBeNull();
  });

  it('explains itself and offers nothing when an administrator turned memory off', () => {
    mockDisabled = true;
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(screen.getByText('com_ui_tars_memory_disabled_title')).toBeInTheDocument();
    expect(screen.queryByTestId('tars-memory-mode')).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_tars_memory_profile_title' })).toBeNull();
  });

  it('clears everything after confirming', async () => {
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_clear' }));
    await screen.findByText('com_ui_tars_memory_clear_confirm');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockClear).toHaveBeenCalled();
  });

  it('does not offer clearing with nothing to clear', () => {
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(screen.queryByRole('button', { name: 'com_ui_tars_memory_clear' })).toBeNull();
  });

  it('opens a highlight source only for records that have one', () => {
    render(<TarsMemoryPanel />);
    expect(screen.getAllByRole('button', { name: 'com_ui_tars_memory_source' })).toHaveLength(1);
  });

  it('opens the source conversation when it exists', async () => {
    mockGetConversation.mockResolvedValue({});
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_source' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/c/c-1'));
  });

  it('says so when the source conversation is gone', async () => {
    mockGetConversation.mockRejectedValue(new Error('gone'));
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tars_memory_source' }));
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_memory_source_missing',
        status: 'warning',
      }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  const nextRefresh = (status = 'success') =>
    mockLastOptions.refetchInterval(undefined, { state: { status } });

  it('re-reads the list on the configured interval', () => {
    render(<TarsMemoryPanel />);
    expect(nextRefresh()).toBe(30000);
    expect(mockLastOptions.refetchOnWindowFocus).toBe(true);
  });

  it('does not poll when the interval is off', () => {
    mockRefreshMs = 0;
    render(<TarsMemoryPanel />);
    expect(nextRefresh()).toBe(false);
  });

  it('stops asking a failing store until the user retries', () => {
    render(<TarsMemoryPanel />);
    expect(nextRefresh('error')).toBe(false);
  });

  it('holds refreshes while a dialog is open, so edits are not lost', async () => {
    mockQuery = { data: [semantic], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_edit_memory' }));
    await screen.findByRole('textbox', { name: 'com_ui_tars_memory_content' });
    expect(nextRefresh()).toBe(false);
    expect(mockLastOptions.refetchOnWindowFocus).toBe(false);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(nextRefresh()).toBe(30000));
  });

  it('offers admin settings beside the add button, to admins only', () => {
    const { rerender } = render(<TarsMemoryPanel />);
    expect(screen.queryByTestId('admin-settings')).toBeNull();

    mockRole = 'ADMIN';
    rerender(<TarsMemoryPanel />);
    const admin = screen.getByTestId('admin-settings');
    expect(admin.parentElement).toContainElement(
      screen.getByRole('button', { name: 'com_ui_tars_memory_profile_title' }),
    );
  });

  it('keeps admin settings reachable when memory is turned off for everyone', () => {
    mockRole = 'ADMIN';
    mockDisabled = true;
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(screen.getByTestId('admin-settings')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_memory_intro')).toBeNull();
  });

  it('hides the switch and the edit actions from a role without them', () => {
    mockAccess = false;
    render(<TarsMemoryPanel />);
    expect(screen.queryByTestId('tars-memory-mode')).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_edit_memory' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_tars_memory_profile_title' })).toBeNull();
  });

  it('filters by content', () => {
    render(<TarsMemoryPanel />);
    fireEvent.change(screen.getByLabelText('com_ui_memories_filter'), {
      target: { value: '品質' },
    });
    expect(screen.getByText('常查詢品質異常流程')).toBeInTheDocument();
    expect(screen.queryByText('偏好繁體中文')).toBeNull();
  });

  it('explains the empty state', () => {
    mockQuery = { data: [], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    expect(screen.getByText('com_ui_tars_memory_empty_title')).toBeInTheDocument();
  });

  it('offers a retry when the list cannot load', () => {
    mockQuery = { data: undefined, isLoading: false, isError: true };
    render(<TarsMemoryPanel />);
    expect(screen.getByText('com_ui_tars_memory_error_load_title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('edits one preference and saves the whole profile', async () => {
    mockQuery = { data: [profile], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_edit_memory' })[1]);

    const field = await screen.findByRole('textbox', {
      name: 'com_ui_tars_memory_content',
    });
    expect(field).toHaveValue('回答要簡潔');
    expect(screen.getByText('com_ui_tars_memory_edit_notice_profile')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '回答要完整' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(mockUpdate).toHaveBeenCalledWith(
      { id: '10', content: '偏好繁體中文\n回答要完整' },
      expect.any(Object),
    );
  });

  it('refuses emptying one preference while others remain', async () => {
    mockQuery = { data: [profile], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_edit_memory' })[0]);
    const field = await screen.findByRole('textbox', {
      name: 'com_ui_tars_memory_content',
    });
    fireEvent.change(field, { target: { value: ' ' } });
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('lets a profile stored past the item limit be edited but not grown', async () => {
    const items = Array.from({ length: 35 }, (_, i) => `偏好 ${i}`);
    const overLimit = { ...profile, items, content: items.map((i) => `- ${i}`).join('\n') };
    mockQuery = { data: [overLimit], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_edit_memory' })[0]);
    const field = await screen.findByRole('textbox', {
      name: 'com_ui_tars_memory_content',
    });

    fireEvent.change(field, { target: { value: '偏好 0 改寫' } });
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeEnabled();

    fireEvent.change(field, { target: { value: '偏好 0\n新增一項' } });
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('deletes one preference by rewriting the rest of the profile', async () => {
    mockQuery = { data: [profile], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_delete_memory' })[0]);
    await screen.findByText('com_ui_tars_memory_delete_confirm');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockUpdate).toHaveBeenCalledWith(
      { id: '10', content: '回答要簡潔' },
      expect.any(Object),
    );
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('deletes the record with its last preference', async () => {
    const single = { ...profile, items: ['偏好繁體中文'], content: '- 偏好繁體中文' };
    mockQuery = { data: [single], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete_memory' }));
    await screen.findByText('com_ui_tars_memory_delete_confirm');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockDelete).toHaveBeenCalledWith('10', expect.any(Object));
  });

  it('shows the read-only metadata of a semantic record and refuses an empty save', async () => {
    mockQuery = { data: [semantic], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_edit_memory' }));

    const field = await screen.findByLabelText('com_ui_tars_memory_content');
    expect(screen.getByText('之後可優先整理檢核重點')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('tells the user when a record went stale during an edit', async () => {
    mockQuery = { data: [semantic], isLoading: false, isError: false };
    mockUpdate.mockImplementation((_vars, { onError }) => onError({ response: { status: 404 } }));
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_edit_memory' }));
    await screen.findByLabelText('com_ui_tars_memory_content');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_memory_error_stale',
      status: 'error',
    });
  });

  it('deletes after confirming', async () => {
    mockQuery = { data: [semantic], isLoading: false, isError: false };
    render(<TarsMemoryPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete_memory' }));
    expect(await screen.findByText('com_ui_tars_memory_delete_confirm')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockDelete).toHaveBeenCalledWith('20', expect.any(Object));
  });
});
