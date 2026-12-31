import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TSkillFile, TSkillFileContentResponse } from 'librechat-data-provider';
import { useFileGuard } from '../draft';
import File from '../File';

type UploadOptions = {
  onSuccess: (saved: Partial<TSkillFile>) => void;
  onError: (error: unknown) => void;
};

const mockUpload = jest.fn();
const mockRemove = jest.fn();
let mockFailure: unknown = null;
let mockFile: Partial<TSkillFileContentResponse>;

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(',')}` : key,
}));
jest.mock('~/data-provider', () => ({
  useGetSkillFileContentQuery: () => ({ data: mockFile, isLoading: false, isError: false }),
  useUploadSkillFileMutation: () => ({
    isLoading: false,
    mutate: (variables: unknown, options: UploadOptions) => {
      mockUpload(variables);
      if (mockFailure != null) {
        options.onError(mockFailure);
        return;
      }
      options.onSuccess({ file_id: 'f2', filename: 'run.py', mimeType: 'text/x-python' });
    },
  }),
  useDeleteSkillFileMutation: (options: {
    onSuccess: (response: unknown, variables: { relativePath: string }) => void;
  }) => ({
    mutate: (variables: { relativePath: string }) => {
      mockRemove(variables);
      options.onSuccess({}, variables);
    },
  }),
}));
jest.mock('../Preview', () => ({ __esModule: true, default: () => null }));

const onBack = jest.fn();
const onRemoved = jest.fn();

function Harness({ canEdit }: { canEdit: boolean }) {
  const guard = useFileGuard();
  return (
    <File
      skillId="s1"
      path="scripts/run.py"
      canEdit={canEdit}
      guard={guard}
      onBack={() => guard.leave(onBack)}
      onRemoved={onRemoved}
    />
  );
}

function mount(canEdit = true) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

const edit = () => userEvent.click(screen.getByRole('button', { name: 'com_ui_edit' }));
const field = () => screen.getByRole('textbox', { name: 'com_ui_edit run.py' });

describe('File', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFailure = null;
    mockFile = {
      fileId: 'f1',
      filename: 'run.py',
      relativePath: 'scripts/run.py',
      mimeType: 'text/x-python',
      isBinary: false,
      content: 'print(1)',
    };
  });

  it('edits in place and saves over the revision it opened', async () => {
    mount();
    await edit();
    expect(field()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'com_ui_skill_file_save' })).toBeDisabled();
    fireEvent.change(field(), { target: { value: 'print(2)' } });
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_skill_file_save' }));
    const { skillId, formData } = mockUpload.mock.calls[0][0];
    expect(skillId).toBe('s1');
    expect(formData.get('relativePath')).toBe('scripts/run.py');
    expect(formData.get('expectedFileId')).toBe('f1');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('keeps one draft between the page and the expanded window', async () => {
    mount();
    await edit();
    fireEvent.change(field(), { target: { value: 'print(2)' } });
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_expand_editor' }));
    const expanded = await screen.findByRole('dialog', { name: 'run.py' });
    expect(within(expanded).getByRole('textbox')).toHaveValue('print(2)');
    fireEvent.change(within(expanded).getByRole('textbox'), { target: { value: 'print(3)' } });
    await userEvent.click(within(expanded).getByRole('button', { name: 'com_ui_collapse' }));
    expect(screen.queryByRole('dialog', { name: 'run.py' })).not.toBeInTheDocument();
    expect(field()).toHaveValue('print(3)');
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('asks before unsaved edits are dropped, and goes at once when there are none', async () => {
    mount();
    await edit();
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_skill_back_to_instructions' }),
    );
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.change(field(), { target: { value: 'print(2)' } });
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_skill_back_to_instructions' }),
    );
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.getByText('com_ui_skill_file_leave_desc')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_agents_editor_leave_keep' }));
    expect(field()).toHaveValue('print(2)');
    await userEvent.click(
      screen.getByRole('button', { name: 'com_ui_skill_back_to_instructions' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'com_agents_editor_leave_save' }));
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('keeps the draft and says why when the file changed meanwhile', async () => {
    mockFailure = { response: { status: 409 } };
    mount();
    await edit();
    fireEvent.change(field(), { target: { value: 'print(2)' } });
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_skill_file_save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_skill_file_conflict');
    expect(field()).toHaveValue('print(2)');
    expect(screen.getByRole('button', { name: 'com_ui_skill_file_save' })).toBeDisabled();
  });

  it('deletes only after confirming', async () => {
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_skill_file_delete:run.py' }));
    expect(mockRemove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(mockRemove).toHaveBeenCalledWith({ skillId: 's1', relativePath: 'scripts/run.py' });
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it('can be expanded but not changed without edit access', () => {
    mount(false);
    expect(screen.getByRole('button', { name: 'com_ui_expand' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'com_ui_edit' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'com_ui_skill_file_delete:run.py' }),
    ).not.toBeInTheDocument();
  });
});
