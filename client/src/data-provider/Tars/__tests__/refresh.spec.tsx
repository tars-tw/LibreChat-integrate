import { QueryKeys, dataService } from 'librechat-data-provider';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useGetStartupConfig } from '../../Endpoints';
import { useTarsModelRefresh } from '../refresh';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: { ...actual.dataService, getTarsModelsVersion: jest.fn() },
  };
});
jest.mock('../../Endpoints', () => ({ useGetStartupConfig: jest.fn() }));

const getVersion = dataService.getTarsModelsVersion as jest.Mock;
const MINUTE = 60_000;

describe('useTarsModelRefresh', () => {
  let queryClient: QueryClient;
  let reads: jest.Mock;

  const open = (isAuthenticated = true) =>
    renderHook(() => useTarsModelRefresh(isAuthenticated), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
  /** Lets `ms` go by, and a little more for the answer to the check due then to land. */
  const pass = async (ms: number) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms + 100);
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (useGetStartupConfig as jest.Mock).mockReturnValue({ data: { tarsAuth: true } });
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reads = jest.spyOn(queryClient, 'invalidateQueries') as unknown as jest.Mock;
    getVersion.mockResolvedValue({ version: 'v1', refreshMs: MINUTE });
  });
  afterEach(() => {
    queryClient.clear();
    jest.useRealTimers();
  });

  const refreshed = () =>
    reads.mock.calls.filter(([key]) => (key as string[])[0] === QueryKeys.tarsModels).length;

  it('re-reads every model list once the version changes, until the change has settled', async () => {
    const { unmount } = open();
    await pass(0);
    await pass(2 * MINUTE);
    expect(reads).not.toHaveBeenCalled();

    getVersion.mockResolvedValue({ version: 'v2', refreshMs: MINUTE });
    await pass(MINUTE);
    expect(reads.mock.calls.map(([key]) => (key as string[])[0])).toEqual([
      QueryKeys.models,
      QueryKeys.endpoints,
      QueryKeys.tarsModels,
      QueryKeys.tokenConfig,
    ]);

    for (const total of [2, 3, 4, 4, 4]) {
      await pass(MINUTE);
      expect(refreshed()).toBe(total);
    }
    unmount();
  });

  it('follows a change up once even when checks are further apart than it settles', async () => {
    getVersion.mockResolvedValue({ version: 'v1', refreshMs: 10 * MINUTE });
    const { unmount } = open();
    await pass(0);
    getVersion.mockResolvedValue({ version: 'v2', refreshMs: 10 * MINUTE });
    await pass(10 * MINUTE);
    await pass(10 * MINUTE);
    await pass(10 * MINUTE);
    expect(refreshed()).toBe(2);
    unmount();
  });

  it('takes an unreadable gateway for no change, and notices one made meanwhile', async () => {
    const { unmount } = open();
    await pass(0);
    getVersion.mockResolvedValue({ version: null, refreshMs: MINUTE });
    await pass(MINUTE);
    getVersion.mockRejectedValueOnce(new Error('down'));
    await pass(MINUTE);
    getVersion.mockResolvedValue({ version: 'v1', refreshMs: MINUTE });
    await pass(MINUTE);
    expect(reads).not.toHaveBeenCalled();

    getVersion.mockResolvedValue({ version: 'v2', refreshMs: MINUTE });
    await pass(MINUTE);
    expect(refreshed()).toBe(1);
    unmount();
  });

  it('asks once and never again when turned off', async () => {
    getVersion.mockResolvedValue({ version: 'v1', refreshMs: 0 });
    const { unmount } = open();
    await pass(0);
    await pass(10 * MINUTE);
    expect(getVersion).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('asks nothing when signed out or without pwc_tars', async () => {
    open(false).unmount();
    (useGetStartupConfig as jest.Mock).mockReturnValue({ data: {} });
    const { unmount } = open();
    await pass(MINUTE);
    await waitFor(() => expect(getVersion).not.toHaveBeenCalled());
    unmount();
  });
});
