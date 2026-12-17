import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { TTarsMessageTrace } from 'librechat-data-provider';
import { openReplay } from '~/components/Tars/Replay/session';
import { replayPlanOf } from '../plan';
import TraceReplay from '../Replay';

let mockRole = 'ADMIN';
let mockEnabled: boolean | undefined = true;
const mockToast = jest.fn();
jest.mock('../summary', () => ({ summarizeTrace: (data: unknown) => data }));
jest.mock('../plan', () => ({ replayPlanOf: jest.fn() }));
jest.mock('~/components/Tars/Replay/session', () => ({
  REPLAY_PATH: '/audit/replay',
  openReplay: jest.fn(() => 'opened'),
}));
const mockInclude = { history: true, tools: true, memory: false };
const mockPicks = { quotes: ['An excerpt'], manualSkills: [], reasoning: null };
jest.mock('~/components/Tars/Replay/Dialog', () => ({
  __esModule: true,
  default: ({ onConfirm }: { onConfirm: (include: unknown, picks: unknown) => void }) => (
    <button aria-label="confirm" onClick={() => onConfirm(mockInclude, mockPicks)} />
  ),
}));
jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { tarsMessageReplayEnabled: mockEnabled } }),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { role: mockRole } }),
}));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const button = () =>
  screen.queryByRole('button', {
    name: 'com_ui_tars_replay_open com_ui_tars_replay_experimental',
  });
const show = (plan: unknown) => {
  (replayPlanOf as jest.Mock).mockReturnValue(plan);
  render(<TraceReplay data={{} as TTarsMessageTrace} />, { wrapper: MemoryRouter });
  return button();
};
const savedAgent = { switches: null };

describe('TraceReplay', () => {
  beforeEach(() => {
    mockEnabled = true;
    mockToast.mockClear();
    (openReplay as jest.Mock).mockClear();
  });

  it.each([false, undefined])('offers nothing when the deployment says %s', (enabled) => {
    mockRole = 'ADMIN';
    mockEnabled = enabled;
    expect(show(savedAgent)).toBeNull();
  });

  it.each([
    ['ADMIN', savedAgent, true],
    ['USER', savedAgent, false],
    ['USER', { switches: {} }, true],
    ['ADMIN', null, false],
  ])('for %s with %j, offers the replay: %s', (role, plan, offered) => {
    mockRole = role;
    expect(show(plan) != null).toBe(offered);
  });

  it.each([
    ['blocked', 'com_ui_tars_replay_blocked'],
    ['unstored', 'com_ui_tars_replay_unstored'],
  ])('keeps the choice and says why when the tab is %s', async (outcome, message) => {
    mockRole = 'ADMIN';
    await userEvent.click(show(savedAgent) as HTMLElement);
    (openReplay as jest.Mock).mockReturnValueOnce(outcome);
    await userEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(mockToast).toHaveBeenCalledWith({ message, status: 'error' });
    expect(screen.getByRole('button', { name: 'confirm' })).toBeInTheDocument();
  });

  it('opens the replay once confirmed', async () => {
    mockRole = 'ADMIN';
    const open = show(savedAgent);
    await userEvent.click(open as HTMLElement);
    expect(openReplay).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(openReplay).toHaveBeenCalledWith(
      { plan: { ...savedAgent, picks: mockPicks }, include: mockInclude },
      '/audit/replay',
    );
    expect(screen.queryByRole('button', { name: 'confirm' })).not.toBeInTheDocument();
  });
});
