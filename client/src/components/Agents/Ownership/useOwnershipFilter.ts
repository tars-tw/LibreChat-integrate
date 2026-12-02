import { useCallback } from 'react';
import { useAtom } from 'jotai';
import type { TAgentOwnershipFilter } from '~/store/ownership';
import { agentOwnershipFilterFamily } from '~/store/ownership';
import { isAgentOwnershipFilter } from './ownership';
import { useAuthContext } from '~/hooks';

/** The signed-in account's agent filter, remembered in this browser; defaults to `mine`. */
export default function useOwnershipFilter(): [
  TAgentOwnershipFilter,
  (filter: TAgentOwnershipFilter) => void,
] {
  const { user } = useAuthContext();
  const [stored, setStored] = useAtom(agentOwnershipFilterFamily(user?.id ?? ''));
  const setFilter = useCallback((filter: TAgentOwnershipFilter) => setStored(filter), [setStored]);
  return [isAgentOwnershipFilter(stored) ? stored : 'mine', setFilter];
}
