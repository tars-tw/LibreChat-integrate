import type { IMongoFile } from '@librechat/data-schemas';

/** A submitted document the model cannot be given: the caller's fault, not a failed read. */
export class DocumentValidationError extends Error {}

export type DocumentInputFile = Pick<
  IMongoFile,
  | 'file_id'
  | 'temp_file_id'
  | 'filename'
  | 'filepath'
  | 'storageKey'
  | 'source'
  | 'bytes'
  | 'type'
  | 'metadata'
> & {
  context?: IMongoFile['context'];
};
