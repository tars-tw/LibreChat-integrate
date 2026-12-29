import type { TranslationKeys } from '~/hooks/useLocalize';
import { describeUploadError } from '../errors';

/** Shows the key and its values, and leaves a message that is no key as it is. */
const localize = (key: TranslationKeys, values?: Record<string, unknown>) =>
  key.startsWith('com_') ? [key, ...Object.values(values ?? {})].join('|') : '';

const describeError = (message?: string, status = 500) =>
  describeUploadError(
    { response: { status, data: message ? { message } : '<html>413</html>' } },
    'a.pdf',
    localize,
  );

describe('describeUploadError', () => {
  it.each([
    [
      'File "a.pdf" exceeds the 15MB document parser limit (18MB).',
      'com_error_files_parser_limit|a.pdf|15',
    ],
    ['File exceeds the document parser size limit', 'com_error_files_parser_limit_unknown|a.pdf'],
    [
      'Document exceeds the total decompressed size limit',
      'com_error_files_decompressed_limit|a.pdf',
    ],
    ['No text found in document', 'com_ui_files_extraction_empty|a.pdf'],
    ['Unable to extract text from file', 'com_ui_files_extraction_empty|a.pdf'],
    ['File content exceeds token limit', 'com_error_files_text_limit|a.pdf'],
    ['No speech found in the recording', 'com_error_files_no_speech|a.pdf'],
    ['The recording could not be transcribed; try again', 'com_error_files_empty_transcript|a.pdf'],
    ['The recording is too long to transcribe', 'com_error_files_long_recording|a.pdf'],
    [
      'Files of type application/x-foo cannot be read by the code interpreter',
      'com_error_files_unsupported_type|application/x-foo',
    ],
    ['Error processing file', 'com_error_files_process'],
    ['com_error_files_unsupported_text_encoding', 'com_error_files_unsupported_text_encoding'],
    ['解密失敗，請洽管理員', '解密失敗，請洽管理員'],
  ])('puts "%s" in the words of the page', (message, expected) => {
    expect(describeError(message)).toBe(expected);
  });

  it('names the size limit of a proxy, whose refusal is a page of its own', () => {
    expect(describeError(undefined, 413)).toBe('com_error_files_proxy_limit|a.pdf');
  });

  it('says only that the upload failed when nothing answered', () => {
    expect(describeUploadError(undefined, 'a.pdf', localize)).toBe('com_error_files_upload');
    expect(describeError(undefined, 502)).toBe('com_error_files_upload');
    const notText = { message: { code: 1 } } as unknown as { message: string };
    expect(describeUploadError({ response: { data: notText } }, 'a.pdf', localize)).toBe(
      'com_error_files_upload',
    );
  });
});
