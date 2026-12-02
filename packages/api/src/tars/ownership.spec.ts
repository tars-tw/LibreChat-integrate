import { PermissionBits, ResourceType } from 'librechat-data-provider';
import type { TarsAgentOwnershipDeps } from './ownership';
import { markTarsAgentOwnership } from './ownership';

const ME = 'user-me';
const CHRIS = 'user-chris';
const WENDY = 'user-wendy';

const users = [
  { _id: CHRIS, name: 'Chris', username: 'chris' },
  { _id: WENDY, name: '  ', username: 'wendy' },
];

function createDeps(sharedIds: string[] = []) {
  const findAccessibleResources = jest.fn<
    ReturnType<TarsAgentOwnershipDeps['findAccessibleResources']>,
    Parameters<TarsAgentOwnershipDeps['findAccessibleResources']>
  >(async () => sharedIds);
  const findOwnerContactUsers = jest.fn<
    ReturnType<TarsAgentOwnershipDeps['findOwnerContactUsers']>,
    Parameters<TarsAgentOwnershipDeps['findOwnerContactUsers']>
  >(async (ids) => users.filter((user) => ids.includes(user._id)));
  const warn = jest.fn();
  return {
    deps: { findAccessibleResources, findOwnerContactUsers, logger: { warn } },
    findAccessibleResources,
    findOwnerContactUsers,
    warn,
  };
}

const agents = [
  { _id: 'a-mine', id: 'agent_mine', author: ME },
  { _id: 'a-shared', id: 'agent_shared', author: CHRIS },
  { _id: 'a-other', id: 'agent_other', author: WENDY },
];

describe('markTarsAgentOwnership', () => {
  it('labels every foreign agent shared when the list came from grants alone', async () => {
    const { deps, findAccessibleResources } = createDeps();
    const result = await markTarsAgentOwnership(
      agents.slice(0, 2),
      { user: { id: ME }, aclIds: ['a-mine', 'a-shared'] },
      deps,
    );

    expect(result.map((agent) => agent.tars_ownership)).toEqual(['mine', 'shared']);
    expect(result[0]).not.toHaveProperty('tars_author_name');
    expect(result[1].tars_author_name).toBe('Chris');
    expect(findAccessibleResources).not.toHaveBeenCalled();
  });

  it('reads the grants when the capability widened the list, splitting shared from other', async () => {
    const { deps, findAccessibleResources } = createDeps(['a-mine', 'a-shared']);
    const result = await markTarsAgentOwnership(
      agents,
      { user: { id: ME, role: 'ADMIN', idOnTheSource: null }, aclIds: null },
      deps,
    );

    expect(result.map((agent) => agent.tars_ownership)).toEqual(['mine', 'shared', 'other']);
    expect(result[2].tars_author_name).toBe('wendy');
    expect(findAccessibleResources).toHaveBeenCalledTimes(1);
    expect(findAccessibleResources).toHaveBeenCalledWith({
      userId: ME,
      role: 'ADMIN',
      idOnTheSource: undefined,
      resourceType: ResourceType.AGENT,
      requiredPermissions: PermissionBits.VIEW,
    });
  });

  it('reads nothing when every agent is the caller’s own', async () => {
    const { deps, findAccessibleResources, findOwnerContactUsers } = createDeps();
    const result = await markTarsAgentOwnership(
      agents.slice(0, 1),
      { user: { id: ME }, aclIds: null },
      deps,
    );

    expect(result[0].tars_ownership).toBe('mine');
    expect(findAccessibleResources).not.toHaveBeenCalled();
    expect(findOwnerContactUsers).not.toHaveBeenCalled();
  });

  it('keeps the list when the grants or the authors cannot be read', async () => {
    const { deps, findAccessibleResources, findOwnerContactUsers, warn } = createDeps();
    findAccessibleResources.mockRejectedValueOnce(new Error('acl down'));
    findOwnerContactUsers.mockRejectedValueOnce(new Error('users down'));

    const result = await markTarsAgentOwnership(agents, { user: { id: ME }, aclIds: null }, deps);

    expect(result.map((agent) => agent.tars_ownership)).toEqual(['mine', 'other', 'other']);
    expect(result.some((agent) => 'tars_author_name' in agent)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('treats ObjectId-like ids as their string form', async () => {
    const { deps } = createDeps([CHRIS]);
    const oid = (value: string) => ({ toString: () => value });
    const result = await markTarsAgentOwnership(
      [
        { _id: oid('x1'), author: oid(ME) },
        { _id: oid(CHRIS), author: oid(CHRIS) },
      ],
      { user: { id: ME }, aclIds: null },
      deps,
    );

    expect(result.map((agent) => agent.tars_ownership)).toEqual(['mine', 'shared']);
  });
});
