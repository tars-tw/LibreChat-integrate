import {
  FileContext,
  EToolResources,
  savedAgentIdOf,
  fileTypeGroupRule,
  fileExtensionPattern,
  GENERATED_FILE_CONTEXTS,
  normalizeFileExtensions,
} from 'librechat-data-provider';
import type { FileOrigin, FileTypeGroup, TFileAgent } from 'librechat-data-provider';
import type { FilterQuery, Model } from 'mongoose';
import type { IAgent, IConversation, IMongoFile } from '~/types';

export type FileLibraryFilter = {
  origin?: FileOrigin;
  type?: FileTypeGroup;
  hideIntermediate?: boolean;
  /** Overrides `DEFAULT_INTERMEDIATE_FILE_EXTENSIONS` (`interface.fileIntermediateExtensions`). */
  intermediateExtensions?: readonly string[];
};

export type FileLibraryClauses = {
  /** Every clause to add: `scope` plus the intermediate exclusion. */
  clauses: FilterQuery<IMongoFile>[];
  /** The origin and type clauses alone. */
  scope: FilterQuery<IMongoFile>[];
  /** Matches what `hideIntermediate` left out, to count it; absent when nothing is hidden. */
  hidden?: FilterQuery<IMongoFile>;
};

export type FileAgentRef = {
  file_id: string;
  context?: string | null;
  conversationId?: string | null;
  agent_id?: string | null;
};

const generatedContexts = [...GENERATED_FILE_CONTEXTS];
const AGENT_RESOURCE_KEYS = [
  EToolResources.file_search,
  EToolResources.execute_code,
  EToolResources.context,
  EToolResources.image_edit,
  EToolResources.ocr,
] as const;

function typeGroupClause(group: FileTypeGroup): FilterQuery<IMongoFile> {
  const rule = fileTypeGroupRule(group);
  const extensions = fileExtensionPattern([...rule.extensions]);
  return {
    $or: [
      { type: { $regex: rule.mime, $options: 'i' } },
      ...(extensions ? [{ filename: { $regex: extensions, $options: 'i' } }] : []),
    ],
  };
}

/** The extra `$and` clauses a file library filter adds to an owner-scoped file query. */
export function buildFileLibraryClauses({
  origin,
  type,
  hideIntermediate,
  intermediateExtensions,
}: FileLibraryFilter): FileLibraryClauses {
  const scope: FilterQuery<IMongoFile>[] = [];
  if (origin === 'generated') {
    scope.push({ context: { $in: generatedContexts } });
  } else if (origin === 'uploaded') {
    scope.push({ context: { $nin: generatedContexts } });
  }
  if (type) {
    scope.push(typeGroupClause(type));
  }
  const pattern = hideIntermediate
    ? fileExtensionPattern(normalizeFileExtensions(intermediateExtensions))
    : null;
  if (!pattern) {
    return { clauses: scope, scope };
  }
  const hidden: FilterQuery<IMongoFile> = {
    context: { $in: generatedContexts },
    filename: { $regex: pattern, $options: 'i' },
  };
  return { clauses: [...scope, { $nor: [hidden] }], scope, hidden };
}

export interface FileLibraryMethods {
  getFileAgents(params: {
    userId: string;
    files: readonly FileAgentRef[];
  }): Promise<Record<string, TFileAgent>>;
}

export function createFileLibraryMethods(mongoose: typeof import('mongoose')): FileLibraryMethods {
  /**
   * Names the saved agent behind each file, for the library's badge: the agent recorded at
   * upload, else the agent of the conversation a tool wrote the file in, else (for agent
   * builder uploads from before the field existed) the agent whose resources hold it.
   * Ephemeral chats and deleted agents name nothing.
   */
  async function getFileAgents({
    userId,
    files,
  }: {
    userId: string;
    files: readonly FileAgentRef[];
  }): Promise<Record<string, TFileAgent>> {
    const Conversation = mongoose.models.Conversation as Model<IConversation> | undefined;
    const Agent = mongoose.models.Agent as Model<IAgent> | undefined;
    if (!Agent || files.length === 0) {
      return {};
    }

    const conversationIds = new Set<string>();
    const legacyAgentFileIds: string[] = [];
    for (const file of files) {
      if (savedAgentIdOf(file.agent_id)) {
        continue;
      }
      if (file.conversationId) {
        conversationIds.add(file.conversationId);
      } else if (file.context === FileContext.agents) {
        legacyAgentFileIds.push(file.file_id);
      }
    }

    const [conversations, holders] = await Promise.all([
      conversationIds.size > 0 && Conversation
        ? Conversation.find(
            { user: userId, conversationId: { $in: [...conversationIds] } },
            { conversationId: 1, agent_id: 1 },
          ).lean<Array<Pick<IConversation, 'conversationId' | 'agent_id'>>>()
        : Promise.resolve([]),
      legacyAgentFileIds.length > 0
        ? Agent.find(
            {
              $or: AGENT_RESOURCE_KEYS.map((key) => ({
                [`tool_resources.${key}.file_ids`]: { $in: legacyAgentFileIds },
              })),
            },
            { id: 1, tool_resources: 1 },
          ).lean<Array<Pick<IAgent, 'id' | 'tool_resources'>>>()
        : Promise.resolve([]),
    ]);

    const conversationAgents = new Map<string, string>();
    for (const conversation of conversations) {
      const agentId = savedAgentIdOf(conversation.agent_id);
      if (agentId) {
        conversationAgents.set(conversation.conversationId, agentId);
      }
    }
    const holderOf = new Map<string, string>();
    const legacy = new Set(legacyAgentFileIds);
    for (const agent of holders) {
      for (const key of AGENT_RESOURCE_KEYS) {
        for (const fileId of agent.tool_resources?.[key]?.file_ids ?? []) {
          if (legacy.has(fileId) && !holderOf.has(fileId)) {
            holderOf.set(fileId, agent.id);
          }
        }
      }
    }

    const agentOf = new Map<string, string>();
    for (const file of files) {
      const agentId =
        savedAgentIdOf(file.agent_id) ??
        conversationAgents.get(file.conversationId ?? '') ??
        holderOf.get(file.file_id);
      if (agentId) {
        agentOf.set(file.file_id, agentId);
      }
    }
    if (agentOf.size === 0) {
      return {};
    }

    const named = await Agent.find(
      { id: { $in: [...new Set(agentOf.values())] } },
      { id: 1, name: 1 },
    ).lean<Array<Pick<IAgent, 'id' | 'name'>>>();
    const names = new Map(named.filter((agent) => agent.name).map((a) => [a.id, a.name ?? '']));

    const result: Record<string, TFileAgent> = {};
    for (const [fileId, agentId] of agentOf) {
      const name = names.get(agentId);
      if (name) {
        result[fileId] = { id: agentId, name };
      }
    }
    return result;
  }

  return { getFileAgents };
}
