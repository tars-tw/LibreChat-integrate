import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { TSkillFile } from 'librechat-data-provider';
import type { FormEvent } from 'react';
import Create from '../Create';

const mockUpload = jest.fn();
let mockFailed = false;

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(',')}` : key,
}));
jest.mock('~/data-provider', () => ({
  useUploadSkillFileMutation: () => ({
    mutate: mockUpload,
    isLoading: false,
    isError: mockFailed,
    reset: jest.fn(),
  }),
}));

const stored = [{ relativePath: 'references/guide.md', file_id: 'f1' }] as TSkillFile[];

function mount() {
  const props = { onClose: jest.fn(), onCreated: jest.fn() };
  const outer = jest.fn((event: FormEvent) => event.preventDefault());
  /* The dialog opens from inside the skill's own form. */
  render(
    <form onSubmit={outer}>
      <Create skillId="s1" files={stored} {...props} />
    </form>,
  );
  return { ...props, outer };
}

const nameField = () => screen.getByRole('textbox', { name: /com_ui_skill_file_name/ });
const contentField = () => screen.getByLabelText('com_ui_skill_file_content');
const send = () => screen.getByRole('button', { name: 'com_ui_create' });
const sent = (): FormData => mockUpload.mock.calls[0][0].formData;

describe('Create', () => {
  beforeEach(() => {
    mockUpload.mockReset();
    mockFailed = false;
  });

  it('stores what was written under the name and folder given, then closes', async () => {
    const { onClose, onCreated, outer } = mount();
    expect(nameField()).toHaveFocus();
    expect(send()).toBeDisabled();
    await userEvent.type(nameField(), 'run.py');
    await userEvent.click(screen.getByRole('button', { name: 'scripts' }));
    await userEvent.type(contentField(), 'print(1)');
    await userEvent.click(send());
    expect(mockUpload.mock.calls[0][0].skillId).toBe('s1');
    expect(sent().get('relativePath')).toBe('scripts/run.py');
    const file = sent().get('file') as File;
    expect(file.name).toBe('run.py');
    expect(file.size).toBe('print(1)'.length);
    expect(outer).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    act(() => mockUpload.mock.calls[0][1].onSuccess());
    expect(onCreated).toHaveBeenCalledWith('scripts/run.py');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stores an image name as text, since its content was typed', async () => {
    mount();
    await userEvent.type(nameField(), 'icon.svg');
    await userEvent.click(send());
    expect((sent().get('file') as File).type).toBe('text/plain');
  });

  it('never writes over a file that is there', async () => {
    mount();
    await userEvent.type(nameField(), 'guide.md');
    expect(send()).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'references' }));
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_skill_path_clash');
    expect(send()).toBeDisabled();
  });

  it('says what is wrong with a name only once one was typed', async () => {
    mount();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.type(nameField(), '報表.md');
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_skill_path_chars');
    expect(send()).toBeDisabled();
  });

  it('writes the same text in the expanded window', async () => {
    mount();
    await userEvent.type(contentField(), 'one');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_expand_editor' }));
    const expanded = document.getElementById('skill-new-file-content-expanded') as HTMLElement;
    expect(expanded).toHaveValue('one');
    await userEvent.type(expanded, ' two');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_done' }));
    await waitFor(() => expect(contentField()).toHaveValue('one two'));
  });

  it('asks before dropping what was written, and points out a missing name on save', async () => {
    const { onClose } = mount();
    await userEvent.type(contentField(), 'draft');
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'com_agents_editor_leave_save' }));
    expect(mockUpload).not.toHaveBeenCalled();
    expect(await screen.findByText('com_ui_skill_path_empty')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'com_agents_editor_leave_discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes at once while nothing was written', async () => {
    const { onClose } = mount();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers a retry when the file could not be stored', () => {
    mockFailed = true;
    mount();
    expect(screen.getByText('com_ui_skill_file_save_error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_retry' })).toHaveAttribute('type', 'submit');
  });
});
