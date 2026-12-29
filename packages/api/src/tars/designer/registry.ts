import type { DesignerDeps } from './types';

/** What the app hands 情境設計師 at startup: its dependencies, and how it mints ids. */
export interface TarsDesignerRuntime {
  deps: DesignerDeps<object>;
  /** Mints proposal ids and turn keys. */
  mintId: () => string;
}

let provider: (() => TarsDesignerRuntime) | undefined;

/**
 * Registers how the designer's runtime is built. The tool loader cannot import the wiring
 * itself: the designer runs agents, running an agent loads tools, and the two would import
 * each other. The wiring registers here once, and the loader asks when a tool is built.
 */
export function configureTarsDesigner(next: (() => TarsDesignerRuntime) | undefined): void {
  provider = next;
}

/** The designer's runtime, or undefined while nothing has registered one. */
export function getTarsDesignerRuntime(): TarsDesignerRuntime | undefined {
  return provider?.();
}
