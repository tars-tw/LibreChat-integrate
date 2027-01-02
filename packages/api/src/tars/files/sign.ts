import { createHmac, timingSafeEqual } from 'crypto';

/** Where pwc_tars downloads the spreadsheets its data tools read. */
export const TARS_FILE_ROUTE = '/api/tars/files';

/**
 * What a signed reference may fetch: `data` is pwc_tars's spreadsheet tools,
 * `workflow` the attachments a Langflow flow reads, `plugin` the documents a
 * pwc_tars plugin tool asked for (`wants_file_attachment`), `mcp` the attachment
 * an OpenAPI / custom API tool's file field names. The scope is part of the
 * signature, so a spreadsheet reference can never be replayed for a PDF.
 */
export type TarsFileScope = 'data' | 'workflow' | 'plugin' | 'mcp';

const SCOPES: readonly TarsFileScope[] = ['data', 'workflow', 'plugin', 'mcp'];

/** The scope a reference's `s` parameter names; null for one this route does not serve. */
export function toTarsFileScope(value: string): TarsFileScope | null {
  if (!value) {
    return 'data';
  }
  return SCOPES.find((scope) => scope === value) ?? null;
}

/** `mcp_grant` signs what travels in a tool call's arguments; it never opens the download route. */
type SignatureContext = TarsFileScope | 'mcp_grant';

const SIGNATURE_CONTEXTS: Record<SignatureContext, string> = {
  data: 'librechat-tars-data-file',
  workflow: 'librechat-tars-workflow-file',
  plugin: 'librechat-tars-plugin-file',
  mcp: 'librechat-tars-mcp-file',
  mcp_grant: 'librechat-tars-mcp-grant',
};
/**
 * pwc_tars fetches a file while it binds the tool call, seconds after the
 * reference is signed, and caches it from then on; the window only has to
 * cover a slow first download.
 */
const REF_TTL_SECONDS = 10 * 60;

const SPREADSHEET_EXTENSIONS = new Set(['csv', 'xlsx', 'xls']);

/**
 * What Langflow turns into model input: its `IMG_FILE_TYPES` as images and its
 * `TEXT_FILE_TYPES` (pdf / docx parsed, the rest read as text). Anything else
 * a flow would silently skip, so it is never sent.
 */
const WORKFLOW_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'bmp',
  'pdf',
  'docx',
  'txt',
  'md',
  'mdx',
  'csv',
  'json',
  'yaml',
  'yml',
  'xml',
  'html',
  'htm',
  'py',
  'sh',
  'sql',
  'js',
  'ts',
  'tsx',
]);

/**
 * Excel workbooks a flow reads through langflow_tars's Excel 資料分析 tools rather than as
 * model input, so they go only while `tars.workflowFiles.spreadsheets` is on (the default).
 * CSV is text Langflow reads either way, so it is in {@link WORKFLOW_EXTENSIONS}.
 */
const WORKFLOW_SPREADSHEET_EXTENSIONS = new Set(['xlsx', 'xls']);

/** Which optional attachment kinds a flow may receive. */
export interface WorkflowAttachmentOptions {
  /** `tars.workflowFiles.spreadsheets`: Excel workbooks too. */
  spreadsheets?: boolean;
}

/**
 * The document types a plugin tool may be handed as the file itself. A plugin
 * names the types it reads (`accepted_extensions`); only the ones listed here
 * are ever signed or served, whatever a plugin asks for. `1` is a ViewDraw
 * schematic or symbol file (`page3.1`, `nand2.sym.1`), plain text.
 */
const PLUGIN_ATTACHMENT_EXTENSIONS = new Set(['pdf', '1']);

/** A LibreChat upload the pwc_tars data tools can query. */
export interface TarsDataFile {
  /** LibreChat `file_id`. */
  id: string;
  filename: string;
}

/** What pwc_tars receives as `data_file_refs`: the path is appended to its own LibreChat origin. */
export interface TarsDataFileRef extends TarsDataFile {
  path: string;
}

export interface TarsFileSignature {
  scope?: TarsFileScope;
  fileId: string;
  userId: string;
  expires: number;
  signature: string;
}

function hasExtension(filename: string | null | undefined, extensions: Set<string>): boolean {
  if (!filename) {
    return false;
  }
  const dot = filename.lastIndexOf('.');
  return dot >= 0 && extensions.has(filename.slice(dot + 1).toLowerCase());
}

export function isTarsSpreadsheet(filename: string | null | undefined): boolean {
  return hasExtension(filename, SPREADSHEET_EXTENSIONS);
}

/** Whether this attachment is an Excel workbook, which flows receive only when enabled. */
export function isWorkflowSpreadsheet(filename: string | null | undefined): boolean {
  return hasExtension(filename, WORKFLOW_SPREADSHEET_EXTENSIONS);
}

/** Whether a Langflow flow can read this attachment. */
export function isWorkflowAttachment(
  filename: string | null | undefined,
  { spreadsheets = false }: WorkflowAttachmentOptions = {},
): boolean {
  return (
    hasExtension(filename, WORKFLOW_EXTENSIONS) || (spreadsheets && isWorkflowSpreadsheet(filename))
  );
}

/** Whether a plugin tool can be handed this attachment as a file. */
export function isPluginAttachment(filename: string | null | undefined): boolean {
  return hasExtension(filename, PLUGIN_ATTACHMENT_EXTENSIONS);
}

/** Whether `filename` is a plugin attachment of one of the types the plugin reads. */
export function isAcceptedPluginAttachment(
  filename: string | null | undefined,
  acceptedExtensions: readonly string[] | null | undefined,
): boolean {
  if (!acceptedExtensions?.length || !isPluginAttachment(filename)) {
    return false;
  }
  return hasExtension(filename, new Set(acceptedExtensions.map((ext) => ext.toLowerCase())));
}

/** Whether a reference signed for `scope` may serve this file. */
export function isServableInScope(
  scope: TarsFileScope,
  filename: string | null | undefined,
  options?: WorkflowAttachmentOptions,
): boolean {
  if (scope === 'mcp') {
    return true;
  }
  if (scope === 'plugin') {
    return isPluginAttachment(filename);
  }
  return scope === 'workflow'
    ? isWorkflowAttachment(filename, options)
    : isTarsSpreadsheet(filename);
}

function sign(
  context: SignatureContext,
  fileId: string,
  userId: string,
  expires: number,
): string | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return null;
  }
  return createHmac('sha256', secret)
    .update(`${SIGNATURE_CONTEXTS[context]}:${fileId}:${userId}:${expires}`)
    .digest('base64url');
}

/**
 * Short-lived references to the user's own files. The signature binds the file
 * to its owner and scope, so the download route can scope its lookup without a
 * session; nothing is returned when `JWT_SECRET` is unset.
 */
export function signTarsFileRefs(
  files: readonly TarsDataFile[],
  userId: string,
  scope: TarsFileScope,
  now: number = Date.now(),
): TarsDataFileRef[] {
  const expires = Math.floor(now / 1000) + REF_TTL_SECONDS;
  const refs: TarsDataFileRef[] = [];
  for (const file of files) {
    const signature = sign(scope, file.id, userId, expires);
    if (!signature) {
      return [];
    }
    const query = new URLSearchParams({ u: userId, exp: String(expires), sig: signature });
    if (scope !== 'data') {
      query.set('s', scope);
    }
    refs.push({
      id: file.id,
      filename: file.filename,
      path: `${TARS_FILE_ROUTE}/${encodeURIComponent(file.id)}?${query.toString()}`,
    });
  }
  return refs;
}

/** References for pwc_tars's spreadsheet tools. */
export function signTarsDataFileRefs(
  files: readonly TarsDataFile[],
  userId: string,
  now: number = Date.now(),
): TarsDataFileRef[] {
  return signTarsFileRefs(files, userId, 'data', now);
}

/** The `data_file_refs` context value pwc_tars's data tools and plugins take, or `''` for none. */
export function toTarsDataFileRefsContext(
  files: readonly TarsDataFile[] | null | undefined,
  userId: string | undefined,
): string {
  if (!files?.length || !userId) {
    return '';
  }
  const refs = signTarsDataFileRefs(files, userId);
  return refs.length ? JSON.stringify(refs) : '';
}

/** The plugin-attachment refs a plugin's `*_file_refs` settings take, or `''` for none. */
export function toTarsPluginFileRefsContext(
  files: readonly TarsDataFile[] | null | undefined,
  userId: string | undefined,
): string {
  if (!files?.length || !userId) {
    return '';
  }
  const refs = signTarsFileRefs(files, userId, 'plugin');
  return refs.length ? JSON.stringify(refs) : '';
}

/** When a signature stops being valid, and the signature itself. */
export interface TarsFileGrant {
  expires: number;
  signature: string;
}

/**
 * Permission for the pwc_tars MCP gateway to hand out this file, or null when `JWT_SECRET` is
 * unset. It names the file in a tool call's arguments, which only the gateway can turn into a
 * download reference, so an MCP server that is not the gateway gains nothing from it.
 */
export function signTarsFileGrant(
  fileId: string,
  userId: string,
  now: number = Date.now(),
): TarsFileGrant | null {
  const expires = Math.floor(now / 1000) + REF_TTL_SECONDS;
  const signature = sign('mcp_grant', fileId, userId, expires);
  return signature ? { expires, signature } : null;
}

function verify(
  context: SignatureContext,
  { fileId, userId, expires, signature }: Omit<TarsFileSignature, 'scope'>,
  now: number,
): boolean {
  if (!fileId || !userId || !Number.isSafeInteger(expires) || expires * 1000 < now) {
    return false;
  }
  const expected = sign(context, fileId, userId, expires);
  if (!expected || !signature) {
    return false;
  }
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export function verifyTarsFileGrant(
  grant: Omit<TarsFileSignature, 'scope'>,
  now: number = Date.now(),
): boolean {
  return verify('mcp_grant', grant, now);
}

export function verifyTarsFileSignature(
  { scope = 'data', ...signature }: TarsFileSignature,
  now: number = Date.now(),
): boolean {
  if (!SCOPES.includes(scope)) {
    return false;
  }
  return verify(scope, signature, now);
}
