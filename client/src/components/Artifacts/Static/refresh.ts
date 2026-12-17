import { createContext } from 'react';

/** Bumped by the panel's refresh action; the static preview reloads its frame on each change. */
export const StaticRefreshContext = createContext(0);
