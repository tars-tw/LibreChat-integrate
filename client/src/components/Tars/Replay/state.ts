import { atom } from 'jotai';
import type {
  TEphemeralAgent,
  TTarsReplayFile,
  TTarsReplayPicks,
  TTarsRagSelection,
  TTarsReplayMemory,
  TTarsReplayMessage,
} from 'librechat-data-provider';

type Named = { id: string; name: string };

/** An audited turn's settings, to start a new chat from. */
export type ReplayPlan = {
  /** The audited message, marked on every turn of the replay. */
  messageId: string;
  /** The chat's URL settings: endpoint, and the agent or the model with its reasoning level. */
  settings: Record<string, string>;
  prompt: string;
  /** What the question was sent with: quotes, skills and the reasoning level picked for it. */
  picks: TTarsReplayPicks;
  /** The chat's switches; null for a saved agent, which carries its own tools. */
  switches: TEphemeralAgent | null;
  /** A saved agent's knowledge search, where the turn had narrowed it. */
  ragSelection: TTarsRagSelection | null;
  /** The MCP servers the turn had on, to check against the reader's own. */
  servers: Named[];
  /** The knowledge bases a saved agent could search, to check likewise. */
  knowledgeBases: Named[];
  /** The agent runs with today's settings: edited since the turn, or never known to match. */
  agentDrift: 'changed' | 'unknown' | null;
  /** The messages the turn followed, as the trace keeps them. */
  history: TTarsReplayMessage[];
  /** The audited user's memory the turn was given. */
  memory: TTarsReplayMemory[];
  /** Parts of the turn a replay cannot bring along. */
  leftOut: 'parameters'[];
  /** Whether the turn could read any attachment, its own or an earlier message's. */
  hasFiles: boolean;
};

/** The parts of the turn the reader may leave behind. */
export type ReplayInclude = { history: boolean; tools: boolean; files: boolean; memory: boolean };

export type ReplayRequest = { plan: ReplayPlan; include: ReplayInclude };

/** What a replay ended up with, beside its settings and question. */
export type ReplayCarried = {
  messages: number;
  toolCalls: number;
  files: number;
  memories: number;
};

export type Replay = {
  plan: ReplayPlan;
  carried: ReplayCarried;
  /** The question's attachments, for the composer. */
  files: TTarsReplayFile[];
  /** Gives the reader's own new-chat switches back; set once the plan's have taken their place. */
  restore?: () => void;
  dismissed?: boolean;
};

/** The replay this tab was opened for, until its message is sent. */
export const replayAtom = atom<Replay | null>(null);

/** A replay in a conversation already holding its earlier messages, until its message is sent. */
export type MovedReplay = {
  conversationId: string;
  plan: ReplayPlan;
  carried: ReplayCarried;
  dismissed?: boolean;
};

export const movedReplayAtom = atom<MovedReplay | null>(null);
