import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import {
  tarsConfigSchema,
  isWorkflowMcpServerName,
  TARS_WORKFLOW_FILES_ARGUMENT,
} from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TTarsWorkflowFilesConfig } from 'librechat-data-provider';
import type { TarsDataFile, TarsDataFileRef } from '~/tars/files/sign';
import type { TarsToolRunConfig } from '~/tars/tools/progress';
import type { TarsTurnFiles } from '~/tars/files/turn';
import { isWorkflowAttachment, isWorkflowSpreadsheet, signTarsFileRefs } from '~/tars/files/sign';

const DEFAULTS: TTarsWorkflowFilesConfig = tarsConfigSchema.parse({}).workflowFiles;

const LOG_TAG = '[langflow/files]';

type WorkflowToolFunc = DynamicStructuredTool['func'];
type WorkflowToolInput = Parameters<WorkflowToolFunc>[0];

/** The fields of a loaded tool this module reads; MCP tools carry `mcp` and their server's name. */
export interface WorkflowToolCandidate {
  name?: string;
  mcp?: boolean;
  mcpRawServerName?: string;
  func?: WorkflowToolFunc;
}

export interface WorkflowFilesSource {
  /** The turn's attachments, read when a flow is called; undefined while unresolved. */
  getTurnFiles: () => TarsTurnFiles | undefined;
  /** The requesting user, who owns every turn file. */
  userId: string | undefined;
  /** `tars.workflowFiles` from librechat.yaml; the schema defaults when unset. */
  config?: Partial<TTarsWorkflowFilesConfig>;
}

/** Why an attachment in reach of the turn was not sent to the flow. */
export type WorkflowFileSkipReason =
  | 'unsupported_type'
  | 'spreadsheets_disabled'
  | 'over_max_files';

export interface WorkflowFileSkip {
  file: TarsDataFile;
  reason: WorkflowFileSkipReason;
}

export interface WorkflowFileSelection {
  files: TarsDataFile[];
  skipped: WorkflowFileSkip[];
}

/**
 * A workflow reference plus the tool call it was minted for, also on the path as `c` (unsigned,
 * read by the download route's log only). Langflow ignores keys it does not know, and logs `call`
 * on every line about the call, so one id follows a file from LibreChat through the download and
 * the flow's Excel 資料分析 tools.
 */
export interface WorkflowFileRef extends TarsDataFileRef {
  call: string;
}

function skipReasonOf(
  file: TarsDataFile,
  spreadsheets: boolean,
): WorkflowFileSkipReason | undefined {
  if (isWorkflowAttachment(file.filename, { spreadsheets })) {
    return undefined;
  }
  return isWorkflowSpreadsheet(file.filename) ? 'spreadsheets_disabled' : 'unsupported_type';
}

/**
 * The turn's attachments a flow can read, the message being answered first, capped, plus the
 * ones left out and why.
 */
export function selectWorkflowFiles(
  turnFiles: TarsTurnFiles | undefined,
  maxFiles: number,
  { spreadsheets = false }: { spreadsheets?: boolean } = {},
): WorkflowFileSelection {
  const files: TarsDataFile[] = [];
  const skipped: WorkflowFileSkip[] = [];
  for (const file of turnFiles?.attachments ?? []) {
    const reason = skipReasonOf(file, spreadsheets);
    if (reason) {
      skipped.push({ file, reason });
    } else if (files.length >= maxFiles) {
      skipped.push({ file, reason: 'over_max_files' });
    } else {
      files.push(file);
    }
  }
  return { files, skipped };
}

/**
 * The tool arguments with the reserved files argument set to `refs`. Whatever the model put
 * there is dropped: only LibreChat names the files a flow may fetch.
 */
export function withWorkflowFiles(
  args: WorkflowToolInput,
  refs: readonly TarsDataFileRef[],
): WorkflowToolInput {
  if (args == null || typeof args !== 'object' || Array.isArray(args)) {
    return args;
  }
  const { [TARS_WORKFLOW_FILES_ARGUMENT]: _ignored, ...rest } = args as Record<string, unknown>;
  return refs.length > 0 ? { ...rest, [TARS_WORKFLOW_FILES_ARGUMENT]: refs } : rest;
}

const isWorkflowTool = (tool: WorkflowToolCandidate): boolean =>
  tool.mcp === true &&
  isWorkflowMcpServerName(tool.mcpRawServerName) &&
  typeof tool.func === 'function';

/** Matches `route.ts` (`LOG_TOKEN`) and `langflow_tars` (`_CALL_ID`) so log correlation never drops to `-`. */
const CALL_ID_TOKEN = /^[\w.:-]{1,128}$/;

const describeFile = ({ id, filename }: TarsDataFile): string =>
  `${id}:${typeof filename === 'string' ? filename.replace(/[\r\n]+/g, ' ') : ''}`;

const describeSkip = ({ file, reason }: WorkflowFileSkip): string =>
  `${describeFile(file)}(${reason})`;

/** The tool call's id as the agent run hands it to the tool, else a fresh one for the logs. */
function callIdOf(runConfig: unknown): string {
  const id = (runConfig as TarsToolRunConfig | undefined)?.toolCall?.id;
  return typeof id === 'string' && CALL_ID_TOKEN.test(id) ? id : randomUUID();
}

interface CallLogContext {
  call: string;
  tool: WorkflowToolCandidate;
  userId: string;
}

function logSelection(
  { call, tool, userId }: CallLogContext,
  { files, skipped }: WorkflowFileSelection,
  sent: number,
): void {
  if (files.length === 0 && skipped.length === 0) {
    return;
  }
  const head = `${LOG_TAG} call=${call} tool=${tool.name} server=${tool.mcpRawServerName} user=${userId}`;
  if (files.length > 0 && sent === 0) {
    logger.error(
      `${head} could not sign ${files.length} attachment(s): JWT_SECRET is not set; the flow runs without them`,
    );
  }
  if (sent > 0) {
    logger.info(`${head} sending ${sent} attachment(s): ${files.map(describeFile).join(', ')}`);
  }
  if (skipped.length > 0) {
    logger.warn(
      `${head} left out ${skipped.length} attachment(s): ${skipped.map(describeSkip).join(', ')}`,
    );
  }
}

/**
 * Sends the turn's attachments with every Workflow tool call. The model's arguments are already
 * validated when `func` runs, so the reserved argument reaches Langflow without ever entering the
 * schema the model sees. Langflow downloads the files only for a flow that opted in.
 */
export function attachWorkflowFiles(
  tools: readonly WorkflowToolCandidate[],
  { getTurnFiles, userId, config }: WorkflowFilesSource,
): void {
  const enabled = config?.enabled ?? DEFAULTS.enabled;
  const maxFiles = config?.maxFiles ?? DEFAULTS.maxFiles;
  const spreadsheets = config?.spreadsheets ?? DEFAULTS.spreadsheets;
  if (!enabled || !userId) {
    return;
  }
  for (const tool of tools) {
    if (!isWorkflowTool(tool)) {
      continue;
    }
    const invoke = tool.func as WorkflowToolFunc;
    tool.func = (input, runManager, runConfig) => {
      const call = callIdOf(runConfig);
      let refs: WorkflowFileRef[] = [];
      try {
        const selection = selectWorkflowFiles(getTurnFiles(), maxFiles, { spreadsheets });
        refs =
          selection.files.length > 0
            ? signTarsFileRefs(selection.files, userId, 'workflow').map((ref) => ({
                ...ref,
                path: `${ref.path}&c=${encodeURIComponent(call)}`,
                call,
              }))
            : [];
        logSelection({ call, tool, userId }, selection, refs.length);
      } catch (error) {
        logger.error(
          `${LOG_TAG} call=${call} tool=${tool.name} server=${tool.mcpRawServerName} user=${userId} could not attach files; running without them`,
          error,
        );
        refs = [];
      }
      return invoke(withWorkflowFiles(input, refs), runManager, runConfig);
    };
  }
}
