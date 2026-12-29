import type { DesignerProposal, DesignerProposalStore } from './types';

/** The slice of a Keyv cache the store needs, so a test can pass a Map-backed one. */
export interface DesignerCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttl?: number): Promise<unknown>;
}

const isProposal = (value: unknown): value is DesignerProposal =>
  typeof value === 'object' && value !== null && 'spec' in value && 'turnKey' in value;

export function createDesignerProposalStore(cache: DesignerCache): DesignerProposalStore {
  return {
    async get(id) {
      const value = await cache.get(id);
      return isProposal(value) ? value : undefined;
    },
    async set(proposal, ttlMs) {
      await cache.set(proposal.id, proposal, ttlMs);
    },
  };
}

const turnKeys = new WeakMap<object, string>();

/**
 * One key per chat turn, held by the request object itself: a proposal made in a turn carries
 * it, and applying that proposal is refused while the key is unchanged. So a user message
 * always stands between a proposal and its agent, whatever the model decides.
 */
export function designerTurnKey(req: object, mint: () => string): string {
  const known = turnKeys.get(req);
  if (known) {
    return known;
  }
  const key = mint();
  turnKeys.set(req, key);
  return key;
}
