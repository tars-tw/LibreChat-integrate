import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsDocument } from 'librechat-data-provider';
import UploadDialog from '../UploadDialog';

const mockUpload = jest.fn();

const LEVELS = [{ id: '2', name: '機密', description: null, order: 2 }];
const LIMITS = { max_upload_counts: 5, max_chunk_size: 30000, max_overlap: 300 };

jest.mock('~/data-provider', () => ({
  useUploadTarsDocumentsMutation: () => ({ mutate: mockUpload, isLoading: false }),
}));

/** The real one is an Ariakit select; a native one keeps these tests about the dialog. */
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
  Dropdown: ({
    value,
    onChange,
    options,
    'aria-labelledby': labelledBy,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    'aria-labelledby'?: string;
  }) => (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-labelledby={labelledBy}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const renderDialog = (documents: TTarsDocument[] = []) =>
  render(
    <UploadDialog
      knowledgeBaseId="kb-1"
      documents={documents}
      levels={LEVELS}
      limits={LIMITS}
      onClose={jest.fn()}
    />,
  );

const addFile = (user: ReturnType<typeof userEvent.setup>, name = 'a.txt') =>
  user.upload(
    screen.getByLabelText('com_ui_tars_kb_choose_files*'),
    new File(['hello'], name, { type: 'text/plain' }),
  );

const upload = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_upload' }));

const sentForm = () => mockUpload.mock.calls[0][0] as FormData;

beforeEach(() => mockUpload.mockClear());

describe('UploadDialog data level', () => {
  it('defaults to no level and sends none', async () => {
    const user = userEvent.setup();
    renderDialog();

    expect(screen.getByRole('combobox', { name: 'com_ui_tars_kb_level_default' })).toHaveValue(
      '__none__',
    );
    await addFile(user);
    await upload(user);

    expect(sentForm().has('dataSecurityLevelId')).toBe(false);
  });

  it('sends the level chosen', async () => {
    const user = userEvent.setup();
    renderDialog();

    await addFile(user);
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'com_ui_tars_kb_level_default' }),
      '2',
    );
    await upload(user);

    expect(sentForm().get('dataSecurityLevelId')).toBe('2');
  });
});

describe('UploadDialog same-named files', () => {
  const document = (filename: string, file_source: string): TTarsDocument => ({
    id: `${file_source}-${filename}`,
    filename,
    file_source,
    status: 2,
  });

  it('warns before uploading a name a document group already brought in, and still uploads', async () => {
    const user = userEvent.setup();
    renderDialog([document('slides.pdf', 'SMB')]);

    await addFile(user, 'slides.pptx');

    expect(within(screen.getByRole('status')).getByText('slides.pdf')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_same_name')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_upload_anyway' }));
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it('drops the warning once the file is taken out', async () => {
    const user = userEvent.setup();
    renderDialog([document('a.txt', 'SMB')]);

    await addFile(user);
    await user.click(screen.getByRole('button', { name: 'com_ui_delete' }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('holds back files that would be stored under one name until one is taken out', async () => {
    const user = userEvent.setup();
    renderDialog();

    await addFile(user, 'slides.pptx');
    await addFile(user, 'slides.pdf');

    expect(within(screen.getByRole('alert')).getByText('slides.pptx, slides.pdf')).toBeVisible();
    expect(screen.getByRole('button', { name: 'com_ui_tars_kb_upload' })).toBeDisabled();

    await user.click(screen.getAllByRole('button', { name: 'com_ui_delete' })[0]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_tars_kb_upload' })).toBeEnabled();
  });

  it('says nothing about an earlier upload, which the new one replaces', async () => {
    const user = userEvent.setup();
    renderDialog([document('a.txt', 'MANUAL')]);

    await addFile(user);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_tars_kb_upload' })).toBeEnabled();
  });
});
