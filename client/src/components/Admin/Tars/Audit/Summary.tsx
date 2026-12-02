import { Bot, Users, ThumbsUp, ThumbsDown, MessageSquare, MessagesSquare } from 'lucide-react';
import type { Tile } from './Tiles';
import { useLocalize } from '~/hooks';
import Tiles from './Tiles';

/** What the current result holds, counted over the rows the tables list. */
export interface ResultCounts {
  conversations: number;
  messages: number;
  users: number;
  agents: number;
  likes: number;
  dislikes: number;
}

/**
 * The headline numbers of the current message audit result. The feedback pair
 * takes the status roles so "good" and "bad" read the same as on the chips
 * below; the rest are categorical.
 */
export default function Summary({
  counts,
  isLoading,
}: {
  counts: ResultCounts;
  isLoading: boolean;
}) {
  const localize = useLocalize();
  const tiles: Tile[] = [
    {
      key: 'conversations',
      label: localize('com_ui_tars_audit_total_conversations'),
      value: counts.conversations.toLocaleString(),
      icon: MessagesSquare,
      tint: 'bg-series-2/15 text-series-2',
    },
    {
      key: 'messages',
      label: localize('com_ui_tars_audit_total_messages'),
      value: counts.messages.toLocaleString(),
      icon: MessageSquare,
      tint: 'bg-series-7/15 text-series-7',
    },
    {
      key: 'users',
      label: localize('com_ui_tars_audit_total_users'),
      value: counts.users.toLocaleString(),
      icon: Users,
      tint: 'bg-series-8/15 text-series-8',
    },
    {
      key: 'agents',
      label: localize('com_ui_tars_audit_total_agents'),
      value: counts.agents.toLocaleString(),
      icon: Bot,
      tint: 'bg-series-5/15 text-series-5',
    },
    {
      key: 'likes',
      label: localize('com_ui_tars_audit_col_like'),
      value: counts.likes.toLocaleString(),
      icon: ThumbsUp,
      tint: 'bg-status-success-subtle text-status-success',
    },
    {
      key: 'dislikes',
      label: localize('com_ui_tars_audit_col_dislike'),
      value: counts.dislikes.toLocaleString(),
      icon: ThumbsDown,
      tint: 'bg-status-error-subtle text-status-error',
    },
  ];
  return (
    <Tiles
      tiles={tiles}
      label={localize('com_ui_tars_audit_result_overview')}
      loading={isLoading}
    />
  );
}
