import { getExtensionRule, getCustomFileExtension } from 'librechat-data-provider';
import type { TurnFileConsumers, TurnDeliveryRouting } from 'librechat-data-provider';
import type { ProvisionToolContext } from './queued';

/** Dynamic tool context key for what admins wrote about the formats of this turn's code files. */
const FILE_FORMAT_CONTEXT_KEY = 'code_file_formats';

const FILE_FORMAT_CONTEXT_HEADER =
  '# Reading attached file formats\nHow to read these formats in code execution, as set by the administrator:';

export interface FileFormatAgent extends ProvisionToolContext {
  fileConsumers?: TurnFileConsumers;
  deliveryRouting?: TurnDeliveryRouting;
  dynamicToolContextMap?: Record<string, unknown>;
}

/**
 * Tells the model how to read the admin-defined formats its code can open
 * (`fileConfig.extensions[ext].instructions`). Rides beside the list of code files rather than in
 * a file's text: a format that is never read as text needs it most.
 */
export function addFileFormatInstructions(agent: FileFormatAgent): void {
  const rules = agent.deliveryRouting?.fileConfig?.extensions;
  if (!rules || agent.fileConsumers?.executeCode !== true) {
    return;
  }
  /* Keyed by the text: one library often reads several extensions, saved with the same words. */
  const extensionsByInstructions = new Map<string, Set<string>>();
  const collect = (file?: { type?: string; metadata?: { routingMimeType?: string } }): void => {
    const extension = getCustomFileExtension(file?.metadata?.routingMimeType ?? file?.type);
    const instructions = getExtensionRule(rules, extension)?.instructions?.trim();
    if (!extension || !instructions) {
      return;
    }
    const extensions = extensionsByInstructions.get(instructions) ?? new Set<string>();
    extensionsByInstructions.set(instructions, extensions.add(extension));
  };
  agent.provisionState?.codeEnvFiles.forEach(collect);
  agent.tool_resources?.execute_code?.files?.forEach(collect);
  if (extensionsByInstructions.size === 0) {
    return;
  }
  const sections = Array.from(
    extensionsByInstructions,
    ([instructions, extensions]) =>
      `${Array.from(extensions, (extension) => `.${extension}`).join(', ')}:\n${instructions}`,
  );
  agent.dynamicToolContextMap ??= {};
  agent.dynamicToolContextMap[FILE_FORMAT_CONTEXT_KEY] =
    `${FILE_FORMAT_CONTEXT_HEADER}\n\n${sections.join('\n\n')}`;
}
