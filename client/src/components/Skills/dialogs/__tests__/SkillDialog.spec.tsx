import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TSkill } from 'librechat-data-provider';
import SkillDialog from '../SkillDialog';

const mockUpdate = jest.fn();
const mockCreate = jest.fn();
let mockSkill: TSkill | undefined;
let mockCanEdit = true;
let mockError: { status: number } | null = null;

const skill = {
  _id: 'abc',
  name: 'release-notes',
  description: 'Drafts release notes.',
  body: '# Notes',
  author: 'u1',
  authorName: 'Dev',
  version: 3,
  source: 'inline',
  fileCount: 0,
  createdAt: '2026-11-02T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
} as TSkill;

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(',')}` : key,
  useHasAccess: () => true,
  useShareScopes: () => ({ canShare: true }),
  useClockFormat: () => false,
  useSkillPermissions: () => ({
    isLoading: false,
    canEdit: mockCanEdit,
    canShare: true,
    canDelete: true,
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetSkillQuery: () => ({
    data: mockSkill,
    isLoading: false,
    isError: mockError !== null,
    error: mockError,
    refetch: jest.fn(),
  }),
  useCreateSkillMutation: () => ({
    mutate: mockCreate,
    isLoading: false,
    isError: false,
    reset: jest.fn(),
  }),
  useUpdateSkillMutation: () => ({
    mutate: mockUpdate,
    isLoading: false,
    isError: false,
    reset: jest.fn(),
  }),
}));

jest.mock('~/components/Skills/page/Settings', () => ({
  __esModule: true,
  default: () => <div data-testid="settings" />,
}));
jest.mock('~/components/Skills/page/Details', () => ({
  __esModule: true,
  default: () => <div data-testid="details" />,
}));
jest.mock('~/components/Skills/page/History', () => ({ __esModule: true, default: () => null }));
jest.mock('~/components/Skills/page/File', () => ({
  __esModule: true,
  default: () => <div data-testid="file" />,
}));
jest.mock('~/components/Skills/page/Files', () => ({
  __esModule: true,
  default: ({ editable }: { editable: boolean }) => (
    <div data-testid="files" data-editable={editable} />
  ),
}));
jest.mock('~/components/Skills/page/Preview', () => ({ __esModule: true, default: () => null }));
jest.mock('~/components/Skills/dialogs/DeleteSkill', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="delete-skill" /> : null),
}));
jest.mock('~/components/Sharing', () => ({
  GenericGrantAccessDialog: () => <button type="button" aria-label="share" />,
}));

function mount(skillId: string, path = '/c/new') {
  const onClose = jest.fn();
  const onOpen = jest.fn();
  render(
    <MemoryRouter initialEntries={[path]}>
      <SkillDialog skillId={skillId} onClose={onClose} onOpen={onOpen} />
    </MemoryRouter>,
  );
  return { onClose, onOpen };
}

describe('SkillDialog', () => {
  beforeEach(() => {
    mockUpdate.mockClear();
    mockCreate.mockClear();
    mockSkill = skill;
    mockCanEdit = true;
    mockError = null;
  });

  it('offers Retry when the server fails, rather than saying the skill is gone', () => {
    mockSkill = undefined;
    mockError = { status: 500 };
    mount('abc');
    expect(screen.getByText('com_ui_skill_load_error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_retry' })).toBeInTheDocument();
    expect(screen.queryByText('com_ui_skill_not_found')).not.toBeInTheDocument();
  });

  it('is one titled dialog with the fields, settings and details stacked, focus on the name', () => {
    mount('abc');
    const dialog = screen.getByRole('dialog', { name: 'com_ui_skill_edit_title' });
    expect(within(dialog).getByLabelText(/com_ui_name/)).toHaveValue('release-notes');
    expect(within(dialog).getByLabelText(/com_ui_name/)).toHaveFocus();
    expect(within(dialog).getByLabelText(/com_ui_description/)).toHaveValue(
      'Drafts release notes.',
    );
    expect(within(dialog).getByTestId('settings')).toBeInTheDocument();
    expect(within(dialog).getByTestId('details')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'com_ui_delete' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'share' })).toBeInTheDocument();
  });

  it('keeps Save disabled until the form is dirty, then saves only what changed', async () => {
    mount('abc');
    const save = screen.getByRole('button', { name: 'com_ui_save' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/com_ui_description/), ' More.');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.calls[0][0]).toEqual({
      id: 'abc',
      expectedVersion: 3,
      payload: {
        name: 'release-notes',
        description: 'Drafts release notes. More.',
      },
    });
  });

  it('closes at once on Cancel without edits', async () => {
    const { onClose } = mount('abc');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before dropping edits when Cancel is pressed, and discards on request', async () => {
    const { onClose } = mount('abc');
    await userEvent.type(screen.getByLabelText(/com_ui_name/), '-x');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('com_ui_skill_leave_desc')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_agents_editor_leave_discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks on Escape too', async () => {
    const { onClose } = mount('abc');
    await userEvent.type(screen.getByLabelText(/com_ui_name/), '-x');
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('com_ui_skill_leave_desc')).toBeInTheDocument();
  });

  it('lists the files of a stored skill, and says when a new one can have them', () => {
    mount('abc');
    expect(screen.getByTestId('files')).toHaveAttribute('data-editable', 'true');
    expect(screen.queryByText('com_ui_skill_files_after_create')).not.toBeInTheDocument();
    cleanup();
    mockSkill = undefined;
    mount('new');
    expect(screen.queryByTestId('files')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_skill_files_after_create')).toBeInTheDocument();
  });

  it('lists the files read only for someone who cannot edit', () => {
    mockCanEdit = false;
    mount('abc');
    expect(screen.getByTestId('files')).toHaveAttribute('data-editable', 'false');
  });

  it('opens the delete confirmation from the footer', async () => {
    mount('abc');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));
    expect(screen.getByTestId('delete-skill')).toBeInTheDocument();
  });

  it('is read only with Close alone, and no Save or Delete, for someone who cannot edit', () => {
    mockCanEdit = false;
    mount('abc');
    expect(screen.getByLabelText(/com_ui_name/)).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'com_ui_save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_close' })).toBeInTheDocument();
  });

  it('makes a skill in new mode, naming missing fields on their label lines', async () => {
    mockSkill = undefined;
    mount('new');
    expect(screen.getByRole('dialog', { name: 'com_ui_skill_new' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'com_ui_delete' })).not.toBeInTheDocument();
    const create = screen.getByRole('button', { name: 'com_ui_create' });
    expect(create).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/com_ui_name/), 'x');
    await userEvent.clear(screen.getByLabelText(/com_ui_name/));
    expect(await screen.findByText('com_ui_skill_name_required')).toHaveAttribute('role', 'alert');
    expect(create).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/com_ui_name/), 'new-skill');
    expect(create).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/com_ui_description/), 'Does a thing.');
    expect(create).toBeEnabled();
    await userEvent.click(create);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('expands the description into a window that edits the same value and saves nothing', async () => {
    const { onClose } = mount('abc');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_expand_editor',
        description: /com_ui_description/,
      }),
    );
    const expanded = await screen.findByRole('dialog', { name: 'com_ui_description' });
    const field = within(expanded).getByRole('textbox');
    expect(field).toHaveFocus();
    expect(field).toHaveValue('Drafts release notes.');
    await userEvent.type(field, ' More.');
    await userEvent.click(within(expanded).getByRole('button', { name: 'com_ui_done' }));
    expect(screen.queryByRole('dialog', { name: 'com_ui_description' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/com_ui_description/)).toHaveValue('Drafts release notes. More.');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('names a description that is too long inside the expanded window', async () => {
    mount('abc');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_expand_editor',
        description: /com_ui_description/,
      }),
    );
    const expanded = await screen.findByRole('dialog', { name: 'com_ui_description' });
    fireEvent.change(within(expanded).getByRole('textbox'), {
      target: { value: 'x'.repeat(1025) },
    });
    expect(await within(expanded).findByRole('alert')).toHaveTextContent(
      'com_ui_skill_description_too_long:1024',
    );
  });

  it('expands the instructions with write and preview, and Escape closes only that window', async () => {
    const { onClose } = mount('abc');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_expand_editor',
        description: 'com_ui_skill_instructions',
      }),
    );
    const expanded = await screen.findByRole('dialog', { name: 'com_ui_skill_instructions' });
    const field = within(expanded).getByRole('textbox');
    expect(field).toHaveFocus();
    await userEvent.type(field, ' and more');
    await userEvent.click(within(expanded).getByRole('radio', { name: 'com_ui_preview' }));
    expect(within(expanded).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(expanded).getByRole('region', { name: 'com_ui_preview' })).toBeInTheDocument();
    await userEvent.click(within(expanded).getByRole('radio', { name: 'com_ui_skill_write' }));
    await userEvent.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'com_ui_skill_instructions' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'com_ui_skill_edit_title' })).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_skill_instructions')).toHaveValue('# Notes and more');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('expands for reading alone when the skill cannot be edited', async () => {
    mockCanEdit = false;
    mount('abc');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_expand_editor',
        description: 'com_ui_skill_instructions',
      }),
    );
    const expanded = await screen.findByRole('dialog', { name: 'com_ui_skill_instructions' });
    expect(within(expanded).getByRole('textbox')).toHaveAttribute('readonly');
    expect(within(expanded).queryByRole('button', { name: 'com_ui_done' })).not.toBeInTheDocument();
    expect(within(expanded).getByRole('button', { name: 'com_ui_close' })).toBeInTheDocument();
  });

  it('shows an open file in the instructions place', () => {
    mount('abc', '/c/new?skill=abc&file=references%2Fa.md');
    expect(screen.getByTestId('file')).toBeInTheDocument();
    expect(screen.queryByLabelText('com_ui_skill_instructions')).not.toBeInTheDocument();
  });
});
