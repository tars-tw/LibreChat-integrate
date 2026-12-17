import { Readable } from 'node:stream';
import { logger } from '@librechat/data-schemas';
import { FileSources } from 'librechat-data-provider';
import type { TarsReplayFileDeps, TarsReplayStoredFile } from './files';
import { copyTarsReplayFiles } from './files';

type Request = { user: { id: string } };

/** Records that claim one byte each, whatever the storage holds. */
const file = (file_id: string) =>
  ({
    file_id,
    filename: `${file_id}.csv`,
    filepath: `/uploads/u/${file_id}.csv`,
    type: 'text/csv',
    bytes: 1,
    source: FileSources.local,
  }) as TarsReplayStoredFile;

const deps = (sizes: Record<string, number>): TarsReplayFileDeps<Request> => ({
  findFiles: async () => [],
  readText: async () => null,
  getStorage: () => ({
    getDownloadStream: async (_req, filepath) => {
      const id = /(\w+)\.csv$/.exec(filepath)?.[1] ?? '';
      return Readable.from([Buffer.alloc(sizes[id])]);
    },
    saveBuffer: async ({ fileName }) => `/uploads/me/${fileName}`,
  }),
  chooseSource: () => FileSources.local,
  findFileById: async () => null,
  createFile: async (data) => data as never,
  getRetentionExpiry: async () => ({}),
});

it('holds all the copies of one replay to the limit by what they really weigh', async () => {
  const log = jest.spyOn(logger, 'error').mockImplementation(() => logger);
  const { copies, failed } = await copyTarsReplayFiles(
    { user: { id: 'me' } },
    ['a', 'b', 'c'].map(file),
    { retentionDays: 7, maxTotalBytes: 10 },
    deps({ a: 6, b: 6, c: 4 }),
  );
  expect([...copies.keys()]).toEqual(['a', 'c']);
  expect(failed).toEqual(['b.csv']);
  log.mockRestore();
});

it('enforces the size limit for text-source files too', async () => {
  const log = jest.spyOn(logger, 'error').mockImplementation(() => logger);
  const textFile = {
    ...file('t'),
    bytes: 6,
    source: FileSources.text,
  } as TarsReplayStoredFile;
  const { copies, failed } = await copyTarsReplayFiles(
    { user: { id: 'me' } },
    [file('a'), textFile, file('c')],
    { retentionDays: 7, maxTotalBytes: 10 },
    deps({ a: 6, c: 4 }),
  );
  expect([...copies.keys()]).toEqual(['a', 'c']);
  expect(failed).toEqual(['t.csv']);
  log.mockRestore();
});
