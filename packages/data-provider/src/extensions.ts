import { z } from 'zod';

/**
 * Admin-defined upload formats (`fileConfig.extensions`). A file whose extension has a rule is
 * stored under a type of its own, whatever the browser reported, and every later step recognizes
 * it by this prefix. `supportedMimeTypes` is never touched: `isExplicitMimeConfig` reads its
 * identity to tell an admin's list from the inherited one.
 */
export const CUSTOM_FILE_TYPE_PREFIX = 'application/vnd.librechat.custom.';

export const CUSTOM_EXTENSION_MAX_LENGTH = 16;
export const CUSTOM_EXTENSION_DESCRIPTION_MAX_LENGTH = 200;
export const CUSTOM_EXTENSION_INSTRUCTIONS_MAX_LENGTH = 2000;

/** Default size, in tokens, of the opening excerpt sent while code execution reads the file. */
export const DEFAULT_EXTENSION_PREVIEW_TOKENS = 2000;

const EXTENSION_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

/** Executables and installers, which no rule may let in. */
export const BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  'exe',
  'dll',
  'msi',
  'com',
  'scr',
  'app',
  'dmg',
  'pkg',
  'apk',
  'jar',
]);

/** Formats accepted by the type the browser reports, so no extension map lists them. */
export const NATIVE_MEDIA_EXTENSIONS: ReadonlySet<string> = new Set([
  'pdf',
  'epub',
  'png',
  'jpg',
  'jpeg',
  'jfif',
  'gif',
  'webp',
  'mp3',
  'mp4',
  'm4a',
  'm4v',
  'mpeg',
  'mpg',
  'mpga',
  'wav',
  'ogg',
  'oga',
  'ogv',
  'opus',
  'flac',
  'aac',
  'wma',
  'weba',
  'webm',
  'avi',
  'mov',
  'wmv',
  'flv',
  'mkv',
  '3gp',
  'vtt',
]);

export const fileExtensionRuleSchema = z.object({
  /** Whether upload tries to read the file as text for the model. Tools always get the file. */
  parse: z.boolean(),
  description: z.string().max(CUSTOM_EXTENSION_DESCRIPTION_MAX_LENGTH).optional(),
  /** How code should read the format: given to the model while code execution has such a file. */
  instructions: z.string().max(CUSTOM_EXTENSION_INSTRUCTIONS_MAX_LENGTH).optional(),
});

export type TFileExtensionRule = z.infer<typeof fileExtensionRuleSchema>;
export type TFileExtensionRules = Record<string, TFileExtensionRule>;

/** How many rules one save of the admin page may carry. */
export const FILE_EXTENSION_SAVE_LIMIT = 50;

export const saveFileExtensionsSchema = z.object({
  rules: z
    .array(fileExtensionRuleSchema.extend({ extension: z.string() }))
    .min(1)
    .max(FILE_EXTENSION_SAVE_LIMIT),
});

export type TSaveFileExtensionsRequest = z.infer<typeof saveFileExtensionsSchema>;

/** A rule as the admin page lists it. */
export interface TFileExtensionEntry extends TFileExtensionRule {
  extension: string;
  /** `config`: as written in librechat.yaml. `admin`: added or changed on the page. */
  source: 'config' | 'admin';
}

export interface TFileExtensionList {
  extensions: TFileExtensionEntry[];
  /** `fileConfig.extensionPreviewTokens` in effect, which the page explains but does not edit. */
  previewTokens: number;
}

/** `.S2P` and ` s2p ` both name `s2p`. */
export function normalizeExtension(value: string): string {
  return value.trim().replace(/^\.+/, '').toLowerCase();
}

export function isValidExtension(extension: string): boolean {
  return extension.length <= CUSTOM_EXTENSION_MAX_LENGTH && EXTENSION_PATTERN.test(extension);
}

export function getFileExtension(fileName: string): string {
  const name = (fileName ?? '').split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function isCustomFileType(type?: string | null): boolean {
  return type != null && type.trim().toLowerCase().startsWith(CUSTOM_FILE_TYPE_PREFIX);
}

export function getCustomFileType(extension: string): string {
  return `${CUSTOM_FILE_TYPE_PREFIX}${extension}`;
}

/** The extension a custom type was made from; `null` for any other type. */
export function getCustomFileExtension(type?: string | null): string | null {
  if (type == null || !isCustomFileType(type)) {
    return null;
  }
  const normalized = type.trim().toLowerCase().split(';', 1)[0].trim();
  return normalized.slice(CUSTOM_FILE_TYPE_PREFIX.length) || null;
}

export function getExtensionRule(
  rules: TFileExtensionRules | undefined,
  extension: string | null,
): TFileExtensionRule | undefined {
  if (!rules || !extension || !Object.prototype.hasOwnProperty.call(rules, extension)) {
    return undefined;
  }
  return rules[extension];
}
