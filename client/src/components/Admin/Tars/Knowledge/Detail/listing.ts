import { useMemo, useState } from 'react';
import type { DatedFiles, ModifiedRange } from './dates';
import { rangeOf, sameRange, answersFor, filesInRange } from './dates';
import { useTarsFileSystemFilesQuery } from '~/data-provider';

const NO_FILES: DatedFiles = { files: [], skippedByDate: 0, skippedUnknownTime: 0 };

/**
 * The files of the folder being bound. They are read only once asked for, so choosing
 * a folder does not walk a remote tree, and then narrowed here, so changing the dates
 * answers at once. Only a folder too large to read whole has to be asked for again,
 * which `needsAsking` says.
 */
export function useFolderFiles(
  knowledgeBaseId: string,
  fileSystemId: string,
  folder: string,
  range: ModifiedRange,
) {
  const [askedFor, setAskedFor] = useState<ModifiedRange | null>(null);
  const query = useTarsFileSystemFilesQuery(
    knowledgeBaseId,
    askedFor != null ? fileSystemId : null,
    { folder, ...askedFor },
  );

  const outdated =
    askedFor != null &&
    !query.isFetching &&
    (query.data != null
      ? !answersFor(query.data, askedFor, range)
      : query.isError && !sameRange(askedFor, range));
  const listing = askedFor != null && !outdated ? query.data : undefined;

  const dated = useMemo(
    () => (listing != null && !listing.tooMany ? filesInRange(listing, range) : NO_FILES),
    [listing, range],
  );
  const modifiedTimes = useMemo(
    () => new Map(listing?.files.map((file, index) => [file, listing.modifiedTimes[index]])),
    [listing],
  );

  return {
    ...dated,
    listing,
    modifiedTimes,
    error: query.error,
    isError: query.isError,
    isFetching: query.isFetching,
    /** Nothing asked for yet, or only for dates that no longer cover the ones set. */
    needsAsking: askedFor == null || outdated,
    outdated,
    ask: () => setAskedFor(rangeOf(range)),
    forget: () => setAskedFor(null),
  };
}
