import { useMemo } from 'react';
import { useAtom } from 'jotai';
import { fileOriginOf, isIntermediateFile, normalizeFileExtensions } from 'librechat-data-provider';
import type { FileOrigin, TFile } from 'librechat-data-provider';
import { showIntermediateFilesAtom } from '~/store/fileLibrary';
import { useGetStartupConfig } from '~/data-provider';

/** A file list's origin switch: one origin, or both. */
export type FileOriginView = FileOrigin | 'all';

export type FileLibraryView = {
  origin: FileOriginView;
  showIntermediate: boolean;
  intermediateExtensions: readonly string[];
};

/** One pass over a whole list: the files the view shows, and how many intermediate files it
 *  holds for that origin, shown or not, so the switch appears only where it changes something. */
export function filterFileLibrary<T extends TFile>(
  files: readonly T[],
  { origin, showIntermediate, intermediateExtensions }: FileLibraryView,
): { files: T[]; intermediate: number } {
  const shown: T[] = [];
  let intermediate = 0;
  for (const file of files) {
    if (origin !== 'all' && fileOriginOf(file.context) !== origin) {
      continue;
    }
    if (isIntermediateFile(file, intermediateExtensions)) {
      intermediate += 1;
      if (!showIntermediate) {
        continue;
      }
    }
    shown.push(file);
  }
  return { files: shown, intermediate };
}

/** The intermediate-file preference every file list shares, and the configured extensions. */
export default function useFileLibrary() {
  const { data: startupConfig } = useGetStartupConfig();
  const configured = startupConfig?.interface?.fileIntermediateExtensions;
  const intermediateExtensions = useMemo(() => normalizeFileExtensions(configured), [configured]);
  const [showIntermediate, setShowIntermediate] = useAtom(showIntermediateFilesAtom);
  return { intermediateExtensions, showIntermediate, setShowIntermediate };
}
