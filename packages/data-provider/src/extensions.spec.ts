import type { TFileExtensionRules } from './extensions';
import {
  fileConfig,
  mergeFileConfig,
  acceptsFileType,
  fileConfigSchema,
  supportedMimeTypes,
  inferUploadMimeType,
  isExplicitMimeConfig,
  getEndpointFileConfig,
  getFileExtensionProblem,
} from './file-config';
import {
  hasTurnFileConsumer,
  canToolResourceConsume,
  resolveTurnLLMDeliveryPath,
  resolveUploadLLMDeliveryPath,
} from './resolve-llm-delivery-path';
import {
  isCustomFileType,
  getExtensionRule,
  getFileExtension,
  normalizeExtension,
  getCustomFileType,
  getCustomFileExtension,
} from './extensions';
import { EToolResources } from './types/tools';
import { EModelEndpoint } from './schemas';

const rules = { s2p: { parse: true }, dwg: { parse: false } };
const s2p = getCustomFileType('s2p');

describe('admin-defined upload formats', () => {
  describe('extension checks', () => {
    it.each(['s2p', 's4p', 'dwg', 'ppt', 'msg', 'rtf', '7z', 'tiff', 'my-fmt', 'my_fmt'])(
      'allows a rule for %s',
      (extension) => {
        expect(getFileExtensionProblem(extension)).toBeNull();
      },
    );

    it.each(['pdf', 'png', 'mp4', 'xlsx', 'zip', 'txt', 'csv', 'heic', 'epub', 'eml'])(
      'refuses the built-in format %s',
      (extension) => {
        expect(getFileExtensionProblem(extension)).toBe('builtin');
      },
    );

    it.each(['exe', 'dll', 'jar'])('refuses %s', (extension) => {
      expect(getFileExtensionProblem(extension)).toBe('blocked');
    });

    it.each(['', '.s2p', 'S2P', 'tar.gz', 'a b', '-s2p', '__proto__', 'x'.repeat(17), '檔案'])(
      'refuses the malformed extension "%s"',
      (extension) => {
        expect(getFileExtensionProblem(extension)).toBe('invalid');
      },
    );

    it('normalizes what an admin types', () => {
      expect(normalizeExtension(' .S2P ')).toBe('s2p');
    });

    it('reads the extension off the last path segment', () => {
      expect(getFileExtension('a.b/Filter.S2P')).toBe('s2p');
      expect(getFileExtension('README')).toBe('');
    });

    it('never reads a rule off the prototype', () => {
      expect(getExtensionRule(rules, 'constructor')).toBeUndefined();
    });
  });

  describe('schema and merge', () => {
    it('accepts rules and refuses a built-in or malformed extension', () => {
      expect(fileConfigSchema.safeParse({ extensions: rules }).success).toBe(true);
      expect(fileConfigSchema.safeParse({ extensions: { pdf: { parse: true } } }).success).toBe(
        false,
      );
      expect(fileConfigSchema.safeParse({ extensions: { '.s2p': { parse: true } } }).success).toBe(
        false,
      );
    });

    it('drops a stored rule that names a built-in or blocked format', () => {
      const merged = mergeFileConfig({
        extensions: { ...rules, pdf: { parse: true }, exe: { parse: true } },
      });
      expect(merged.extensions).toEqual(rules);
    });

    it('drops a malformed stored rule and keeps the rest', () => {
      const stored = {
        ...rules,
        s4p: null,
        s6p: 'yes',
        s8p: { parse: 'yes' },
        raw: { parse: true, instructions: 123 },
      } as unknown as TFileExtensionRules;
      expect(mergeFileConfig({ extensions: stored }).extensions).toEqual(rules);
    });

    it.each([null, undefined, [], 'x'])('survives a stored rule set of %j', (stored) => {
      const extensions = stored as unknown as TFileExtensionRules;
      expect(mergeFileConfig({ extensions }).extensions ?? {}).toEqual({});
    });

    it('carries the preview limit, defaulting to 2000 tokens', () => {
      expect(mergeFileConfig({}).extensionPreviewTokens).toBe(2000);
      expect(mergeFileConfig({ extensionPreviewTokens: 500 }).extensionPreviewTokens).toBe(500);
    });

    it.each([0, -5, null])('keeps the default over a stored preview limit of %s', (stored) => {
      const extensionPreviewTokens = stored as number;
      expect(mergeFileConfig({ extensionPreviewTokens }).extensionPreviewTokens).toBe(2000);
    });

    it('leaves the MIME allowlist inherited, so media routing does not change', () => {
      const merged = mergeFileConfig({ extensions: rules });
      const endpoint = getEndpointFileConfig({ fileConfig: merged, endpoint: 'vLLM' });
      expect(endpoint.supportedMimeTypes).toBe(supportedMimeTypes);
      expect(isExplicitMimeConfig(endpoint.supportedMimeTypes)).toBe(false);
    });
  });

  describe('inferUploadMimeType', () => {
    it.each(['', 'application/octet-stream', 'image/vnd.dwg', 'application/acad'])(
      'gives a ruled extension one type when the browser reports "%s"',
      (reported) => {
        expect(inferUploadMimeType('plan.DWG', reported, rules)).toBe(getCustomFileType('dwg'));
      },
    );

    it('matches the built-in inference without a rule', () => {
      expect(inferUploadMimeType('a.py', '', rules)).toBe('text/x-python');
      expect(inferUploadMimeType('a.s4p', '', rules)).toBe('');
      expect(inferUploadMimeType('a.s2p', 'application/octet-stream')).toBe(
        'application/octet-stream',
      );
    });

    it('does not trust a custom type the caller reports', () => {
      expect(inferUploadMimeType('virus.exe', getCustomFileType('exe'), rules)).toBe('');
      expect(inferUploadMimeType('a.txt', s2p, rules)).toBe('text/plain');
    });
  });

  describe('acceptsFileType', () => {
    it('accepts a custom type unless uploads are off', () => {
      expect(acceptsFileType(s2p, { supportedMimeTypes })).toBe(true);
      expect(acceptsFileType(s2p, { supportedMimeTypes: [], disabled: true })).toBe(false);
    });

    it('judges every other type by the allowlist', () => {
      expect(acceptsFileType('image/png', { supportedMimeTypes })).toBe(true);
      expect(acceptsFileType('image/vnd.dwg', { supportedMimeTypes })).toBe(false);
    });
  });

  it('recovers the extension from a custom type', () => {
    expect(isCustomFileType(s2p)).toBe(true);
    expect(isCustomFileType('application/pdf')).toBe(false);
    expect(getCustomFileExtension(s2p)).toBe('s2p');
    expect(getCustomFileExtension('application/pdf')).toBeNull();
  });

  describe('delivery', () => {
    it.each([undefined, true])('stores for tools (legacyFileUploadUX: %s)', (legacy) => {
      expect(
        resolveUploadLLMDeliveryPath({
          mimeType: s2p,
          endpoint: EModelEndpoint.openAI,
          fileConfig,
          endpointConfig: {
            legacyFileUploadUX: legacy,
            defaultLLMDeliveryPath: { fallback: 'provider' },
          },
        }),
      ).toBe('none');
    });

    it('honors a destination the user chose', () => {
      expect(
        resolveUploadLLMDeliveryPath({ mimeType: s2p, toolResource: EToolResources.context }),
      ).toBe('text');
    });

    it('is readable by code execution, never by file search', () => {
      expect(canToolResourceConsume(EToolResources.execute_code, s2p)).toBe(true);
      expect(canToolResourceConsume(EToolResources.file_search, s2p)).toBe(false);
      expect(hasTurnFileConsumer(s2p, { executeCode: true, fileSearch: false })).toBe(true);
    });

    const routing = {
      fileConfig,
      endpointConfig: {},
      endpoint: EModelEndpoint.openAI,
      sttConfigured: false,
    };

    it.each([
      [true, '# GHZ S MA R 50', 'text'],
      [false, '# GHZ S MA R 50', 'text'],
      [true, undefined, 'none'],
      [false, '   ', 'none'],
    ])('delivers text only when upload read some (code: %s, text: %s)', (code, text, expected) => {
      expect(
        resolveTurnLLMDeliveryPath(
          routing,
          { type: s2p, llmDeliveryPath: 'none', text },
          { executeCode: code, fileSearch: false },
        ),
      ).toBe(expected);
    });
  });
});
