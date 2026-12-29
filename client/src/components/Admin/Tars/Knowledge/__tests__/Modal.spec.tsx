import React from 'react';
import userEvent from '@testing-library/user-event';
import { PrincipalType } from 'librechat-data-provider';
import { render, screen, waitFor } from '@testing-library/react';
import type {
  TPrincipal,
  TTarsKnowledgeBase,
  TTarsPrincipalInfo,
  TTarsDownloadSetting,
} from 'librechat-data-provider';
import KnowledgeModal from '../Modal';

const mockUpdate = jest.fn();
const mockUpload = jest.fn();
const mockSeed = jest.fn();
const mockSaveChat = jest.fn();
const mockSaveDownload = jest.fn();
const mockDownloadQuery: { data?: TTarsDownloadSetting[]; isError: boolean } = { isError: false };
const mockShowToast = jest.fn();
const mockChatQuery: { data?: TTarsPrincipalInfo[]; isError: boolean } = { isError: false };

/** Stable across renders, as React Query's data is; a fresh object would re-run the defaults. */
const mockModelOptions = {
  data: {
    llm: [{ id: 'gpt-5.4-mini', name: 'gpt-5.4-mini' }],
    embedding: [{ id: 'e1', name: 'Embed' }],
    rerank: [{ id: 'r1', name: 'Rerank' }],
  },
  isFetching: false,
};
const mockNoChatList = { data: undefined, isError: false };

jest.mock('~/data-provider', () => ({
  useTarsModelOptionsQuery: () => mockModelOptions,
  useUpdateTarsKnowledgeBaseMutation: () => ({ mutateAsync: mockUpdate, isLoading: false }),
  useUploadTarsKnowledgeBaseMutation: () => ({ mutateAsync: mockUpload, isLoading: false }),
  useUploadTarsSeedFileMutation: () => ({ mutateAsync: mockSeed, isLoading: false }),
  useSaveTarsKnowledgeBaseChatPermissionsMutation: () => ({
    mutateAsync: mockSaveChat,
    isLoading: false,
  }),
  useTarsKnowledgeBaseChatAssigneesQuery: (id: string | null) =>
    id == null ? mockNoChatList : mockChatQuery,
  useSaveTarsKnowledgeBaseDownloadPermissionsMutation: () => ({
    mutateAsync: mockSaveDownload,
    isLoading: false,
  }),
  useTarsKnowledgeBaseDownloadSettingsQuery: (id: string | null) =>
    id == null ? mockNoChatList : mockDownloadQuery,
}));

/** The real one is an Ariakit select; a native one keeps these tests about the dialog. */
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
  Dropdown: ({
    value,
    onChange,
    options: choices,
    placeholder,
    disabled,
    'aria-labelledby': labelledBy,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    placeholder?: string;
    disabled?: boolean;
    'aria-labelledby'?: string;
  }) => (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      aria-labelledby={labelledBy}
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  ),
}));

const mockDirectoryUser = {
  type: PrincipalType.USER,
  id: 'mongo-u2',
  idOnTheSource: 'u2',
  name: 'Bob',
} as TPrincipal;

/** Stands in for the directory combobox: one press adds the same person. */
jest.mock('~/components/Sharing/PeoplePicker/DirectoryPeoplePicker', () => ({
  __esModule: true,
  default: ({ onAddPeople }: { onAddPeople: (people: TPrincipal[]) => void }) => (
    <button type="button" data-testid="pick" onClick={() => onAddPeople([mockDirectoryUser])} />
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string>) =>
    params != null ? `${key} ${Object.values(params).join(' ')}` : key,
}));

const users = [
  { id: 'u1', username: 'amy', display_name: 'Amy' },
  { id: 'u2', username: 'bob', display_name: 'Bob' },
];
const groups = [
  { id: 'g1', name: 'HR' },
  { id: 'g2', name: 'Finance' },
];

const kb = (extra: Partial<TTarsKnowledgeBase> = {}): TTarsKnowledgeBase => ({
  id: 'kb1',
  name: '人資知識庫',
  description: null,
  max_retrieve_count: 20,
  allowed_user_ids: ['u1'],
  allowed_user_group_ids: ['g1'],
  ...extra,
});

const principal = (
  type: 'user' | 'group',
  id: string,
  name: string,
  isActive = true,
): TTarsPrincipalInfo => ({
  principal_type: type,
  principal_id: id,
  name,
  email: null,
  is_active: isActive,
});

const renderModal = (props: Partial<React.ComponentProps<typeof KnowledgeModal>> = {}) => {
  const onClose = jest.fn();
  render(
    <KnowledgeModal
      knowledgeBase={kb()}
      users={users}
      groups={groups}
      canManageAccess={true}
      onClose={onClose}
      {...props}
    />,
  );
  return { onClose };
};

const save = () => userEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));
const chatTab = () => screen.getByRole('tab', { name: /com_ui_tars_kb_chat_tab/ });
const downloadTab = () => screen.getByRole('tab', { name: /com_ui_tars_kb_download_tab/ });
const downloadMode = () => screen.getByRole('combobox', { name: 'com_ui_tars_kb_dl_mode' });

const setting = (
  mode: TTarsDownloadSetting['mode'],
  principals: TTarsPrincipalInfo[] = [],
): TTarsDownloadSetting => ({
  target_type: 'knowledge_base',
  target_id: 'kb1',
  mode,
  principals,
  updated_at: '2026-12-01T00:00:00Z',
  updated_by: null,
});

/**
 * Opens a picker by its label, toggles one option, and closes it with its own trigger. The
 * closed list stays mounted for a moment, so this waits until its options are gone.
 */
const pick = async (label: string, option: string) => {
  await userEvent.click(screen.getByLabelText(label));
  await userEvent.click(screen.getByRole('option', { name: option }));
  await userEvent.click(screen.getByLabelText(label));
  await waitFor(() =>
    expect(screen.queryByRole('option', { name: option, hidden: true })).not.toBeInTheDocument(),
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockChatQuery.data = [];
  mockChatQuery.isError = false;
  mockDownloadQuery.data = [];
  mockDownloadQuery.isError = false;
  mockUpdate.mockResolvedValue({});
  mockSaveChat.mockResolvedValue({});
  mockSaveDownload.mockResolvedValue({});
  mockUpload.mockResolvedValue({ knowledge_base_id: 'kb-new' });
  mockSeed.mockResolvedValue({ uploaded_files_info: [{}] });
});

describe('editing as an admin', () => {
  it('shows both lists as tabs, with their sizes', () => {
    mockChatQuery.data = [principal('user', 'u2', 'Bob')];
    renderModal();

    expect(screen.getByRole('tab', { name: /com_ui_tars_kb_manage_tab\s*2/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /com_ui_tars_kb_chat_tab\s*1/ })).toBeInTheDocument();
    expect(screen.getByText('Amy')).toBeInTheDocument();
  });

  it('saves the management list with the base and leaves an unchanged chat list alone', async () => {
    const { onClose } = renderModal();

    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockUpdate).toHaveBeenCalledWith({
      id: 'kb1',
      data: expect.objectContaining({ allowed_user_ids: ['u1'], allowed_user_group_ids: ['g1'] }),
    });
    expect(mockSaveChat).not.toHaveBeenCalled();
    expect(mockSaveDownload).not.toHaveBeenCalled();
  });

  it('saves a knowledge-base download setting of 指定, which needs someone on it', async () => {
    const { onClose } = renderModal();

    await userEvent.click(downloadTab());
    expect(downloadMode()).toHaveValue('inherit');
    await userEvent.selectOptions(downloadMode(), 'specific');
    expect(screen.getByText('com_ui_tars_kb_dl_specific_empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
    await userEvent.click(screen.getByTestId('pick'));
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveDownload).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb1',
      data: {
        targetType: 'knowledge_base',
        mode: 'specific',
        principals: [{ principal_type: 'user', principal_id: 'u2' }],
      },
    });
  });

  it('shows the stored setting and clears it back to 依 Agent 設定', async () => {
    mockDownloadQuery.data = [setting('deny')];
    const { onClose } = renderModal();

    expect(downloadTab()).toHaveTextContent('com_ui_tars_kb_dl_short_deny');
    await userEvent.click(downloadTab());
    expect(downloadMode()).toHaveValue('deny');
    expect(screen.getByRole('option', { name: 'com_ui_tars_kb_dl_by_agent' })).toHaveValue(
      'inherit',
    );
    await userEvent.selectOptions(downloadMode(), 'inherit');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveDownload).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb1',
      data: { targetType: 'knowledge_base', mode: 'inherit', principals: [] },
    });
  });

  it('names a disabled principal on the download list, so it can be taken off', async () => {
    mockDownloadQuery.data = [setting('specific', [principal('user', 'u-old', '離職者', false)])];
    renderModal();

    await userEvent.click(downloadTab());

    expect(screen.getByText('離職者')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_mcp_disabled')).toBeInTheDocument();
  });

  it('saves the base without the download setting when it could not be read', async () => {
    mockDownloadQuery.data = undefined;
    mockDownloadQuery.isError = true;
    const { onClose } = renderModal();

    await userEvent.click(downloadTab());
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_kb_dl_load_failed');
    expect(downloadMode()).toBeDisabled();
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveDownload).not.toHaveBeenCalled();
  });

  it('saves a changed chat list after the base', async () => {
    const { onClose } = renderModal();

    await userEvent.click(chatTab());
    await pick('com_ui_tars_kb_chat_users', 'Bob');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveChat).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb1',
      data: { principals: [{ principal_type: 'user', principal_id: 'u2' }] },
    });
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      mockSaveChat.mock.invocationCallOrder[0],
    );
  });

  it('adds whoever newly joins the management list to the chat list, and nobody else', async () => {
    mockChatQuery.data = [principal('user', 'u2', 'Bob')];
    renderModal();

    await pick('com_ui_tars_kb_manage_groups', 'Finance');
    await pick('com_ui_tars_kb_manage_users', 'Amy');
    expect(chatTab()).toHaveTextContent(/com_ui_tars_kb_chat_tab\s*2/);
    await save();

    await waitFor(() => expect(mockSaveChat).toHaveBeenCalled());
    expect(mockSaveChat.mock.calls[0][0].data.principals).toEqual([
      { principal_type: 'user', principal_id: 'u2' },
      { principal_type: 'group', principal_id: 'g2' },
    ]);
    expect(screen.queryByRole('button', { name: /com_ui_tars_kb_chat_copy_manage/ })).toBeNull();
  });

  it('keeps a synced manager taken off the chat list by hand off it', async () => {
    renderModal();

    await pick('com_ui_tars_kb_manage_users', 'Bob');
    await userEvent.click(chatTab());
    expect(screen.getByText('Bob')).toBeInTheDocument();
    await pick('com_ui_tars_kb_chat_users', 'Bob');
    await save();

    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(mockUpdate.mock.calls[0][0].data.allowed_user_ids).toEqual(['u1', 'u2']);
    expect(mockSaveChat).not.toHaveBeenCalled();
  });

  it('names a disabled assignee, so it can be taken off', async () => {
    mockChatQuery.data = [principal('group', 'g-old', '舊群組', false)];
    renderModal();

    await userEvent.click(chatTab());

    expect(screen.getByText('com_ui_tars_kb_disabled_principal 舊群組')).toBeInTheDocument();
  });

  it('keeps the dialog open with the edits when the chat list fails to save', async () => {
    mockSaveChat.mockRejectedValue({ response: { data: { error: '沒有權限' } } });
    const { onClose } = renderModal();

    await userEvent.click(chatTab());
    await pick('com_ui_tars_kb_chat_groups', 'Finance');
    await save();

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_tars_kb_chat_save_failed 沒有權限',
        status: 'error',
      }),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Finance')).toBeInTheDocument();
  });

  it('waits for the chat list before saving', async () => {
    mockChatQuery.data = undefined;
    renderModal();
    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
  });

  it('saves the base alone when the chat list could not be read', async () => {
    mockChatQuery.data = undefined;
    mockChatQuery.isError = true;
    const { onClose } = renderModal();

    await userEvent.click(chatTab());
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tars_kb_chat_load_failed');
    expect(screen.getByLabelText('com_ui_tars_kb_chat_users')).toBeDisabled();
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveChat).not.toHaveBeenCalled();
  });
});

describe('editing as a knowledge base manager', () => {
  it('shows the chat and download tabs and never sends the management list', async () => {
    const { onClose } = renderModal({ canManageAccess: false });

    expect(
      screen.queryByRole('tab', { name: /com_ui_tars_kb_manage_tab/ }),
    ).not.toBeInTheDocument();
    expect(chatTab()).toHaveAttribute('aria-selected', 'true');
    expect(downloadTab()).toBeInTheDocument();
    expect(screen.queryByLabelText('com_ui_tars_kb_manage_users')).not.toBeInTheDocument();
    await pick('com_ui_tars_kb_chat_groups', 'Finance');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockUpdate.mock.calls[0][0].data).not.toHaveProperty('allowed_user_ids');
    expect(mockSaveChat.mock.calls[0][0].data.principals).toEqual([
      { principal_type: 'group', principal_id: 'g2' },
    ]);
  });
});

describe('creating', () => {
  const fillName = () => userEvent.type(screen.getByLabelText(/com_ui_tars_kb_name/), '新知識庫');

  it('puts the managers picked for a new base on its chat list too', async () => {
    const { onClose } = renderModal({ knowledgeBase: null });

    await fillName();
    await pick('com_ui_tars_kb_manage_users', 'Bob');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveChat).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb-new',
      data: { principals: [{ principal_type: 'user', principal_id: 'u2' }] },
    });
  });

  it('saves the chat list for the id pwc_tars gives the new base', async () => {
    const { onClose } = renderModal({ knowledgeBase: null });

    await fillName();
    await userEvent.click(chatTab());
    await pick('com_ui_tars_kb_chat_users', 'Amy');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockSaveChat).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb-new',
      data: { principals: [{ principal_type: 'user', principal_id: 'u1' }] },
    });
  });

  it('skips the chat list and download setting when neither is set', async () => {
    const { onClose } = renderModal({ knowledgeBase: null });

    await fillName();
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveChat).not.toHaveBeenCalled();
    expect(mockSaveDownload).not.toHaveBeenCalled();
  });

  it('saves the download setting for the id pwc_tars gives the new base', async () => {
    const { onClose } = renderModal({ knowledgeBase: null });

    await fillName();
    await userEvent.click(downloadTab());
    await userEvent.selectOptions(downloadMode(), 'all');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockSaveDownload).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb-new',
      data: { targetType: 'knowledge_base', mode: 'all', principals: [] },
    });
  });

  it('closes with an error when the base was created but its chat list was not', async () => {
    mockSaveChat.mockRejectedValue(new Error('boom'));
    const { onClose } = renderModal({ knowledgeBase: null });

    await fillName();
    await userEvent.click(chatTab());
    await pick('com_ui_tars_kb_chat_users', 'Amy');
    await save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    expect(mockShowToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_tars_kb_saved' }),
    );
  });

  describe('with a seed file', () => {
    const seed = new File(['hello'], '規範.pdf', { type: 'application/pdf' });
    const pickSeed = () =>
      userEvent.upload(screen.getByLabelText('com_ui_tars_kb_seed_file'), seed);
    const messages = () => mockShowToast.mock.calls.map(([toast]) => toast.message);

    it('creates the base without it, then uploads it with the documents tab defaults', async () => {
      const { onClose } = renderModal({ knowledgeBase: null });

      await fillName();
      await userEvent.type(screen.getByLabelText('com_ui_tars_kb_tags'), '人資');
      await pickSeed();
      await save();

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect((mockUpload.mock.calls[0][0] as FormData).has('file')).toBe(false);
      const { knowledgeBaseId, data } = mockSeed.mock.calls[0][0] as {
        knowledgeBaseId: string;
        data: FormData;
      };
      expect(knowledgeBaseId).toBe('kb-new');
      expect((data.getAll('files') as File[]).map(({ name }) => name)).toEqual(['規範.pdf']);
      expect(data.get('processImages')).toBe('true');
      expect(data.get('tags')).toBe('人資');
      expect(JSON.parse(data.get('fileSettings') as string)).toEqual({
        '規範.pdf': { chunkSize: 300, overlap: 50 },
      });
      expect(messages()).toEqual(['com_ui_tars_kb_saved']);
    });

    it('will not create the base while an unsupported file is picked', async () => {
      renderModal({ knowledgeBase: null });
      const input = screen.getByLabelText('com_ui_tars_kb_seed_file');
      const zip = new File(['x'], 'data.zip', { type: 'application/zip' });

      await fillName();
      await userEvent.upload(input, zip, { applyAccept: false });
      expect(screen.getByRole('alert')).toHaveTextContent(
        'com_error_files_unsupported_type data.zip',
      );
      expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();

      await pickSeed();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeEnabled();
    });

    it('uploads nothing when none is picked', async () => {
      const { onClose } = renderModal({ knowledgeBase: null });

      await fillName();
      await save();

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(mockSeed).not.toHaveBeenCalled();
    });

    it('uploads nothing when the base could not be created', async () => {
      mockUpload.mockRejectedValue(new Error('boom'));
      const { onClose } = renderModal({ knowledgeBase: null });

      await fillName();
      await pickSeed();
      await save();

      await waitFor(() => expect(messages()).toEqual(['com_ui_tars_kb_save_failed']));
      expect(mockSeed).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
      [
        'the reason pwc_tars gave',
        () =>
          mockSeed.mockRejectedValue({ response: { status: 400, data: { error: '缺少模型' } } }),
        '缺少模型',
      ],
      [
        'no English fallback for a server error',
        () => mockSeed.mockRejectedValue({ response: { status: 500, data: { error: 'Failed' } } }),
        'com_ui_tars_admin_error',
      ],
      [
        'a type pwc_tars skipped',
        () => mockSeed.mockResolvedValue({ uploaded_files_info: [] }),
        'com_error_files_unsupported_type 規範.pdf',
      ],
    ])('says the base was saved without it, with %s', async (_case, fail, reason) => {
      fail();
      const { onClose } = renderModal({ knowledgeBase: null });

      await fillName();
      await pickSeed();
      await save();

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(messages()).toEqual([`com_ui_tars_kb_seed_file_failed ${reason}`]);
    });

    it('still uploads it when the chat list fails to save', async () => {
      mockSaveChat.mockRejectedValue(new Error('boom'));
      const { onClose } = renderModal({ knowledgeBase: null });

      await fillName();
      await pick('com_ui_tars_kb_manage_users', 'Bob');
      await pickSeed();
      await save();

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(mockSeed).toHaveBeenCalledTimes(1);
      expect(messages()).not.toContain('com_ui_tars_kb_saved');
    });
  });
});
