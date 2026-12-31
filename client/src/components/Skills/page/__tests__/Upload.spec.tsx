import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import type { TSkillFile } from 'librechat-data-provider';
import Upload from '../Upload';

const mockUpload = jest.fn();

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(',')}` : key,
}));
jest.mock('~/data-provider', () => ({
  useUploadSkillFileMutation: () => ({ mutateAsync: mockUpload }),
}));

const stored = [{ relativePath: 'references/guide.md', file_id: 'f1' }] as TSkillFile[];

function mount() {
  const props = { onClose: jest.fn(), onUploaded: jest.fn(), onFailed: jest.fn() };
  render(<Upload skillId="s1" files={stored} {...props} />);
  return props;
}

const pick = (...files: File[]) =>
  userEvent.upload(document.querySelector('input[type=file]') as HTMLInputElement, files);
const nameField = (original: string) =>
  screen.getByRole('textbox', { name: `com_ui_skill_file_name ${original}` });
const send = () => screen.getByRole('button', { name: 'com_ui_upload' });
const sent = (call: number): FormData => mockUpload.mock.calls[call][0].formData;

describe('Upload', () => {
  beforeEach(() => {
    mockUpload.mockReset().mockResolvedValue({});
  });

  it('sends every picked file to the chosen folder, then closes', async () => {
    const { onClose, onUploaded } = mount();
    expect(send()).toBeDisabled();
    await pick(new File(['a'], 'my notes.txt'), new File(['b'], 'run.py'));
    expect(nameField('my notes.txt')).toHaveValue('my-notes.txt');
    await userEvent.click(screen.getByRole('button', { name: 'scripts' }));
    await userEvent.click(send());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(sent(0).get('relativePath')).toBe('scripts/my-notes.txt');
    expect(sent(0).get('expectedFileId')).toBeNull();
    expect(sent(1).get('relativePath')).toBe('scripts/run.py');
    expect(onUploaded).toHaveBeenCalledWith(['scripts/my-notes.txt', 'scripts/run.py']);
  });

  it('holds a name the skill cannot store until it is changed', async () => {
    mount();
    await pick(new File(['a'], '報表.txt'));
    expect(screen.getByText('com_ui_skill_path_chars')).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await userEvent.clear(nameField('報表.txt'));
    await userEvent.type(nameField('報表.txt'), 'report.txt');
    expect(send()).toBeEnabled();
  });

  it('holds two files of the same name until one is removed', async () => {
    mount();
    await pick(new File(['a'], 'a.txt'), new File(['b'], 'a.txt'));
    expect(screen.getByText('com_ui_skill_path_repeated')).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'com_ui_remove_file_named:a.txt' })[1],
    );
    expect(send()).toBeEnabled();
  });

  it('holds a file over the size limit', async () => {
    mount();
    const file = new File(['a'], 'big.txt');
    Object.defineProperty(file, 'size', { value: 11 * 1024 * 1024 });
    await pick(file);
    expect(screen.getByText('com_ui_skill_upload_reason_file_too_large:10')).toBeInTheDocument();
    expect(send()).toBeDisabled();
  });

  it('asks before replacing a file, and replaces only the one asked about', async () => {
    mount();
    await pick(new File(['new'], 'guide.md'));
    await userEvent.click(screen.getByRole('button', { name: 'references' }));
    expect(screen.getByText('com_ui_skill_file_exists')).toBeInTheDocument();
    await userEvent.click(send());
    expect(mockUpload).not.toHaveBeenCalled();
    expect(screen.getByText('references/guide.md')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_skill_files_overwrite' }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(sent(0).get('expectedFileId')).toBe('f1');
  });

  it('keeps only the files that failed, to send again', async () => {
    mockUpload.mockRejectedValueOnce(new Error('offline'));
    const { onClose, onUploaded, onFailed } = mount();
    await pick(new File(['a'], 'a.txt'), new File(['b'], 'b.txt'));
    await userEvent.click(send());
    expect(await screen.findByText('com_ui_skill_file_upload_error:a.txt')).toBeInTheDocument();
    expect(onUploaded).toHaveBeenCalledWith(['b.txt']);
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: 'com_ui_skill_file_name b.txt' }),
    ).not.toBeInTheDocument();
    await userEvent.click(send());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockUpload).toHaveBeenCalledTimes(3);
  });
});
