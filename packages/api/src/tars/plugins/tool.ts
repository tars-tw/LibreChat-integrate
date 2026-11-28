import { logger } from '@librechat/data-schemas';
import { tool } from '@librechat/agents/langchain/tools';
import { Constants, isEphemeralAgentId, tarsPluginNameFromToolName } from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TTarsToolSource, TTarsToolStep } from 'librechat-data-provider';
import type { JsonSchemaType } from '@librechat/data-schemas';
import type { TarsProgressReporter, TarsToolRunConfig } from '~/tars/tools/progress';
import type { TarsPluginManifest, TarsPluginRunResult } from './client';
import type { LangflowToolResult } from '~/tars/langflow/client';
import type { TarsDataFile } from '~/tars/files/sign';
import type { TarsHistoryMessage } from './context';
import {
  TARS_SOURCE_SCOPE_CHAT,
  tarsKnowledgeFileSources,
  TARS_SOURCE_SCOPE_GENERAL,
  TARS_KNOWLEDGE_FILES_NOTE,
} from '~/tars/sources';
import {
  toTarsDataFileRefsContext,
  isAcceptedPluginAttachment,
  toTarsPluginFileRefsContext,
} from '~/tars/files/sign';
import { getTarsPluginManifest, primeTarsPluginManifests, runTarsPluginTool } from './client';
import { langflowToolResult, LANGFLOW_TOOL_RESPONSE_FORMAT } from '~/tars/langflow/client';
import { TARS_NOT_LINKED, tarsPluginToolFailureText } from '~/tars/failure';
import { normalizeJsonSchema, resolveJsonSchemaRefs } from '~/mcp/zod';
import { recordTarsCallUsage } from '~/tars/tools/usage';
import { rewriteTarsAssetLinks } from '~/tars/assets';
import { TarsRequestError } from '~/tars/client';
import { tarsAccessModeOf } from '~/tars/scope';

/** Shape shared with the definition registry, kept local to avoid a runtime import cycle. */
export interface TarsPluginToolDefinition {
  name: string;
  description: string;
  schema: JsonSchemaType;
  toolType: 'builtin';
  responseFormat: typeof LANGFLOW_TOOL_RESPONSE_FORMAT;
}

const toParameters = (manifest: TarsPluginManifest): JsonSchemaType =>
  normalizeJsonSchema(resolveJsonSchemaRefs(manifest.input_schema));

/**
 * A primed plugin as a registry definition, so the definition-only (deferred)
 * load path can advertise it without building the tool instance. Undefined
 * for non-plugin names and for plugins pwc_tars has not loaded.
 */
export function getTarsPluginDefinition(toolName: string): TarsPluginToolDefinition | undefined {
  const pluginName = tarsPluginNameFromToolName(toolName);
  const manifest = pluginName ? getTarsPluginManifest(pluginName) : undefined;
  if (!manifest) {
    return undefined;
  }
  return {
    name: toolName,
    description: manifest.description,
    schema: toParameters(manifest),
    toolType: 'builtin',
    responseFormat: LANGFLOW_TOOL_RESPONSE_FORMAT,
  };
}

export interface TarsPluginToolOptions {
  /** The LibreChat tool name (`tars_plugin_<name>`). */
  toolName: string;
  /** pwc_tars user this tool runs as; absent for an unlinked LibreChat account. */
  tarsUserId?: string;
  /** Active 專用腦 the plugin was switched on for. */
  domainId?: string | number | null;
  /**
   * The agent the turn runs; a saved one names the download links of the files a plugin
   * reads and is the only one named to the plugin.
   */
  agentId?: string | null;
  /** Model the chat turn runs on; a plugin that needs a model inherits it. */
  model?: string;
  librechatUserId?: string;
  /** The user's current message, offered to the plugin as `ctx.question`. */
  question?: string;
  /** The thread's spreadsheets, sent as signed refs pwc_tars turns into `ctx.settings.data_files`. */
  dataFiles?: TarsDataFile[];
  /** Reads the thread's other attachments' text (`ctx.settings.file_input`) when the plugin runs. */
  loadFileInput?: () => Promise<string>;
  /**
   * Every attachment in reach of the turn. A plugin that reads documents as
   * files (`wants_file_attachment`) is sent signed refs to the ones of a type
   * it accepts; other plugins are sent none.
   */
  attachments?: TarsDataFile[];
  /** The ids among `attachments` that came with the message being answered. */
  requestFileIds?: readonly string[];
  /** The conversation the call belongs to; a new chat has none yet. */
  conversationId?: string | null;
  /** Reads the prior turns (`ctx.history`) when the plugin runs; see `loadTarsPluginHistory`. */
  loadHistory?: () => Promise<TarsHistoryMessage[]>;
  /** Relays the progress the tool reports to its card while it runs (host-bound). */
  reportProgress?: TarsProgressReporter;
  /** The request the call's token usage is kept on, for the mirror's totals. */
  auditTraceOwner?: object;
}

const NOT_LINKED = `${TARS_NOT_LINKED}, so plugin tools cannot run.`;

type ArtifactUrl = { url?: string; title?: string } | string;

const toUrlLine = (item: ArtifactUrl): string | undefined => {
  if (typeof item === 'string') {
    return item ? `- ${item}` : undefined;
  }
  if (!item?.url) {
    return undefined;
  }
  return item.title ? `- [${item.title}](${item.url})` : `- ${item.url}`;
};

/**
 * Leads the output of a plugin that ends the turn. Its answer is already on
 * the card, verbatim; a model asked to relay it instead drops the rule trail
 * and has been seen to shift table cells, which is why pwc_tars never lets
 * the model touch it.
 */
const ENDS_TURN_NOTE =
  'The tool has already shown the user its complete answer, verbatim, right above your reply. ' +
  'Do not repeat, summarize or reformat it. Reply with at most two short sentences in the ' +
  "user's language (for example, point to the download link); the output below is for " +
  'follow-up questions only.';

/** A plugin's answer is shown on its card only when it ends the turn and succeeded. */
const presentsAnswer = (result: TarsPluginRunResult): boolean =>
  result.end_turn && !result.is_error && (result.final_text || result.content).trim() !== '';

/**
 * What the model sees. `final_text` is what pwc_tars would show the user when
 * a tool closes the turn by itself; LibreChat cannot end the turn from a tool,
 * so the card shows it (see {@link toTarsPluginStep}) and the model is told
 * not to retell it. The standard artifact keys every
 * pwc_tars host renders (`chart_url`, `file_url`, `urls`) are appended as
 * markdown so the model can pass them on. pwc_tars builds those links from its
 * sys_config `HOST`, so they go through LibreChat's relay like every other
 * generated file.
 */
export function formatTarsPluginResult(
  result: TarsPluginRunResult,
  sources: readonly TTarsToolSource[] = [],
): string {
  const text = (result.final_text || result.content || '').trim();
  if (result.is_error) {
    return `The plugin tool reported an error: ${text || 'unknown error'}`;
  }
  const parts: string[] = [text || '(the tool returned no output)'];
  const { chart_url: chartUrl, file_url: fileUrl, urls } = result.artifacts;
  if (typeof chartUrl === 'string' && chartUrl && !text.includes(chartUrl)) {
    parts.push(`![chart](${chartUrl})`);
  }
  if (typeof fileUrl === 'string' && fileUrl && !text.includes(fileUrl)) {
    parts.push(`[Download](${fileUrl})`);
  }
  if (Array.isArray(urls)) {
    const lines = (urls as ArtifactUrl[]).map(toUrlLine).filter((line): line is string => !!line);
    if (lines.length > 0) {
      parts.push(`Sources:\n${lines.join('\n')}`);
    }
  }
  if (sources.length > 0) {
    parts.push(TARS_KNOWLEDGE_FILES_NOTE);
  }
  const body = rewriteTarsAssetLinks(parts.join('\n\n'));
  return presentsAnswer(result) ? `${ENDS_TURN_NOTE}\n\n${body}` : body;
}

const relayedLink = (type: string, url: unknown): { type: string; url: string }[] =>
  typeof url === 'string' && url ? [{ type, url: rewriteTarsAssetLinks(url) }] : [];

/** The card's view of one run: outcome, generated files, and an `ends_turn` answer. */
export function toTarsPluginStep(
  pluginName: string,
  manifest: Pick<TarsPluginManifest, 'display_name'>,
  result: TarsPluginRunResult,
  sources: TTarsToolSource[] = [],
): TTarsToolStep {
  const { chart_url: chartUrl, file_url: fileUrl } = result.artifacts;
  const links = [...relayedLink('chart', chartUrl), ...relayedLink('file', fileUrl)];
  return {
    tool: pluginName,
    ok: !result.is_error,
    title: manifest.display_name,
    ...(result.summary && { summary: result.summary }),
    ...(links.length > 0 && { links }),
    ...(sources.length > 0 && { sources }),
    ...(presentsAnswer(result) && {
      answer: rewriteTarsAssetLinks((result.final_text || result.content).trim()),
    }),
  };
}

/**
 * Signed refs to the documents a file-reading plugin accepts, split the way
 * pwc_tars' own chat splits them: this message's, then the thread's earlier ones.
 */
export function toTarsPluginAttachmentRefs(
  manifest: Pick<TarsPluginManifest, 'wants_file_attachment' | 'accepted_extensions'>,
  options: Pick<TarsPluginToolOptions, 'attachments' | 'requestFileIds' | 'librechatUserId'>,
): { uploadedFileRefs?: string; earlierFileRefs?: string } {
  if (!manifest.wants_file_attachment) {
    return {};
  }
  const accepted = (options.attachments ?? []).filter((file) =>
    isAcceptedPluginAttachment(file.filename, manifest.accepted_extensions),
  );
  const current = new Set(options.requestFileIds ?? []);
  const sign = (files: TarsDataFile[]) =>
    toTarsPluginFileRefsContext(files, options.librechatUserId) || undefined;
  return {
    uploadedFileRefs: sign(accepted.filter((file) => current.has(file.id))),
    earlierFileRefs: sign(accepted.filter((file) => !current.has(file.id))),
  };
}

/** Attachment text is context, not a precondition: a failed read runs the plugin without it. */
async function readFileInput(
  loadFileInput: TarsPluginToolOptions['loadFileInput'],
): Promise<string | undefined> {
  if (!loadFileInput) {
    return undefined;
  }
  try {
    return (await loadFileInput()) || undefined;
  } catch (error) {
    logger.warn('[tars-plugins] Could not read the attached files; running without them', error);
    return undefined;
  }
}

/** History is context, not a precondition: a failed read runs the plugin without it. */
async function readHistory(
  loadHistory: TarsPluginToolOptions['loadHistory'],
): Promise<TarsHistoryMessage[] | undefined> {
  if (!loadHistory) {
    return undefined;
  }
  try {
    return await loadHistory();
  } catch (error) {
    logger.warn(
      '[tars-plugins] Could not read the conversation history; running without it',
      error,
    );
    return undefined;
  }
}

/**
 * Where a plugin's files were read, which the relay decides downloads from, as for a
 * knowledge search: the saved agent, else 通用腦 or a plain chat.
 */
function sourceScopeOf(options: TarsPluginToolOptions): string {
  if (options.agentId && !isEphemeralAgentId(options.agentId)) {
    return options.agentId;
  }
  return tarsAccessModeOf(options.domainId) ? TARS_SOURCE_SCOPE_GENERAL : TARS_SOURCE_SCOPE_CHAT;
}

/** A chat's first message carries the `new` placeholder, which names no conversation. */
/** A saved agent's id; a plain model chat runs under an ephemeral agent, which owns nothing. */
const toSavedAgentId = (agentId: string | null | undefined): string | undefined =>
  agentId && !isEphemeralAgentId(agentId) ? agentId : undefined;

const toConversationId = (conversationId: string | null | undefined): string | undefined =>
  conversationId && conversationId !== Constants.NEW_CONVO ? conversationId : undefined;

function toErrorMessage(error: unknown): string {
  if (error instanceof TarsRequestError && error.serverMessage) {
    return error.serverMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * One pwc_tars plugin (`tars_tool_sdk`) as a native LibreChat tool. The
 * schema is the plugin's own pydantic input model, so the model fills exactly
 * the arguments the plugin author declared; pwc_tars runs it and LibreChat
 * relays the output back into the agent loop. Undefined when pwc_tars no
 * longer lists the plugin — the caller skips it rather than equipping a stub.
 */
export async function createTarsPluginTool(
  options: TarsPluginToolOptions,
): Promise<DynamicStructuredTool | undefined> {
  const pluginName = tarsPluginNameFromToolName(options.toolName);
  if (!pluginName) {
    return undefined;
  }
  let manifest: TarsPluginManifest | undefined;
  try {
    manifest = (await primeTarsPluginManifests()).get(pluginName);
  } catch (error) {
    logger.warn(
      `[tars-plugins] Could not list pwc_tars tools; "${pluginName}" not equipped`,
      error,
    );
    return undefined;
  }
  if (!manifest) {
    logger.warn(`[tars-plugins] "${pluginName}" is not loaded by pwc_tars; not equipped`);
    return undefined;
  }
  const { tarsUserId } = options;

  return tool(
    async (
      input: Record<string, unknown>,
      config?: TarsToolRunConfig,
    ): Promise<LangflowToolResult> => {
      if (!tarsUserId) {
        return langflowToolResult(NOT_LINKED);
      }
      try {
        const result = await runTarsPluginTool(pluginName, {
          inputs: input,
          question: options.question,
          tarsUserId,
          domainId: options.domainId,
          agentId: toSavedAgentId(options.agentId),
          model: options.model,
          dataFileRefs: toTarsDataFileRefsContext(options.dataFiles, options.librechatUserId),
          fileInput: await readFileInput(options.loadFileInput),
          ...toTarsPluginAttachmentRefs(manifest, options),
          conversationId: toConversationId(options.conversationId),
          history: await readHistory(options.loadHistory),
          librechatUserId: options.librechatUserId,
          onProgress: (message) => options.reportProgress?.(message, config),
          signal: config?.signal,
        });
        recordTarsCallUsage(options.auditTraceOwner, config, result.tokens);
        const sources = tarsKnowledgeFileSources(result.artifacts, sourceScopeOf(options));
        return langflowToolResult(formatTarsPluginResult(result, sources), {
          trace: [],
          step: toTarsPluginStep(pluginName, manifest, result, sources),
        });
      } catch (error) {
        return langflowToolResult(
          tarsPluginToolFailureText(manifest.display_name, toErrorMessage(error)),
        );
      }
    },
    {
      name: options.toolName,
      description: manifest.description,
      schema: toParameters(manifest),
      responseFormat: LANGFLOW_TOOL_RESPONSE_FORMAT,
    },
  ) as unknown as DynamicStructuredTool;
}
