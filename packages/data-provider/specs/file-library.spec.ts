import { FileContext } from '../src/types/files';
import {
  isFileOrigin,
  fileOriginOf,
  savedAgentIdOf,
  isFileTypeGroup,
  fileTypeGroupOf,
  fileExtensionOf,
  isIntermediateFile,
  fileExtensionPattern,
  normalizeFileExtensions,
  matchesFileLibraryFilter,
} from '../src/file-library';

describe('file library rules', () => {
  it('reads the origin from the file context', () => {
    expect(fileOriginOf(FileContext.execute_code)).toBe('generated');
    expect(fileOriginOf(FileContext.image_generation)).toBe('generated');
    expect(fileOriginOf(FileContext.mcp_tool)).toBe('generated');
    expect(fileOriginOf(FileContext.message_attachment)).toBe('uploaded');
    expect(fileOriginOf(FileContext.agents)).toBe('uploaded');
    expect(fileOriginOf(undefined)).toBe('uploaded');
    expect(fileOriginOf(null)).toBe('uploaded');
  });

  it('keeps only saved agent ids', () => {
    expect(savedAgentIdOf('agent_abc')).toBe('agent_abc');
    expect(savedAgentIdOf('ephemeral')).toBeUndefined();
    expect(savedAgentIdOf('')).toBeUndefined();
    expect(savedAgentIdOf(undefined)).toBeUndefined();
    expect(savedAgentIdOf(42)).toBeUndefined();
  });

  it('validates query values', () => {
    expect(isFileOrigin('uploaded')).toBe(true);
    expect(isFileOrigin('generated')).toBe(true);
    expect(isFileOrigin('all')).toBe(false);
    expect(isFileTypeGroup('spreadsheet')).toBe(true);
    expect(isFileTypeGroup('toString')).toBe(false);
    expect(isFileTypeGroup(undefined)).toBe(false);
  });

  it('reads the extension in lower case', () => {
    expect(fileExtensionOf('Report.XLSX')).toBe('xlsx');
    expect(fileExtensionOf('archive.tar.gz')).toBe('gz');
    expect(fileExtensionOf('README')).toBe('');
    expect(fileExtensionOf(undefined)).toBe('');
  });

  it('normalizes configured extensions into plain tokens', () => {
    expect(normalizeFileExtensions(['.PY', ' json ', 'py', 'a|b', '', 'toolongextension'])).toEqual(
      ['py', 'json'],
    );
    expect(normalizeFileExtensions(undefined)).toContain('ipynb');
    expect(normalizeFileExtensions([])).toEqual([]);
  });

  it('builds an extension pattern, or none for an empty list', () => {
    const source = fileExtensionPattern(['py', 'json']);
    expect(source).toBe('\\.(py|json)$');
    expect(new RegExp(source ?? '', 'i').test('build_deck.PY')).toBe(true);
    expect(new RegExp(source ?? '', 'i').test('deck.pptx')).toBe(false);
    expect(fileExtensionPattern([])).toBeNull();
  });

  it('counts only generated working files as intermediate', () => {
    expect(isIntermediateFile({ context: FileContext.execute_code, filename: 'run.py' })).toBe(
      true,
    );
    expect(isIntermediateFile({ context: FileContext.execute_code, filename: 'data.csv' })).toBe(
      false,
    );
    expect(isIntermediateFile({ context: FileContext.execute_code, filename: 'notes.md' })).toBe(
      false,
    );
    expect(
      isIntermediateFile({ context: FileContext.message_attachment, filename: 'mine.py' }),
    ).toBe(false);
    expect(isIntermediateFile({ context: FileContext.execute_code, filename: 'Makefile' })).toBe(
      false,
    );
    expect(
      isIntermediateFile({ context: FileContext.execute_code, filename: 'out.log' }, ['py']),
    ).toBe(false);
  });

  it('groups files by extension first, then by type', () => {
    expect(fileTypeGroupOf({ filename: 'deck.pptx' })).toBe('presentation');
    expect(fileTypeGroupOf({ filename: 'q3.csv', type: 'text/plain' })).toBe('spreadsheet');
    expect(fileTypeGroupOf({ filename: 'scan', type: 'image/png' })).toBe('image');
    expect(fileTypeGroupOf({ filename: 'contract', type: 'application/pdf' })).toBe('document');
    expect(fileTypeGroupOf({ filename: 'run.py', type: 'text/x-python' })).toBeNull();
  });

  it('filters a list the way the server filters a page', () => {
    const files = [
      { file_id: 'upload', context: FileContext.message_attachment, filename: 'q3.xlsx' },
      { file_id: 'script', context: FileContext.execute_code, filename: 'build.py' },
      { file_id: 'deck', context: FileContext.execute_code, filename: 'deck.pptx' },
      { file_id: 'chart', context: FileContext.image_generation, filename: 'c', type: 'image/png' },
    ];
    const ids = (filter: Parameters<typeof matchesFileLibraryFilter>[1]) =>
      files.filter((file) => matchesFileLibraryFilter(file, filter)).map((file) => file.file_id);

    expect(ids({})).toEqual(['upload', 'script', 'deck', 'chart']);
    expect(ids({ origin: 'uploaded' })).toEqual(['upload']);
    expect(ids({ origin: 'generated', hideIntermediate: true })).toEqual(['deck', 'chart']);
    expect(ids({ type: 'image' })).toEqual(['chart']);
    expect(ids({ hideIntermediate: true, intermediateExtensions: [] })).toEqual([
      'upload',
      'script',
      'deck',
      'chart',
    ]);
  });
});
