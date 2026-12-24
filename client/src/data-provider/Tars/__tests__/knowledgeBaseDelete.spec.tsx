import React from 'react';
import { dataService } from 'librechat-data-provider';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTarsDatabasesQuery, useTarsWebsitesQuery, useTarsFileSystemsQuery } from '../queries';
import { useDeleteTarsKnowledgeBaseMutation } from '../mutations';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getTarsDatabases: jest.fn(),
      getTarsFileSystems: jest.fn(),
      getTarsWebsites: jest.fn(),
      deleteTarsKnowledgeBase: jest.fn(),
    },
  };
});

const deleteMock = dataService.deleteTarsKnowledgeBase as jest.Mock;

const setup = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { wrapper };
};

beforeEach(() => jest.clearAllMocks());

describe('useDeleteTarsKnowledgeBaseMutation', () => {
  const lists = [
    {
      page: '應用資料庫',
      useList: (): unknown => useTarsDatabasesQuery().data,
      fetchMock: dataService.getTarsDatabases as jest.Mock,
      before: { databases: [{ id: 'd1', allowed_km_ids: ['kb1'] }] },
      after: { databases: [{ id: 'd1', allowed_km_ids: [] }] },
    },
    {
      page: '文檔群組',
      useList: (): unknown => useTarsFileSystemsQuery().data,
      fetchMock: dataService.getTarsFileSystems as jest.Mock,
      before: { fileSystems: [{ id: 'f1', allowed_km_ids: ['kb1'] }] },
      after: { fileSystems: [{ id: 'f1', allowed_km_ids: [] }] },
    },
    {
      page: '外部網站',
      useList: (): unknown => useTarsWebsitesQuery().data,
      fetchMock: dataService.getTarsWebsites as jest.Mock,
      before: { websites: [{ id: 'w1', knowledge_base_ids: ['kb1'] }], knowledgeBases: [] },
      after: { websites: [], knowledgeBases: [] },
    },
  ];

  it.each(lists)(
    'refreshes the $page list opened earlier, so reopening it does not show the deleted base',
    async ({ useList, fetchMock, before, after }) => {
      deleteMock.mockResolvedValue({ success: true });
      fetchMock.mockResolvedValueOnce(before).mockResolvedValue(after);
      const { wrapper } = setup();

      const page = renderHook(useList, { wrapper });
      await waitFor(() => expect(page.result.current).toEqual(before));
      page.unmount();

      const { result } = renderHook(() => useDeleteTarsKnowledgeBaseMutation(), { wrapper });
      await result.current.mutateAsync('kb1');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      const reopened = renderHook(useList, { wrapper });
      await waitFor(() => expect(reopened.result.current).toEqual(after));
    },
  );

  it('does not load lists that were never opened', async () => {
    deleteMock.mockResolvedValue({ success: true });
    const { wrapper } = setup();

    const { result } = renderHook(() => useDeleteTarsKnowledgeBaseMutation(), { wrapper });
    await result.current.mutateAsync('kb1');

    lists.forEach(({ fetchMock }) => expect(fetchMock).not.toHaveBeenCalled());
  });
});
