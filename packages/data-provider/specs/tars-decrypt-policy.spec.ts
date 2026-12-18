import {
  tarsDecryptProbeBytes,
  matchesTarsDecryptPolicy,
  TARS_DECRYPT_UNKNOWN_POLICY,
  TARS_DECRYPT_DISABLED_POLICY,
} from '../src/tars';
import type { TTarsDecryptPolicy } from '../src/tars';

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

const policy = (overrides: Partial<TTarsDecryptPolicy>): TTarsDecryptPolicy => ({
  ...TARS_DECRYPT_UNKNOWN_POLICY,
  ...overrides,
});

describe('matchesTarsDecryptPolicy', () => {
  it('matches the default signature on plain bytes, as the browser reads them', () => {
    expect(
      matchesTarsDecryptPolicy(
        ascii('IGEF...'),
        'a.png',
        'librechat_image',
        TARS_DECRYPT_UNKNOWN_POLICY,
      ),
    ).toBe(true);
    expect(
      matchesTarsDecryptPolicy(
        ascii('PNG...'),
        'a.png',
        'librechat_image',
        TARS_DECRYPT_UNKNOWN_POLICY,
      ),
    ).toBe(false);
  });

  it('matches nothing while off', () => {
    expect(
      matchesTarsDecryptPolicy(
        ascii('IGEF'),
        'a.png',
        'librechat_image',
        TARS_DECRYPT_DISABLED_POLICY,
      ),
    ).toBe(false);
  });

  it('reads a hex rule at its offset, whitespace allowed, and ignores a malformed one', () => {
    const hex = policy({ magic_headers: [{ offset: 1, format: 'hex', value: 'ca fe' }] });
    expect(matchesTarsDecryptPolicy(bytes(0, 0xca, 0xfe), 'a', 'librechat_chat', hex)).toBe(true);
    expect(matchesTarsDecryptPolicy(bytes(0xca, 0xfe), 'a', 'librechat_chat', hex)).toBe(false);

    for (const value of ['cafe0', 'zz', '']) {
      const malformed = policy({ magic_headers: [{ offset: 0, format: 'hex', value }] });
      expect(matchesTarsDecryptPolicy(bytes(0xca, 0xfe), 'a', 'librechat_chat', malformed)).toBe(
        false,
      );
    }
  });

  it('holds every LibreChat channel, the MCP output one included, to the chat scope', () => {
    const off = policy({ trigger_mode: 'always', scopes: { librechat_chat: false } });
    for (const channel of ['librechat_image', 'librechat_mcp_output', 'unknown_channel']) {
      expect(matchesTarsDecryptPolicy(bytes(), 'a.pdf', channel, off)).toBe(false);
    }
    expect(
      matchesTarsDecryptPolicy(
        bytes(),
        'a.pdf',
        'librechat_image',
        policy({ trigger_mode: 'always' }),
      ),
    ).toBe(true);
  });

  it('applies the extension lists, case and leading dot ignored', () => {
    const lists = policy({
      trigger_mode: 'always',
      include_extensions: ['.PDF', 'png'],
      exclude_extensions: ['Key'],
    });
    expect(matchesTarsDecryptPolicy(bytes(), 'R.Pdf', 'librechat_chat', lists)).toBe(true);
    expect(matchesTarsDecryptPolicy(bytes(), 'notes.txt', 'librechat_chat', lists)).toBe(false);
    expect(matchesTarsDecryptPolicy(bytes(), 'noext', 'librechat_chat', lists)).toBe(false);
    expect(
      matchesTarsDecryptPolicy(
        bytes(),
        'a.key',
        'librechat_chat',
        policy({ trigger_mode: 'always' }),
      ),
    ).toBe(false);
  });
});

describe('tarsDecryptProbeBytes', () => {
  it('reads at least 64 bytes, and far enough for the furthest rule', () => {
    expect(tarsDecryptProbeBytes(TARS_DECRYPT_UNKNOWN_POLICY)).toBe(64);
    expect(
      tarsDecryptProbeBytes(
        policy({ magic_headers: [{ offset: 100, format: 'hex', value: 'cafe' }] }),
      ),
    ).toBe(102);
    expect(
      tarsDecryptProbeBytes(
        policy({ magic_headers: [{ offset: 500, format: 'hex', value: 'xyz' }] }),
      ),
    ).toBe(64);
  });
});
