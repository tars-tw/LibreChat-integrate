import type { TTarsReplayFile } from 'librechat-data-provider';
import type { ExtendedFile } from '@librechat/chat';

/** Copied attachments as the composer holds files already in the library: removing one from the
 *  question leaves the copy where it is. */
export const composerFiles = (files: TTarsReplayFile[]): Map<string, ExtendedFile> =>
  new Map(
    files.map(({ bytes, ...file }) => [
      file.file_id,
      {
        ...file,
        size: bytes,
        progress: 1,
        attached: true,
        ...(file.type?.startsWith('image/') && { preview: file.filepath }),
      },
    ]),
  );
