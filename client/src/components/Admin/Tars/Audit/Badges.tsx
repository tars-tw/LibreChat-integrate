import { Chip } from '@librechat/client';
import {
  Bot,
  Box,
  Brain,
  Trash2,
  BookOpen,
  ThumbsUp,
  ThumbsDown,
  MessageSquare,
  MessageSquareText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AgentKind } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * A tinted label for one kind of thing: the tint and icon say what it is, the
 * text stays on the primary role so it reads in both themes. `Chip` has no
 * categorical tones, so this keeps its shape on a plain element.
 */
function EntityChip({
  icon: Icon,
  tone,
  iconClassName,
  title,
  children,
}: {
  icon: LucideIcon;
  tone: string;
  iconClassName: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        'text-text-primary inline-flex min-h-6 max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone,
      )}
    >
      <Icon className={cn('size-3.5 shrink-0', iconClassName)} aria-hidden="true" />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

const AGENT_LOOKS: Record<AgentKind, { icon: LucideIcon; tone: string; iconClassName: string }> = {
  agent: { icon: Bot, tone: 'border-transparent bg-series-5/15', iconClassName: 'text-series-5' },
  general: {
    icon: Brain,
    tone: 'border-transparent bg-series-3/15',
    iconClassName: 'text-series-3',
  },
  deleted: {
    icon: Bot,
    tone: 'border-border-medium border-dashed bg-transparent text-text-secondary',
    iconClassName: 'text-text-tertiary',
  },
};

/**
 * The agent a message ran: a saved agent, 通用腦, or one that has since been
 * deleted. A deleted one reads short, its id kept on hover: the id would fill
 * the badge and leave nothing readable.
 */
export function AgentBadge({ label, kind }: { label: string; kind: AgentKind }) {
  const localize = useLocalize();
  const look = AGENT_LOOKS[kind];
  return (
    <EntityChip icon={look.icon} tone={look.tone} iconClassName={look.iconClassName} title={label}>
      {kind === 'deleted' ? localize('com_ui_tars_audit_agent_deleted_short') : label}
    </EntityChip>
  );
}

/** The knowledge base a message searched. */
export function KnowledgeBadge({ name }: { name: string }) {
  return (
    <EntityChip
      icon={BookOpen}
      tone="border-transparent bg-series-4/15"
      iconClassName="text-series-4"
      title={name}
    >
      {name}
    </EntityChip>
  );
}

/** The model that answered. */
export function ModelBadge({ name }: { name: string }) {
  return (
    <EntityChip
      icon={Box}
      tone="border-transparent bg-series-8/15"
      iconClassName="text-series-8"
      title={name}
    >
      {name}
    </EntityChip>
  );
}

/** A secondary fact about a message, such as a web search or an uploaded file. */
export function FlagBadge({
  icon,
  label,
  title,
}: {
  icon: LucideIcon;
  label: string;
  title?: string;
}) {
  return (
    <EntityChip
      icon={icon}
      tone="border-border-light bg-surface-secondary"
      iconClassName="text-text-secondary"
      title={title ?? label}
    >
      {label}
    </EntityChip>
  );
}

/** How many matching messages a conversation holds. */
export function CountBadge({ count }: { count: number }) {
  const localize = useLocalize();
  const label = localize('com_ui_tars_audit_message_count_label', { 0: String(count) });
  return (
    <EntityChip
      icon={MessageSquare}
      tone="border-transparent bg-series-2/15"
      iconClassName="text-series-2"
      title={label}
    >
      <span aria-hidden="true" className="tabular-nums">
        {count}
      </span>
      <span className="sr-only">{label}</span>
    </EntityChip>
  );
}

/** A number on a status chip, its meaning spelled out for screen readers and on hover. */
function StatusCount({
  icon: Icon,
  tone,
  count,
  label,
}: {
  icon: LucideIcon;
  tone: 'success' | 'error' | 'warning';
  count: number;
  label: string;
}) {
  return (
    <Chip
      tone={tone}
      title={label}
      leading={<Icon className="size-3.5 shrink-0" aria-hidden="true" />}
    >
      <span aria-hidden="true" className="tabular-nums">
        {count}
      </span>
      <span className="sr-only">{label}</span>
    </Chip>
  );
}

/** Likes, dislikes and written comments, each only when there is one; a dash when there are none. */
export function FeedbackBadges({
  likes,
  dislikes,
  comments,
  hideEmpty = false,
}: {
  likes: number;
  dislikes: number;
  comments: number;
  /** Render nothing rather than a dash, where an empty cell would be noise. */
  hideEmpty?: boolean;
}) {
  const localize = useLocalize();
  if (likes === 0 && dislikes === 0 && comments === 0) {
    if (hideEmpty) {
      return null;
    }
    return (
      <span className="text-text-tertiary">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{localize('com_ui_tars_audit_no_feedback')}</span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      {likes > 0 && (
        <StatusCount
          icon={ThumbsUp}
          tone="success"
          count={likes}
          label={localize('com_ui_tars_audit_likes_count', { 0: String(likes) })}
        />
      )}
      {dislikes > 0 && (
        <StatusCount
          icon={ThumbsDown}
          tone="error"
          count={dislikes}
          label={localize('com_ui_tars_audit_dislikes_count', { 0: String(dislikes) })}
        />
      )}
      {comments > 0 && (
        <StatusCount
          icon={MessageSquareText}
          tone="warning"
          count={comments}
          label={localize('com_ui_tars_audit_comments_count', { 0: String(comments) })}
        />
      )}
    </span>
  );
}

/**
 * How a message was rated, in words: the feedback tab's lead column, where a
 * bare number would not say which way the rating went.
 */
export function RatingBadges({ likes, dislikes }: { likes: number; dislikes: number }) {
  const localize = useLocalize();
  if (likes === 0 && dislikes === 0) {
    return (
      <span className="text-text-tertiary">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{localize('com_ui_tars_audit_no_rating')}</span>
      </span>
    );
  }
  const counted = (label: string, count: number) => (count > 1 ? `${label} ${count}` : label);
  return (
    <span className="flex flex-wrap items-center gap-1">
      {likes > 0 && (
        <Chip
          tone="success"
          leading={<ThumbsUp className="size-3.5 shrink-0" aria-hidden="true" />}
        >
          {counted(localize('com_ui_tars_audit_col_like'), likes)}
        </Chip>
      )}
      {dislikes > 0 && (
        <Chip
          tone="error"
          leading={<ThumbsDown className="size-3.5 shrink-0" aria-hidden="true" />}
        >
          {counted(localize('com_ui_tars_audit_col_dislike'), dislikes)}
        </Chip>
      )}
    </span>
  );
}

/** A user's written comments on one message, each on its own line. */
export function CommentBox({ lines, title }: { lines: string[]; title?: string }) {
  return (
    <div className="border-status-warning-border bg-status-warning-subtle rounded-lg border px-3 py-2">
      {title != null && <p className="text-status-warning text-xs font-medium">{title}</p>}
      <ul className={cn('text-text-primary space-y-0.5 text-sm', title != null && 'mt-1')}>
        {lines.map((line, index) => (
          <li key={index} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Marks a conversation or message the user deleted; the audit trail keeps it. */
export function DeletedBadge({ label }: { label?: string }) {
  const localize = useLocalize();
  return (
    <Chip tone="error" leading={<Trash2 className="size-3 shrink-0" aria-hidden="true" />}>
      {label ?? localize('com_ui_tars_audit_col_deleted')}
    </Chip>
  );
}
