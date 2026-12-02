import { PermissionBits, ResourceType, TARS_AGENT_OWNERSHIP } from 'librechat-data-provider';
import type { TTarsAgentOwnership } from 'librechat-data-provider';

type IdLike = string | { toString(): string };

export interface TarsOwnershipUser {
  id: string;
  role?: string;
  idOnTheSource?: string | null;
}

export interface TarsOwnershipRow {
  _id?: IdLike | null;
  author?: IdLike | null;
}

export type TarsOwnedRow<T extends TarsOwnershipRow> = T & {
  tars_ownership: TTarsAgentOwnership;
  tars_author_name?: string;
};

export interface TarsAgentOwnershipDeps {
  findAccessibleResources: (params: {
    userId: string;
    role?: string;
    idOnTheSource?: string;
    resourceType: ResourceType;
    requiredPermissions: PermissionBits;
  }) => Promise<IdLike[]>;
  findOwnerContactUsers: (
    ids: string[],
  ) => Promise<Array<{ _id?: IdLike | null; name?: string | null; username?: string | null }>>;
  logger?: { warn: (message: string, ...meta: unknown[]) => void };
}

const idOf = (value: IdLike | null | undefined): string | undefined =>
  value == null ? undefined : String(value);

const displayNameOf = (user: { name?: string | null; username?: string | null }) =>
  user.name?.trim() || user.username?.trim() || undefined;

/**
 * The agents the user reaches through an ACL grant, or `null` when the list already holds only
 * those. `aclIds` is the list's own ACL set; `null` there means the `manage:agents` capability
 * widened the list to every agent, so the grants are read separately.
 */
async function readSharedIds(
  user: TarsOwnershipUser,
  aclIds: string[] | null,
  deps: TarsAgentOwnershipDeps,
): Promise<Set<string> | null> {
  if (aclIds != null) {
    return null;
  }
  try {
    const ids = await deps.findAccessibleResources({
      userId: user.id,
      role: user.role,
      idOnTheSource: user.idOnTheSource ?? undefined,
      resourceType: ResourceType.AGENT,
      requiredPermissions: PermissionBits.VIEW,
    });
    return new Set(ids.map(String));
  } catch (error) {
    deps.logger?.warn('[tars/ownership] Failed to read shared agents', error);
    return new Set();
  }
}

async function readAuthorNames(
  authorIds: string[],
  deps: TarsAgentOwnershipDeps,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (authorIds.length === 0) {
    return names;
  }
  let users: Awaited<ReturnType<TarsAgentOwnershipDeps['findOwnerContactUsers']>> = [];
  try {
    users = await deps.findOwnerContactUsers(authorIds);
  } catch (error) {
    deps.logger?.warn('[tars/ownership] Failed to read agent authors', error);
  }
  for (const user of users) {
    const id = idOf(user._id);
    const name = displayNameOf(user);
    if (id && name) {
      names.set(id, name);
    }
  }
  return names;
}

/**
 * Tags each listed agent with whose it is from the caller's side (`tars_ownership`) and, for
 * agents the caller did not write, the author's name (`tars_author_name`), so the agent
 * pickers can default to the caller's own and label the rest. Without the capability bypass
 * every agent the list holds came through a grant, so nothing extra is read for most users.
 * Never fails the list: an unreadable grant set labels the others' agents `other`, and an
 * unreadable author leaves the name out.
 */
export async function markTarsAgentOwnership<T extends TarsOwnershipRow>(
  agents: T[],
  params: { user: TarsOwnershipUser; aclIds: string[] | null },
  deps: TarsAgentOwnershipDeps,
): Promise<Array<TarsOwnedRow<T>>> {
  if (agents.length === 0) {
    return [];
  }
  const { user, aclIds } = params;
  const foreignAuthors = new Set<string>();
  for (const agent of agents) {
    const author = idOf(agent.author);
    if (author && author !== user.id) {
      foreignAuthors.add(author);
    }
  }

  const [sharedIds, authorNames] = await Promise.all([
    foreignAuthors.size > 0 ? readSharedIds(user, aclIds, deps) : null,
    readAuthorNames([...foreignAuthors], deps),
  ]);

  return agents.map((agent) => {
    const author = idOf(agent.author);
    if (author === user.id) {
      return { ...agent, tars_ownership: TARS_AGENT_OWNERSHIP.mine };
    }
    const id = idOf(agent._id) ?? '';
    const ownership =
      sharedIds == null || sharedIds.has(id)
        ? TARS_AGENT_OWNERSHIP.shared
        : TARS_AGENT_OWNERSHIP.other;
    const authorName = author ? authorNames.get(author) : undefined;
    return {
      ...agent,
      tars_ownership: ownership,
      ...(authorName ? { tars_author_name: authorName } : {}),
    };
  });
}
