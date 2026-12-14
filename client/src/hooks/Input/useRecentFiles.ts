import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import {
  DEFAULT_COMPOSER_RECENT_FILES,
  DEFAULT_COMPOSER_RECENT_FILES_PER_GROUP,
} from 'librechat-data-provider';
import type { FileOrigin, TFile } from 'librechat-data-provider';
import type { AttachExistingContext } from '~/hooks/Files/useAttachExisting';
import {
  useGetRecentFiles,
  useGetStartupConfig,
  useRecentCatalogFiles,
  useFileCatalogPreview,
} from '~/data-provider';
import useAttachExisting from '~/hooks/Files/useAttachExisting';
import { showIntermediateFilesAtom } from '~/store/fileLibrary';

const NO_FILES: TFile[] = [];

export type RecentFileGroups = Record<FileOrigin, TFile[]>;

/** Recent uploads while idle, split into what the user uploaded and what AI made when
 *  `interface.composerRecentFilesPerGroup` is set; the first matching catalog page while
 *  searching. */
export default function useRecentFiles(
  enabled: boolean,
  context: AttachExistingContext,
  search = '',
): {
  files: TFile[];
  groups?: RecentFileGroups;
  loading: boolean;
  retry?: () => void;
  attach: (file: TFile) => void;
} {
  const { data: startupConfig } = useGetStartupConfig();
  const recentFileCount =
    startupConfig?.interface?.composerRecentFiles ?? DEFAULT_COMPOSER_RECENT_FILES;
  const perGroup =
    startupConfig?.interface?.composerRecentFilesPerGroup ??
    DEFAULT_COMPOSER_RECENT_FILES_PER_GROUP;
  const showIntermediate = useAtomValue(showIntermediateFilesAtom);
  const query = search.trim().toLowerCase();
  const searching = query.length > 0;
  const grouped = perGroup > 0;
  const idle = enabled && !searching;

  const recentQuery = useGetRecentFiles(recentFileCount, { enabled: idle && !grouped });
  const uploadedQuery = useRecentCatalogFiles(
    { search: '', view: 'uploaded' },
    perGroup,
    idle && grouped,
  );
  const generatedQuery = useRecentCatalogFiles(
    { search: '', view: 'generated', ...(!showIntermediate && { hideIntermediate: true }) },
    perGroup,
    idle && grouped,
  );
  const preview = useFileCatalogPreview(query, enabled && searching);
  const attach = useAttachExisting(context);

  const uploaded = uploadedQuery.data?.files ?? NO_FILES;
  const generated = generatedQuery.data?.files ?? NO_FILES;
  const groups = useMemo(() => ({ uploaded, generated }), [uploaded, generated]);
  const groupedFiles = useMemo(() => [...uploaded, ...generated], [uploaded, generated]);

  if (searching) {
    return {
      files: preview.data?.files ?? NO_FILES,
      attach,
      loading: enabled && preview.isInitialLoading,
      retry: enabled && preview.isError ? preview.refetch : undefined,
    };
  }
  if (!grouped) {
    return {
      files: recentQuery.data ?? NO_FILES,
      attach,
      loading: enabled && recentQuery.isInitialLoading,
      retry: enabled && recentQuery.isError ? recentQuery.refetch : undefined,
    };
  }
  const failed = uploadedQuery.isError || generatedQuery.isError;
  return {
    files: groupedFiles,
    groups,
    attach,
    loading: enabled && (uploadedQuery.isInitialLoading || generatedQuery.isInitialLoading),
    retry:
      enabled && failed
        ? () => {
            void uploadedQuery.refetch();
            void generatedQuery.refetch();
          }
        : undefined,
  };
}
