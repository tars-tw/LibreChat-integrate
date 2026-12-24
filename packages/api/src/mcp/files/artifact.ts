import path from 'node:path';
import { MCP_ATTACHMENT_META_KEY, MCP_WORKFLOW_FILE_META_KEY } from 'librechat-data-provider';
import type { AudioContent, MCPFileArtifact, ResourceContents, ResourceLink } from '../types';

/**
 * Key of the files an MCP tool returned on its result's artifact. Not `mcp_files`, which holds the
 * already saved records of `mcp/fileTransfer`; these are still to be saved (`mcp/files/save`).
 */
export const MCP_FILES_ARTIFACT_KEY = 'tars_mcp_files' as const;

const FALLBACK_MIME_TYPE = 'application/octet-stream';

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/zip': 'zip',
  'application/json': 'json',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/html': 'html',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/flac': 'flac',
};

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The last path segment of a resource URI, which is all a server tells us of a file's name. */
function nameFromUri(uri: string | undefined): string {
  if (!uri) {
    return '';
  }
  let pathname = uri;
  try {
    const url = new URL(uri);
    /* `file://report.csv` (two slashes) parses the name as the host. */
    pathname = url.protocol === 'file:' && url.pathname.length <= 1 ? url.hostname : url.pathname;
  } catch {
    pathname = uri.split(/[?#]/, 1)[0];
  }
  return decodeSegment(path.posix.basename(pathname)).trim();
}

/** Adds a known MIME extension when `name` has none. */
function withMimeExtension(name: string, mimeType: string): string {
  if (path.extname(name)) {
    return name;
  }
  const extension = EXTENSIONS[mimeType.toLowerCase()];
  return extension ? `${name}.${extension}` : name;
}

/** A file name for an MCP file: the URI's own name, given an extension from its type if it has none. */
export function mcpFileName(uri: string | undefined, mimeType: string, fallback: string): string {
  return withMimeExtension(nameFromUri(uri) || fallback, mimeType);
}

/**
 * A resource delivered as a base64 `blob` is a file, whatever its type says. Image blobs keep
 * the image route (vision + saved as an image), so they are not files here.
 */
export function toResourceFileArtifact(resource: ResourceContents): MCPFileArtifact | undefined {
  if (!('blob' in resource) || typeof resource.blob !== 'string' || !resource.blob) {
    return undefined;
  }
  const mimeType = resource.mimeType || FALLBACK_MIME_TYPE;
  if (mimeType.toLowerCase().startsWith('image/')) {
    return undefined;
  }
  return {
    filename: mcpFileName(resource.uri, mimeType, 'mcp-file'),
    mimeType,
    data: resource.blob,
    bytes: Buffer.byteLength(resource.blob, 'base64'),
  };
}

/** Whether the server marked a resource as a file for the user (`MCP_ATTACHMENT_META_KEY`). */
export function isAttachmentResource(resource: ResourceContents): boolean {
  return resource._meta?.[MCP_ATTACHMENT_META_KEY] === true;
}

/** A MIME type without its parameters, lowercased (`text/csv; charset=utf-8` -> `text/csv`). */
export function baseMimeType(mimeType: string | undefined): string {
  return (mimeType ?? '').split(';', 1)[0].trim().toLowerCase();
}

/**
 * A text body offered as a file. The parser cannot see `tars.mcpFiles`, so every text resource
 * with a type (or the server's attachment mark) becomes a candidate, and `processMCPFileOutput`
 * keeps only the types it lists. An untyped one (a plain `read_file`) never is.
 */
export function toTextFileArtifact(
  resource: ResourceContents,
  text: string,
): MCPFileArtifact | undefined {
  const attachment = isAttachmentResource(resource);
  const mimeType = baseMimeType(resource.mimeType) || (attachment ? 'text/plain' : '');
  if (!mimeType) {
    return undefined;
  }
  const buffer = Buffer.from(text, 'utf8');
  return {
    filename: mcpFileName(resource.uri, mimeType, 'mcp-file'),
    mimeType,
    data: buffer.toString('base64'),
    bytes: buffer.byteLength,
    text,
    candidate: true,
    ...(attachment ? { attachment } : {}),
  };
}

export function toAudioFileArtifact(item: AudioContent): MCPFileArtifact | undefined {
  if (typeof item.data !== 'string' || !item.data) {
    return undefined;
  }
  const mimeType = item.mimeType || FALLBACK_MIME_TYPE;
  return {
    filename: mcpFileName(undefined, mimeType, 'mcp-audio'),
    mimeType,
    data: item.data,
    bytes: Buffer.byteLength(item.data, 'base64'),
  };
}

/**
 * A deferred Workflow output-file link (`type: 'resource_link'`) marked with `tars/attachment`
 * and `tars/workflowFile`. Every file type (images included) stays on the `tars_mcp_files` download-card
 * path; `processMCPFileOutput` validates and fetches it only for Workflow MCP tools.
 */
export function toResourceLinkFileArtifact(item: ResourceLink): MCPFileArtifact | undefined {
  const meta = item._meta;
  if (meta?.[MCP_ATTACHMENT_META_KEY] !== true) {
    return undefined;
  }
  const rawPath = meta[MCP_WORKFLOW_FILE_META_KEY];
  if (typeof rawPath !== 'string') {
    return undefined;
  }
  const downloadPath = rawPath.trim();
  if (!downloadPath) {
    return undefined;
  }
  const mimeType = baseMimeType(item.mimeType) || FALLBACK_MIME_TYPE;
  const named =
    typeof item.name === 'string' ? path.posix.basename(item.name.replace(/\\/g, '/')).trim() : '';
  const filename = named
    ? withMimeExtension(named, mimeType)
    : mcpFileName(item.uri, mimeType, 'mcp-file');
  const bytes =
    typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0
      ? Math.trunc(item.size)
      : 0;
  return {
    filename,
    mimeType,
    data: '',
    bytes,
    downloadPath,
    attachment: true,
  };
}

/**
 * A downloaded file carrying its raw bytes. `buffer` is non-enumerable because the artifact also
 * rides the graph state: a checkpoint or `JSON.stringify` would expand a Buffer about 14 times and
 * exhaust the heap on a large file. Spreading the result drops the bytes, so call this last.
 */
export function withFileBuffer(
  file: Omit<MCPFileArtifact, 'buffer' | 'data' | 'bytes' | 'downloadPath'>,
  buffer: Buffer,
): MCPFileArtifact {
  const resolved: MCPFileArtifact = { ...file, data: '', bytes: buffer.byteLength };
  return Object.defineProperty(resolved, 'buffer', { value: buffer, enumerable: false });
}

/**
 * Raw bytes of a file artifact, or `undefined` when a deferred link was not fetched or its bytes
 * were lost to a copy, so it is never mistaken for an empty file.
 */
export function fileArtifactBuffer(file: MCPFileArtifact): Buffer | undefined {
  if (file.downloadPath) {
    return undefined;
  }
  if (Buffer.isBuffer(file.buffer)) {
    return file.buffer;
  }
  if (typeof file.data !== 'string' || (!file.data && file.bytes > 0)) {
    return undefined;
  }
  return Buffer.from(file.data, 'base64');
}

/** The model's line for a returned file, before it is known whether the file is kept. */
export function describeMCPFile(file: MCPFileArtifact): string {
  return `Resource File: ${file.filename} (${file.mimeType}, ${file.bytes} bytes)`;
}
