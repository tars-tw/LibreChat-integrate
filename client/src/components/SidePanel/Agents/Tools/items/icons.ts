import { isTarsPluginToolName } from 'librechat-data-provider';
import {
  Code,
  MessageCircleQuestion,
  Globe,
  Brain,
  Sparkles,
  FileText,
  FileSearch,
  Wrench,
  Server,
  Workflow,
  Puzzle,
  Zap,
  Layers,
  Network,
  Waypoints,
  Bot,
  Shapes,
  CalendarClock,
  Rss,
  BookOpen,
  Database,
  BarChart3,
  FileOutput,
  GitFork,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AgentItem } from './types';
import { itemSection } from './sections';

export interface ItemIcon {
  Icon: LucideIcon;
  colorClass: string;
  iconUrl?: string;
}

const BUILTIN_ICONS: Record<string, ItemIcon> = {
  subagent_graphs: { Icon: Workflow, colorClass: 'bg-series-6/15 text-series-6' },
  subagents: {
    Icon: Network,
    colorClass: 'bg-series-2/15 text-series-2',
  },
  handoffs: {
    Icon: Waypoints,
    colorClass: 'bg-series-4/15 text-series-4',
  },
  execute_code: {
    Icon: Code,
    colorClass: 'bg-series-7/15 text-series-7',
  },
  web_search: {
    Icon: Globe,
    colorClass: 'bg-series-1/15 text-series-1',
  },
  artifacts: {
    Icon: Sparkles,
    colorClass: 'bg-series-6/15 text-series-6',
  },
  context: {
    Icon: FileText,
    colorClass: 'bg-series-4/15 text-series-4',
  },
  file_search: {
    Icon: FileSearch,
    colorClass: 'bg-series-5/15 text-series-5',
  },
  memory: {
    Icon: Brain,
    colorClass: 'bg-series-8/15 text-series-8',
  },
  ask_user_question: {
    Icon: MessageCircleQuestion,
    colorClass: 'bg-series-3/15 text-series-3',
  },
  agent_builder: {
    Icon: Bot,
    colorClass: 'bg-series-2/15 text-series-2',
  },
  artifact_tools: {
    Icon: Shapes,
    colorClass: 'bg-series-6/15 text-series-6',
  },
  schedule: {
    Icon: CalendarClock,
    colorClass: 'bg-series-5/15 text-series-5',
  },
  subscribe: {
    Icon: Rss,
    colorClass: 'bg-series-4/15 text-series-4',
  },
  rag_agent: {
    Icon: BookOpen,
    colorClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-300',
  },
  sql_agent: {
    Icon: Database,
    colorClass: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  chart_agent: {
    Icon: BarChart3,
    colorClass: 'bg-lime-500/15 text-lime-600 dark:text-lime-300',
  },
  file_agent: {
    Icon: FileOutput,
    colorClass: 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-300',
  },
};

/** pwc_tars plugin tools wear the Puzzle the chat composer gives them. */
const TARS_PLUGIN_ICON: ItemIcon = {
  Icon: Puzzle,
  colorClass: 'bg-series-3/15 text-series-3',
};

/** TARS Workflow project servers wear the icon of their library section, not the MCP server's. */
const WORKFLOW_ICON: ItemIcon = {
  Icon: GitFork,
  colorClass: 'bg-series-5/15 text-series-5',
};

const KIND_FALLBACK_ICONS: Record<AgentItem['kind'], ItemIcon> = {
  builtin: {
    Icon: Layers,
    colorClass: 'bg-series-7/15 text-series-7',
  },
  tool: {
    Icon: Wrench,
    colorClass: 'bg-series-1/15 text-series-1',
  },
  mcp: {
    Icon: Server,
    colorClass: 'bg-series-6/15 text-series-6',
  },
  skill: {
    Icon: Zap,
    colorClass: 'bg-series-4/15 text-series-4',
  },
  action: {
    Icon: Workflow,
    colorClass: 'bg-series-2/15 text-series-2',
  },
};

function extractIconUrl(item: AgentItem): string | undefined {
  if (item.kind === 'tool') {
    const url = item.plugin?.icon;
    return typeof url === 'string' && url.length > 0 ? url : undefined;
  }
  if (item.kind === 'mcp') {
    const url = item.server?.metadata?.icon;
    return typeof url === 'string' && url.length > 0 ? url : undefined;
  }
  return undefined;
}

export function getIconForItem(item: AgentItem): ItemIcon {
  if (item.kind === 'builtin') {
    return BUILTIN_ICONS[item.iconKey] ?? KIND_FALLBACK_ICONS.builtin;
  }
  if (item.kind === 'tool' && isTarsPluginToolName(item.id)) {
    return TARS_PLUGIN_ICON;
  }
  const base = itemSection(item) === 'workflow' ? WORKFLOW_ICON : KIND_FALLBACK_ICONS[item.kind];
  const iconUrl = extractIconUrl(item);
  return iconUrl ? { ...base, iconUrl } : base;
}
