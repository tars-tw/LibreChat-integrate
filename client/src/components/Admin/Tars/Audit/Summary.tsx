import { Bot, Users, ThumbsUp, ThumbsDown, MessageSquare, MessagesSquare } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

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
 * Each tile's icon tint. The feedback pair takes the status roles so "good" and
 * "bad" read the same as on the chips below; the rest are categorical.
 */
const TILES: {
  key: keyof ResultCounts;
  labelKey: TranslationKeys;
  icon: LucideIcon;
  tint: string;
}[] = [
  {
    key: 'conversations',
    labelKey: 'com_ui_tars_audit_total_conversations',
    icon: MessagesSquare,
    tint: 'bg-series-2/15 text-series-2',
  },
  {
    key: 'messages',
    labelKey: 'com_ui_tars_audit_total_messages',
    icon: MessageSquare,
    tint: 'bg-series-7/15 text-series-7',
  },
  {
    key: 'users',
    labelKey: 'com_ui_tars_audit_total_users',
    icon: Users,
    tint: 'bg-series-8/15 text-series-8',
  },
  {
    key: 'agents',
    labelKey: 'com_ui_tars_audit_total_agents',
    icon: Bot,
    tint: 'bg-series-5/15 text-series-5',
  },
  {
    key: 'likes',
    labelKey: 'com_ui_tars_audit_col_like',
    icon: ThumbsUp,
    tint: 'bg-status-success-subtle text-status-success',
  },
  {
    key: 'dislikes',
    labelKey: 'com_ui_tars_audit_col_dislike',
    icon: ThumbsDown,
    tint: 'bg-status-error-subtle text-status-error',
  },
];

/** The headline numbers of the current result, one tile each; a dash while it loads. */
export default function Summary({
  counts,
  isLoading,
}: {
  counts: ResultCounts;
  isLoading: boolean;
}) {
  const localize = useLocalize();
  return (
    <ul
      aria-label={localize('com_ui_tars_audit_result_overview')}
      className="grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-6"
    >
      {TILES.map(({ key, labelKey, icon: Icon, tint }) => (
        <li
          key={key}
          className="border-border-light bg-surface-primary flex items-center gap-3 rounded-xl border p-2.5 sm:p-3"
        >
          <span
            aria-hidden="true"
            className={`hidden size-9 shrink-0 items-center justify-center rounded-lg sm:flex ${tint}`}
          >
            <Icon className="size-4.5" />
          </span>
          <div className="min-w-0">
            <p className="text-text-secondary truncate text-xs">{localize(labelKey)}</p>
            <p className="text-text-primary text-xl leading-tight font-semibold tabular-nums">
              {isLoading ? '—' : counts[key].toLocaleString()}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
