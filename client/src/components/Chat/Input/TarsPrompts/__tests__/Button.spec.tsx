import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import type { TTarsPrompt } from 'librechat-data-provider';
import PromptsButton from '../Button';

/**
 * A variable's options open in a popover inside the panel, so picking one must
 * not count as a press outside it.
 */

const tonePrompt: TTarsPrompt = {
  id: 't',
  name: 'tone',
  description: null,
  category: null,
  content: '語氣：{{語氣:正式|輕鬆}}',
  status: 1,
  created_by: 'u1',
  created_at: '2026-12-03',
  scope: 'personal',
};

jest.mock('~/hooks/Tars/useTarsChatPrompts', () => ({
  __esModule: true,
  default: () => ({ data: { prompts: [tonePrompt], knowledgeBases: [] }, isLoading: false }),
  useIsTarsLinkedUser: () => true,
}));

jest.mock('~/data-provider', () => ({
  useCreateTarsPromptMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('Tars composer prompts button', () => {
  it('keeps the panel open while a variable option is picked, and closes on a press outside', async () => {
    const user = userEvent.setup();
    const insertPrompt = jest.fn();
    render(
      <div>
        <PromptsButton insertPrompt={insertPrompt} />
        <p data-testid="outside" />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_prompts' }));
    await user.click(await screen.findByText('tone'));

    const combobox = screen.getByRole('combobox', { name: '語氣' });
    await user.click(combobox);
    const option = await screen.findByRole('option', { name: '輕鬆' });

    await user.click(option);
    await waitFor(() => expect(combobox).toHaveValue('輕鬆'));

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_prompts_insert' }));
    expect(insertPrompt).toHaveBeenCalledWith('語氣：輕鬆');

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_prompts' }));
    expect(await screen.findByText('tone')).toBeInTheDocument();
    await user.click(screen.getByTestId('outside'));
    await waitFor(() => expect(screen.queryByText('tone')).not.toBeInTheDocument());
  });
});
