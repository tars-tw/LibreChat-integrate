import React from 'react';
import userEvent from '@testing-library/user-event';
import { PrincipalType } from 'librechat-data-provider';
import { act, render, screen } from '@testing-library/react';
import type { TPrincipal, TTarsPrincipalInfo, TTarsDownloadSetting } from 'librechat-data-provider';
import DownloadDialog, { DownloadChip, downloadSettingsOf } from '../Download';

type MutationOptions = {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
};

const mockSave = jest.fn();
const mockShowToast = jest.fn();
const options: { current?: MutationOptions } = {};

jest.mock('~/data-provider', () => ({
  useSaveTarsKnowledgeBaseDownloadPermissionsMutation: (opts: MutationOptions) => {
    options.current = opts;
    return { mutate: mockSave, isLoading: false };
  },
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
    'aria-labelledby': labelledBy,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    placeholder?: string;
    'aria-labelledby'?: string;
  }) => (
    <select
      value={value}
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

const mockDirectoryGroup = {
  type: PrincipalType.GROUP,
  id: 'mongo-g1',
  idOnTheSource: 'g1',
  name: 'HR',
} as TPrincipal;

/** Stands in for the directory combobox: one press adds the same group. */
jest.mock('~/components/Sharing/PeoplePicker/DirectoryPeoplePicker', () => ({
  __esModule: true,
  default: ({ onAddPeople }: { onAddPeople: (people: TPrincipal[]) => void }) => (
    <button type="button" data-testid="pick" onClick={() => onAddPeople([mockDirectoryGroup])} />
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string>) =>
    params?.[0] != null ? `${key} ${params[0]}` : key,
}));

const principal = (id: string, name: string, isActive = true): TTarsPrincipalInfo => ({
  principal_type: 'user',
  principal_id: id,
  name,
  email: null,
  is_active: isActive,
});

const setting = (
  target_type: TTarsDownloadSetting['target_type'],
  target_id: string,
  mode: TTarsDownloadSetting['mode'],
  principals: TTarsPrincipalInfo[] = [],
): TTarsDownloadSetting => ({
  target_type,
  target_id,
  mode,
  principals,
  updated_at: '2026-12-01T00:00:00Z',
  updated_by: null,
});

const modePicker = () => screen.getByRole('combobox', { name: 'com_ui_tars_kb_dl_mode' });
const saveButton = () => screen.getByRole('button', { name: 'com_ui_save' });

beforeEach(() => {
  jest.clearAllMocks();
  options.current = undefined;
});

describe('DownloadChip', () => {
  const settings = downloadSettingsOf([
    setting('knowledge_base', 'kb1', 'deny'),
    setting('file_system_association', 'fs1', 'all'),
    setting('document', 'd1', 'specific', [principal('u1', 'Amy'), principal('u2', 'Bob')]),
  ]);

  it('shows a row’s own setting, with who 指定 names', () => {
    render(<DownloadChip settings={settings} own={settings.documents.get('d1')} />);
    expect(screen.getByText('com_ui_tars_kb_dl_short_specific 2')).toBeInTheDocument();
    expect(screen.getByTitle('Amy、Bob')).toBeInTheDocument();
  });

  it('shows what a row follows: its group first, then the knowledge base', () => {
    const { rerender } = render(<DownloadChip settings={settings} groupId="fs1" />);
    expect(
      screen.getByText('com_ui_tars_kb_dl_from_group com_ui_tars_kb_dl_short_all'),
    ).toBeInTheDocument();

    rerender(<DownloadChip settings={settings} groupId="fs-unset" />);
    expect(
      screen.getByText('com_ui_tars_kb_dl_from_kb com_ui_tars_kb_dl_short_deny'),
    ).toBeInTheDocument();
  });

  it('falls back to the agent, and claims nothing before the settings are read', () => {
    const { rerender } = render(<DownloadChip settings={downloadSettingsOf([])} />);
    expect(screen.getByText('com_ui_tars_kb_dl_by_agent')).toBeInTheDocument();

    rerender(<DownloadChip settings={downloadSettingsOf(undefined)} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('DownloadDialog', () => {
  const renderDialog = (props: Partial<React.ComponentProps<typeof DownloadDialog>> = {}) => {
    const onClose = jest.fn();
    const onSaved = jest.fn();
    render(
      <DownloadDialog
        knowledgeBaseId="kb1"
        targetType="document"
        targetIds={['d1']}
        name="規章.pdf"
        current={null}
        onSaved={onSaved}
        onClose={onClose}
        {...props}
      />,
    );
    return { onClose, onSaved };
  };

  it('starts a row with no setting at 依文檔群組或知識庫設定 and saves only a change', async () => {
    renderDialog();

    expect(modePicker()).toHaveValue('inherit');
    expect(
      screen.getByRole('option', { name: 'com_ui_tars_kb_dl_inherit_document' }),
    ).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_dl_inherit_hint_document')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.selectOptions(modePicker(), 'deny');
    await userEvent.click(saveButton());

    expect(mockSave).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb1',
      data: { targetType: 'document', targetIds: ['d1'], mode: 'deny', principals: [] },
    });
  });

  it('asks for someone before saving 指定, and sends who was picked', async () => {
    renderDialog();

    await userEvent.selectOptions(modePicker(), 'specific');
    expect(screen.getByText('com_ui_tars_kb_dl_specific_empty')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    await userEvent.click(screen.getByTestId('pick'));
    expect(screen.getByText('HR')).toBeInTheDocument();
    await userEvent.click(saveButton());

    expect(mockSave.mock.calls[0][0].data.principals).toEqual([
      { principal_type: 'group', principal_id: 'g1' },
    ]);
  });

  it('preselects nothing for a selection, and closes once saved', async () => {
    const { onClose, onSaved } = renderDialog({
      targetType: 'file_system_association',
      targetIds: ['fs1', 'fs2'],
      current: undefined,
    });

    expect(modePicker()).toHaveValue('');
    expect(saveButton()).toBeDisabled();
    await userEvent.selectOptions(modePicker(), 'all');
    await userEvent.click(saveButton());
    expect(mockSave.mock.calls[0][0].data).toEqual({
      targetType: 'file_system_association',
      targetIds: ['fs1', 'fs2'],
      mode: 'all',
      principals: [],
    });

    act(() => options.current?.onSuccess?.());
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_kb_dl_saved',
      status: 'success',
    });
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps a disabled principal listed by name, so it can be taken off', async () => {
    renderDialog({
      current: setting('document', 'd1', 'specific', [principal('u9', '離職者', false)]),
    });

    expect(screen.getByText('離職者')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_mcp_disabled')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /com_ui_tars_mcp_unassign 離職者/ }));
    expect(screen.getByText('com_ui_tars_kb_dl_specific_empty')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('relays pwc_tars’s refusal', () => {
    renderDialog();
    act(() => options.current?.onError?.({ response: { data: { error: '沒有權限' } } }));
    expect(mockShowToast).toHaveBeenCalledWith({ message: '沒有權限', status: 'error' });
  });
});
