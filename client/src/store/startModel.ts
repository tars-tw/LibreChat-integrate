import { atom } from 'jotai';

/**
 * Set when a new chat opened before the default model (模型管理) could be looked up. `ChatRoute`
 * then starts that chat over once it can; any other start, a model picked by hand included,
 * clears it.
 */
export const awaitsStartModelAtom = atom(false);
