import { createStore, Provider } from 'jotai';
import { renderHook } from '@testing-library/react';
import {
  DEFAULT_COMPOSER_RECENT_FILES,
  DEFAULT_COMPOSER_RECENT_FILES_PER_GROUP,
} from 'librechat-data-provider';
import type { FileCatalogFilter, TFile } from 'librechat-data-provider';
import { showIntermediateFilesAtom } from '~/store/fileLibrary';
import useRecentFiles from '../useRecentFiles';

let mockRecent: TFile[] | undefined;
let mockPreview: TFile[] | undefined;
let mockRecentEnabled: boolean | undefined;
let mockSearch: string;
let mockPreviewEnabled: boolean | undefined;
let mockLimit: number | undefined;
let mockComposerRecentFiles: number | undefined;
let mockPerGroup: number | undefined;
let mockCatalog: Record<string, TFile[] | undefined>;
let mockCatalogCalls: Array<{ filter: FileCatalogFilter; limit: number; enabled: boolean }>;

jest.mock('~/data-provider', () => ({
  useGetRecentFiles: (limit: number, config?: { enabled?: boolean }) => {
    mockLimit = limit;
    mockRecentEnabled = config?.enabled;
    return { data: mockRecent };
  },
  useFileCatalogPreview: (search: string, enabled: boolean) => {
    mockPreviewEnabled = enabled;
    mockSearch = search;
    return { data: { files: mockPreview } };
  },
  useRecentCatalogFiles: (filter: FileCatalogFilter, limit: number, enabled: boolean) => {
    mockCatalogCalls.push({ filter, limit, enabled });
    return { data: { files: mockCatalog[filter.view] }, isError: false, refetch: jest.fn() };
  },
  useGetStartupConfig: () => ({
    data: {
      interface: {
        composerRecentFiles: mockComposerRecentFiles,
        composerRecentFilesPerGroup: mockPerGroup,
      },
    },
  }),
}));

jest.mock('~/hooks/Files/useAttachExisting', () => ({
  __esModule: true,
  default: () => jest.fn(),
}));

const file = (over: Partial<TFile>): TFile => ({ file_id: 'f', ...over }) as TFile;

const context = {
  files: new Map(),
  setFiles: jest.fn(),
  conversation: null,
};

const recent = (enabled = true, search = '', store = createStore()) =>
  renderHook(() => useRecentFiles(enabled, context, search), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  }).result.current;

describe('useRecentFiles', () => {
  beforeEach(() => {
    mockRecent = undefined;
    mockPreview = undefined;
    mockRecentEnabled = undefined;
    mockPreviewEnabled = undefined;
    mockLimit = undefined;
    mockComposerRecentFiles = undefined;
    mockPerGroup = 0;
    mockCatalog = {};
    mockCatalogCalls = [];
  });

  it('fetches the recent page only while the palette is open and unsearched', () => {
    recent(false);
    expect(mockRecentEnabled).toBe(false);
    expect(mockPreviewEnabled).toBe(false);

    recent(true);
    expect(mockRecentEnabled).toBe(true);
    expect(mockPreviewEnabled).toBe(false);
    expect(mockLimit).toBe(DEFAULT_COMPOSER_RECENT_FILES);
  });

  it('@scenario:recent requests the deployment-configured recent-files limit when set', () => {
    mockComposerRecentFiles = 12;
    recent(true);
    expect(mockLimit).toBe(12);
  });

  it('@scenario:preview requests the first catalog page for the search text', () => {
    recent(true, ' Report ');
    expect(mockSearch).toBe('report');
    expect(mockRecentEnabled).toBe(false);
    expect(mockPreviewEnabled).toBe(true);
  });

  it('lists nothing before the files have loaded', () => {
    expect(recent().files).toEqual([]);
  });

  it('returns the server-sorted recent page as-is when unsearched', () => {
    mockRecent = [
      file({ file_id: 'newest' }),
      file({ file_id: 'middle' }),
      file({ file_id: 'older' }),
    ];
    expect(recent().files.map((item) => item.file_id)).toEqual(['newest', 'middle', 'older']);
  });

  it('returns the server-filtered preview in catalog order', () => {
    mockPreview = [
      file({ file_id: 'a', filename: 'alpha.pdf' }),
      file({ file_id: 'b', filename: 'report-final.pdf' }),
      file({ file_id: 'c', filename: 'notes.txt' }),
    ];
    expect(recent(true, 'report').files.map((item) => item.file_id)).toEqual(['a', 'b', 'c']);
  });

  describe('grouped by origin', () => {
    beforeEach(() => {
      mockPerGroup = undefined;
    });

    it('asks for each origin while idle instead of one recent page', () => {
      recent(true);
      expect(mockRecentEnabled).toBe(false);
      expect(mockCatalogCalls.slice(-2)).toEqual([
        {
          filter: { search: '', view: 'uploaded' },
          limit: DEFAULT_COMPOSER_RECENT_FILES_PER_GROUP,
          enabled: true,
        },
        {
          filter: { search: '', view: 'generated', hideIntermediate: true },
          limit: DEFAULT_COMPOSER_RECENT_FILES_PER_GROUP,
          enabled: true,
        },
      ]);
    });

    it('keeps intermediate files once the user shows them', () => {
      const store = createStore();
      store.set(showIntermediateFilesAtom, true);
      recent(true, '', store);
      expect(mockCatalogCalls[mockCatalogCalls.length - 1].filter).toEqual({
        search: '',
        view: 'generated',
      });
    });

    it('returns both groups, and their files in group order', () => {
      mockCatalog = {
        uploaded: [file({ file_id: 'mine' })],
        generated: [file({ file_id: 'chart' }), file({ file_id: 'deck' })],
      };
      const result = recent(true);
      expect(result.groups?.uploaded.map((item) => item.file_id)).toEqual(['mine']);
      expect(result.groups?.generated.map((item) => item.file_id)).toEqual(['chart', 'deck']);
      expect(result.files.map((item) => item.file_id)).toEqual(['mine', 'chart', 'deck']);
    });

    it('drops the groups while searching', () => {
      mockPreview = [file({ file_id: 'match' })];
      const result = recent(true, 'match');
      expect(result.groups).toBeUndefined();
      expect(mockCatalogCalls.every((call) => !call.enabled)).toBe(true);
      expect(result.files.map((item) => item.file_id)).toEqual(['match']);
    });
  });
});
