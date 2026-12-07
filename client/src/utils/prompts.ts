import { specialVariables, isLibreChatUserVar } from 'librechat-data-provider';
import type { TPromptGroup, TTarsPrompt } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { getResponseErrorCode } from './errors';

export const wrapVariable = (variable: string) => `{{${variable}}}`;

export const extractUniqueVariables = (text: string): string[] => {
  const regex = /{{(.*?)}}/g;
  let match: RegExpExecArray | null;
  const variables = new Set<string>();
  while ((match = regex.exec(text)) !== null) {
    variables.add(match[1]);
  }
  return Array.from(variables);
};

export type PromptVariable = {
  /** The placeholder as written, braces included: what a filled-in value replaces. */
  token: string;
  /** The field's label; a special variable's lowercase key. */
  name: string;
  kind: 'text' | 'select' | 'special';
  /** A `select`'s choices, from `{{name:option1|option2}}`; the user may still type their own. */
  options: string[];
};

/**
 * Matches the way `replaceSpecialVars` resolves them: case and surrounding spaces ignored, and
 * allowlisted `LIBRECHAT_USER_*` placeholders included.
 */
export const isSpecialVariable = (variable: string): boolean =>
  Object.prototype.hasOwnProperty.call(specialVariables, variable.trim().toLowerCase()) ||
  isLibreChatUserVar(variable);

export const parsePromptVariable = (variable: string): PromptVariable => {
  const token = wrapVariable(variable);
  const content = variable.trim();
  if (isSpecialVariable(content)) {
    return { token, name: content.toLowerCase(), kind: 'special', options: [] };
  }
  const colonIndex = content.indexOf(':');
  if (colonIndex > 0) {
    const options = content
      .slice(colonIndex + 1)
      .split('|')
      .map((option) => option.trim())
      .filter(Boolean);
    if (options.length > 1) {
      return { token, name: content.slice(0, colonIndex).trim(), kind: 'select', options };
    }
  }
  return { token, name: content, kind: 'text', options: [] };
};

/**
 * The variables a user fills in before a prompt is used, in order of first appearance.
 * Special variables are left out: `insertPrompt` / `submitPrompt` fill them in.
 */
export const extractPromptFields = (text: string): PromptVariable[] =>
  extractUniqueVariables(text).reduce<PromptVariable[]>((fields, variable) => {
    const parsed = parsePromptVariable(variable);
    if (parsed.kind !== 'special' && parsed.name) {
      fields.push(parsed);
    }
    return fields;
  }, []);

/** Puts each value in place of its token, literally; a field left empty leaves nothing behind. */
export const fillPromptFields = (
  text: string,
  entries: { token: string; value?: string }[],
): string => entries.reduce((acc, { token, value }) => acc.split(token).join(value ?? ''), text);

/** Whether the text has any variable the user fills in (special variables excluded). */
export const detectVariables = (text: string): boolean => extractPromptFields(text).length > 0;

export const extractVariableInfo = (text: string) => {
  const regex = /{{(.*?)}}/g;
  let match: RegExpExecArray | null;
  const allVariables: string[] = [];
  const uniqueVariables: string[] = [];
  const repeatedVariables: Set<string> = new Set();
  const variableCount: Map<string, number> = new Map();
  const variableIndexMap: Map<string, number> = new Map();

  while ((match = regex.exec(text)) !== null) {
    const variable = match[1];
    allVariables.push(variable);

    const count = variableCount.get(variable) ?? 0;
    variableCount.set(variable, count + 1);

    if (count > 0) {
      repeatedVariables.add(variable);
    } else {
      uniqueVariables.push(variable);
      variableIndexMap.set(variable, uniqueVariables.length - 1);
    }
  }

  return {
    allVariables,
    uniqueVariables,
    repeatedVariables,
    variableIndexMap,
  };
};

export function formatDateTime(dateTimeString: string) {
  const date = new Date(dateTimeString);

  const month = date.getMonth() + 1;
  const day = date.getDate();
  const year = date.getFullYear();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();

  const formattedMinutes = minutes.toString().padStart(2, '0');
  const formattedSeconds = seconds.toString().padStart(2, '0');

  const ampm = hours >= 12 ? 'PM' : 'AM';

  const formattedHours = hours % 12 || 12;

  const formattedDate = `${month}/${day}/${year}`;
  const formattedTime = `${formattedHours}:${formattedMinutes}:${formattedSeconds} ${ampm}`;

  return `${formattedDate}, ${formattedTime}`;
}

/**
 * `VariableForm` and the slash-command picker are shaped around a LibreChat
 * prompt group; a pwc_tars prompt has no group, so it is adapted here. The
 * absent `_id` is deliberate — it keeps them from recording usage against a
 * non-existent LibreChat group.
 */
export const tarsPromptAsGroup = (prompt: TTarsPrompt): TPromptGroup =>
  ({
    name: prompt.name,
    category: prompt.category ?? '',
    productionPrompt: { prompt: prompt.content },
  }) as TPromptGroup;

export const mapPromptGroups = (groups: TPromptGroup[]): Record<string, TPromptGroup> => {
  return groups.reduce(
    (acc, group) => {
      if (!group._id) {
        return acc;
      }
      acc[group._id] = group;
      return acc;
    },
    {} as Record<string, TPromptGroup>,
  );
};

/**
 * Maps a failed prompt mutation to a localized toast message. The server rejects a write
 * to an externally managed (e.g. Langfuse) prompt group with `{ code: 'read_only' }`
 * (`packages/api/src/prompts/handlers.ts`); every other failure keeps the caller's
 * existing generic message.
 */
export const getPromptMutationErrorKey = (
  error: unknown,
  fallbackKey: TranslationKeys,
): TranslationKeys => {
  const code = getResponseErrorCode<'read_only'>(error);
  return code === 'read_only' ? 'com_ui_prompt_read_only_error' : fallbackKey;
};
