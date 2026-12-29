import type { TranslationKeys } from '~/hooks/useLocalize';
import type { LocalizeFunction } from '~/common';

/** The fields of a failed upload request this module reads. */
type UploadError = {
  response?: { status?: number; data?: { message?: string } | string };
};

/** The size a document too large to read as text is held to, as the server words it. */
const PARSER_LIMIT = /exceeds the (\d+(?:\.\d+)?)\s*MB document parser limit/;
const UNSUPPORTED_TYPE = /^Files of type (\S+) /;

/**
 * The server's own English sentences for a refused upload (`USER_FACING_UPLOAD_ERRORS` in
 * `packages/api/src/utils/files.ts`, redacted form included), by the words that tell them apart.
 */
const SERVER_REASONS: readonly (readonly [string, TranslationKeys])[] = [
  ['document parser size limit', 'com_error_files_parser_limit_unknown'],
  ['decompressed', 'com_error_files_decompressed_limit'],
  ['Unable to extract text from', 'com_ui_files_extraction_empty'],
  ['No text found in document', 'com_ui_files_extraction_empty'],
  ['exceeds token limit', 'com_error_files_text_limit'],
  ['storage size limit', 'com_error_files_text_limit'],
  ['MB storage limit', 'com_error_files_text_limit'],
  ['No speech found in the recording', 'com_error_files_no_speech'],
  ['could not be transcribed', 'com_error_files_empty_transcript'],
  ['returned an empty transcript', 'com_error_files_empty_transcript'],
  ['too long to transcribe', 'com_error_files_long_recording'],
  ['The transcript exceeded the', 'com_error_files_long_recording'],
];

/** Why an upload was refused, in the user's language wherever the reason is a known one. */
export function describeUploadError(
  error: UploadError | undefined,
  filename: string,
  localize: LocalizeFunction,
): string {
  const { status, data } = error?.response ?? {};
  const message = typeof data === 'object' ? data?.message : undefined;
  if (!message || typeof message !== 'string') {
    /** A proxy in front of the server refuses a large body itself, with a page of its own. */
    return status === 413
      ? localize('com_error_files_proxy_limit', { 0: filename })
      : localize('com_error_files_upload');
  }
  const parserLimit = PARSER_LIMIT.exec(message)?.[1];
  if (parserLimit) {
    return localize('com_error_files_parser_limit', { 0: filename, 1: parserLimit });
  }
  const type = UNSUPPORTED_TYPE.exec(message)?.[1];
  if (type) {
    return localize('com_error_files_unsupported_type', { 0: type });
  }
  if (message === 'Error processing file') {
    return localize('com_error_files_process');
  }
  const known = SERVER_REASONS.find(([words]) => message.includes(words))?.[1];
  if (known) {
    return localize(known, { 0: filename });
  }
  /** The server sends either a translation key or its own plain-text message */
  return localize(message as TranslationKeys) || message;
}
