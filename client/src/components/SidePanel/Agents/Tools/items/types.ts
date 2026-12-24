import type { TPlugin, TSkillSummary, Action, AgentCapabilities } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { MCPServerInfo } from '~/common';

export type AgentItemKind = 'builtin' | 'tool' | 'mcp' | 'skill' | 'action';

/** A library sidebar section: an item kind, or `workflow` for the MCP servers that
 *  carry TARS Workflow projects (see `sections.ts`). */
export type MarketplaceSection = AgentItemKind | 'workflow';

/**
 * Literal IDs for the built-in agent capabilities surfaced in the catalog.
 * Derived from `AgentCapabilities` so a renamed or removed enum member breaks
 * the build here instead of drifting silently.
 */
export type BuiltinId =
  | `${AgentCapabilities.execute_code}`
  | `${AgentCapabilities.web_search}`
  | `${AgentCapabilities.file_search}`
  | `${AgentCapabilities.artifacts}`
  | `${AgentCapabilities.memory}`
  | `${AgentCapabilities.context}`
  /** pwc_tars switches: presented as builtins, persisted as `tars_*` entries in
   *  `agent.tools` — see `tars.ts`. */
  | `${AgentCapabilities.rag_agent}`
  | `${AgentCapabilities.sql_agent}`
  | `${AgentCapabilities.chart_agent}`
  | `${AgentCapabilities.file_agent}`
  /**
   * Native tool, not a capability: PRESENTED with the builtins (it ships with
   * the app and pauses the run, like a first-class feature), but selection and
   * toggling ride `agent.tools` exactly like a plugin — see the special cases
   * in `selectors.ts` / `mutations.ts`.
   */
  | 'ask_user_question'
  /** Capability markers in `agent.tools`, toggled like `ask_user_question`. */
  | `${AgentCapabilities.agent_builder}`
  | `${AgentCapabilities.artifact_tools}`
  | `${AgentCapabilities.schedule}`
  | `${AgentCapabilities.subscribe}`
  | `${AgentCapabilities.subagent_graphs}`
  | `${AgentCapabilities.subagents}`
  | 'handoffs';

export type AgentItemStatus = 'needs_setup';

interface ItemBase {
  id: string;
  name: string;
  description: string;
  iconKey: string;
  status?: AgentItemStatus;
  /**
   * True when the catalog item was authored by the current user. Drives the
   * "Made by you" sidebar view. Only kinds carrying an author signal can set
   * this (today: skills, via `TSkillSummary.author`); all other kinds default
   * to `false` since they expose no per-user ownership.
   */
  ownedByUser?: boolean;
}

export interface BuiltinItem extends ItemBase {
  kind: 'builtin';
  id: BuiltinId;
  /**
   * True when `web_search` auth is USER_PROVIDED (a user-managed key exists to
   * configure). Undefined/false means SYSTEM_DEFINED — nothing to configure, so
   * the card/row shows an info icon instead of a settings cog.
   */
  userProvidedAuth?: boolean;
  /** The current choice, shown under the name in the agent's list. */
  detail?: TranslationKeys;
  /** TARS: the provider whose 系統參數設定 key `web_search` needs and does not have yet. */
  missingKeyProvider?: string;
}

export interface ToolItem extends ItemBase {
  kind: 'tool';
  plugin: TPlugin;
}

export interface McpItem extends ItemBase {
  kind: 'mcp';
  server: MCPServerInfo;
  toolCount: number;
}

export interface SkillItem extends ItemBase {
  kind: 'skill';
  skill: TSkillSummary;
}

export interface ActionItem extends ItemBase {
  kind: 'action';
  /**
   * The persisted action. Absent for the marketplace "create new action" flow,
   * which is discriminated by a sentinel `id` (see `NEW_ACTION_ID`); the editor
   * never reads `action` in that mode.
   */
  action?: Action;
  endpointCount: number;
}

export type AgentItem = BuiltinItem | ToolItem | McpItem | SkillItem | ActionItem;

/** A live state shown beside an item, such as an MCP server's connection. */
export interface ItemStatus {
  /** Visible status when the application has an observation to report. */
  label?: string;
  /** Semantic `bg-status-*` fill for the status dot. */
  tone: string;
}

export type ItemFilter = {
  search?: string;
  kind?: MarketplaceSection | 'all';
  category?: string | 'all';
  view?: 'marketplace' | 'favorites' | 'mine';
};

/**
 * Sentinel `ActionItem.id` marking the ItemDialog as a create-new-action flow:
 * the marketplace opens the dialog with this id and no `action`, and
 * `ActionSection` renders an empty editor for it.
 */
export const NEW_ACTION_ID = '__new_action__';
