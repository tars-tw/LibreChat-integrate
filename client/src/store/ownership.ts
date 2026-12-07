import { atomFamily } from 'jotai/utils';
import { LocalStorageKeys } from 'librechat-data-provider';
import type { TTarsAgentOwnership } from 'librechat-data-provider';
import { createStorageAtom } from './jotai-utils';

/** What the agent pickers list: one kind of agent, or all of them. */
export type TAgentOwnershipFilter = TTarsAgentOwnership | 'all';

/**
 * The agent pickers' filter, shared by the builder's agent select, the chat header's agent
 * menu and the schedule dialog, and kept per account, so a second account on the same browser
 * starts on its own.
 */
export const agentOwnershipFilterFamily = atomFamily((userId: string) =>
  createStorageAtom<TAgentOwnershipFilter>(
    `${LocalStorageKeys.TARS_AGENT_OWNERSHIP_FILTER_}${userId}`,
    'mine',
  ),
);
