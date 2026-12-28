import {
  QueryKeys,
  dataService,
  mergeFileConfig,
  getExtensionRule,
  getFileExtension,
  getFileExtensionProblem,
} from 'librechat-data-provider';
import type { FileConfig, TFileExtensionRules } from 'librechat-data-provider';
import type { QueryClient } from '@tanstack/react-query';

/** Whether a selection holds a format neither built in nor known here from an admin's rule. */
const hasUnknownExtension = (files: File[], rules?: TFileExtensionRules): boolean =>
  files.some(({ name }) => {
    const extension = getFileExtension(name);
    return !getExtensionRule(rules, extension) && getFileExtensionProblem(extension) == null;
  });

/**
 * The file config to judge a selection by. An admin's rule applies at once on the server, while an
 * open page keeps the config it loaded, so a format the page does not know is looked up again.
 * `current` stands when nothing is unknown or the server cannot answer.
 */
export async function resolveUploadFileConfig(
  queryClient: QueryClient,
  files: File[],
  current: FileConfig | null,
): Promise<FileConfig | null> {
  if (!hasUnknownExtension(files, current?.extensions)) {
    return current;
  }
  try {
    const latest = await queryClient.fetchQuery(
      [QueryKeys.fileConfig],
      () => dataService.getFileConfig(),
      /* Offline, a paused query would hold the upload queue; a failed one lets it go on. */
      { networkMode: 'always' },
    );
    return mergeFileConfig(latest);
  } catch {
    return current;
  }
}
