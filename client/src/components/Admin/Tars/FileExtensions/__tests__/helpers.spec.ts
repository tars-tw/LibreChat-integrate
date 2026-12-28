import { getRefusedExtension, isConflict, parseExtensions } from '../helpers';

describe('parseExtensions', () => {
  it('takes any separator, a leading dot and capitals, and lists each extension once', () => {
    expect(parseExtensions(' .S1P, s2p、s3p；s4p\ns2p ', new Set())).toEqual(
      ['s1p', 's2p', 's3p', 's4p'].map((extension) => ({ extension, problem: null })),
    );
    expect(parseExtensions('  , ', new Set())).toEqual([]);
  });

  it('says why an extension cannot be added', () => {
    expect(parseExtensions('s2p pdf exe a/b', new Set(['s2p']))).toEqual([
      { extension: 's2p', problem: 'duplicate' },
      { extension: 'pdf', problem: 'builtin' },
      { extension: 'exe', problem: 'blocked' },
      { extension: 'a/b', problem: 'invalid' },
    ]);
  });
});

describe('save errors', () => {
  it('reads the refused rule off the response', () => {
    const data = { extension: 'exe', problem: 'blocked' };
    expect(getRefusedExtension({ response: { data } })).toEqual(data);
    expect(getRefusedExtension({ response: { data: { problem: 'other' } } })).toBeNull();
    expect(getRefusedExtension(new Error('network'))).toBeNull();
  });

  it('tells a concurrent change from other failures', () => {
    expect(isConflict({ response: { status: 409 } })).toBe(true);
    expect(isConflict({ response: { status: 500 } })).toBe(false);
  });
});
