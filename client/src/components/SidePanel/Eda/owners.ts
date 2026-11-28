import { tarsEdaFeatures } from 'librechat-data-provider';
import type { TTarsEdaFeatures, TTarsEdaAgentOwner } from 'librechat-data-provider';

/** Whoever the schematic data belongs to: a saved agent, or (as pwc_tars first had it) a brain. */
export interface TarsEdaOwner {
  /** The agent's id or the brain's number; the two never look alike. */
  id: string;
  name: string;
  kind: 'agent' | 'brain';
  features: TTarsEdaFeatures;
}

type OwnerBrain = { id: string | number; name: string; domain_functions?: string | null };

const showsAScreen = (features: TTarsEdaFeatures): boolean =>
  features.records || features.rules || features.files;

/**
 * The owners whose schematic screens the user can open: the saved agents the server lists
 * (those they can see that carry a schematic tool), then their brains with the tools
 * switched on. Agents lead because the data is moving to them as 專用腦 is retired.
 */
export function tarsEdaOwners(
  brains: readonly OwnerBrain[] | null | undefined,
  agents: readonly TTarsEdaAgentOwner[] | null | undefined,
): TarsEdaOwner[] {
  const fromAgents = (agents ?? []).map((agent): TarsEdaOwner => ({ ...agent, kind: 'agent' }));
  const fromBrains = (brains ?? []).map(
    (brain): TarsEdaOwner => ({
      id: String(brain.id),
      name: brain.name,
      kind: 'brain',
      features: tarsEdaFeatures(brain.domain_functions),
    }),
  );
  return [...fromAgents, ...fromBrains].filter((owner) => showsAScreen(owner.features));
}

/** The owner a panel opens on: the user's pick, else the chat's agent, else the chat's brain. */
export function pickTarsEdaOwner(
  owners: readonly TarsEdaOwner[],
  wanted: ReadonlyArray<string | null | undefined>,
): TarsEdaOwner | undefined {
  for (const id of wanted) {
    const owner = id ? owners.find((candidate) => candidate.id === id) : undefined;
    if (owner) {
      return owner;
    }
  }
  return owners[0];
}
