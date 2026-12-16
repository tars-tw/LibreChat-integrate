import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CopyButton } from '@librechat/chat/components';
import { Button, OGDialog, OGDialogTitle, OGDialogContent } from '@librechat/client';
import {
  X,
  Globe,
  Activity,
  Database,
  Sparkles,
  ChevronUp,
  Paperclip,
  ChevronDown,
} from 'lucide-react';
import type { AuditConversation, AuditRow } from './helpers';
import {
  dayLabel,
  agentKind,
  clockTime,
  agentLabel,
  commentLines,
  chronological,
  shortDateTime,
  knowledgeBaseLabels,
  conversationAgents,
} from './helpers';
import {
  FlagBadge,
  AgentBadge,
  ModelBadge,
  CountBadge,
  DeletedBadge,
  CommentBox,
  KnowledgeBadge,
  FeedbackBadges,
} from './Badges';
import { CodeBlocksExpanded } from '~/components/Messages/Content/CodeBlock';
import { flattenDetails } from '~/components/Chat/Messages/Content/details';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import MessageEmbeddingUsage from './MessageEmbeddingUsage';
import { useCopyFeedback } from './Trace/copy';
import { useLocalize } from '~/hooks';
import { TraceDialog } from './Trace';
import { cn } from '~/utils';

/** Past this many characters a response opens folded, so one long answer does not bury the rest. */
const LONG_RESPONSE_CHARS = 1500;

/** The question: the user's own words, kept as plain text since they are untrusted input. */
function Question({ row, locale }: { row: AuditRow; locale: string }) {
  const localize = useLocalize();
  const username = row.username ?? localize('com_ui_tars_audit_trace_user_deleted');
  const meta = [username, clockTime(row.created_at, locale), row.ip_address]
    .filter(Boolean)
    .join(localize('com_ui_tars_audit_trace_inline_separator'));
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="text-text-secondary text-xs">{meta}</span>
      <div className="bg-surface-tertiary text-text-primary max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm break-words whitespace-pre-wrap">
        {row.user_query || '—'}
      </div>
      {row.upload_files ? <FlagBadge icon={Paperclip} label={row.upload_files} /> : null}
    </div>
  );
}

/** The answer, how it was produced, what the user thought of it, and the ways to dig in. */
function Answer({
  row,
  showAgent,
  onViewTrace,
}: {
  row: AuditRow;
  showAgent: boolean;
  onViewTrace: (messageId: string) => void;
}) {
  const localize = useLocalize();
  const responseCopy = useCopyFeedback();
  const response = row.model_response ?? '';
  const isLong = response.length > LONG_RESPONSE_CHARS;
  const [expanded, setExpanded] = useState(!isLong);
  const [showUsage, setShowUsage] = useState(false);
  const comments = commentLines(row.comments);

  return (
    <div className="flex gap-3">
      <span
        aria-hidden="true"
        className="bg-accent-primary/10 text-accent-primary flex size-7 shrink-0 items-center justify-center rounded-full"
      >
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        {response ? (
          <div
            className={cn(
              'prose text-text-primary !max-w-none text-sm',
              !expanded && 'max-h-72 overflow-hidden',
            )}
          >
            <CodeBlocksExpanded>
              <MarkdownLite content={flattenDetails(response)} codeExecution={false} />
            </CodeBlocksExpanded>
          </div>
        ) : (
          <p className="text-text-secondary text-sm">{localize('com_ui_tars_audit_no_response')}</p>
        )}
        {isLong && (
          <Button
            type="button"
            variant="link-accent"
            size="bare-xs"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {localize(expanded ? 'com_ui_show_less' : 'com_ui_show_more')}
          </Button>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {showAgent && <AgentBadge label={agentLabel(row, localize)} kind={agentKind(row)} />}
          {knowledgeBaseLabels(row, localize).map((name) => (
            <KnowledgeBadge key={name} name={name} />
          ))}
          {row.model_name ? <ModelBadge name={row.model_name} /> : null}
          {row.is_web_search === true && (
            <FlagBadge icon={Globe} label={localize('com_ui_tars_audit_col_web_search')} />
          )}
          {row.is_sql_agent === true && (
            <FlagBadge icon={Database} label={localize('com_ui_tars_audit_col_sql_agent')} />
          )}
          {row.is_deleted && <DeletedBadge label={localize('com_ui_tars_audit_message_deleted')} />}
          <FeedbackBadges
            likes={Number(row.like_counts || 0)}
            dislikes={Number(row.dislike_counts || 0)}
            comments={0}
            hideEmpty
          />
        </div>

        {comments.length > 0 && (
          <CommentBox lines={comments} title={localize('com_ui_tars_audit_user_comment')} />
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onViewTrace(row.message_id)}
          >
            <Activity className="size-3.5" aria-hidden="true" />
            {localize('com_ui_tars_audit_trace_view_button')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-expanded={showUsage}
            onClick={() => setShowUsage((value) => !value)}
          >
            {localize('com_ui_tars_embedding_title')}
          </Button>
          {response ? (
            <CopyButton
              isCopied={responseCopy.isCopied}
              onClick={() => responseCopy.copyText(response)}
              label={localize('com_ui_tars_audit_copy_response')}
              className="ml-0 text-xs font-medium"
            />
          ) : null}
        </div>
        {showUsage && (
          <div className="border-border-light rounded-lg border p-3">
            <MessageEmbeddingUsage messageId={row.message_id} />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * One audited conversation read as a chat, in a panel from the side: the
 * messages that matched the filters, oldest first, with each answer rendered as
 * the user saw it. Up and down move through the result list without closing.
 * The trace dialog opens from inside, so it stacks on this one.
 */
export default function ConversationDrawer({
  conversations,
  openId,
  focusMessageId = null,
  locale,
  onNavigate,
  onClose,
}: {
  conversations: AuditConversation[];
  openId: string | null;
  /** A message to bring into view and mark, when the panel was opened for it. */
  focusMessageId?: string | null;
  locale: string;
  onNavigate: (id: string) => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const idCopy = useCopyFeedback();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [traceMessageId, setTraceMessageId] = useState<string | null>(null);

  const index = openId == null ? -1 : conversations.findIndex((item) => item.id === openId);
  const conversation = index === -1 ? null : conversations[index];
  const messages = useMemo(
    () => (conversation == null ? [] : chronological(conversation.messages)),
    [conversation],
  );

  /**
   * Another conversation starts at its top, not wherever the last one was left,
   * unless it was opened for one message, which is brought into view instead.
   */
  useEffect(() => {
    const box = scrollRef.current;
    if (box == null) {
      return;
    }
    const target =
      focusMessageId == null
        ? undefined
        : Array.from(box.querySelectorAll<HTMLElement>('[data-message-id]')).find(
            (element) => element.dataset.messageId === focusMessageId,
          );
    if (target == null) {
      box.scrollTop = 0;
      return;
    }
    target.scrollIntoView?.({ block: 'center' });
  }, [openId, focusMessageId]);

  if (conversation == null) {
    return null;
  }

  const agents = conversationAgents(conversation, localize);
  const name =
    conversation.conversation_name || localize('com_ui_tars_audit_untitled_conversation');
  const username = conversation.username ?? localize('com_ui_tars_audit_trace_user_deleted');
  const first = messages[0]?.created_at;
  const last = messages[messages.length - 1]?.created_at;
  const sameDay = dayLabel(first, locale) === dayLabel(last, locale);
  const period =
    first === last
      ? shortDateTime(first, locale)
      : `${shortDateTime(first, locale)} – ${sameDay ? clockTime(last, locale) : shortDateTime(last, locale)}`;
  const memory = messages.find((row) => row.memory_document || row.memory_website);
  const previous = conversations[index - 1];
  const next = conversations[index + 1];
  const copyableId = conversation.messages[0]?.conversation_id;

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogContent
        bare
        showCloseButton={false}
        aria-describedby={undefined}
        className="inset-y-0 right-0 flex w-full sm:max-w-xl lg:max-w-2xl"
      >
        <div className="bg-surface-dialog border-border-light motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:fade-in-0 flex h-full w-full flex-col border-l shadow-lg duration-200">
          <header className="border-border-light shrink-0 space-y-3 border-b px-4 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <OGDialogTitle className="min-w-0 truncate text-lg font-semibold">
                  {name}
                </OGDialogTitle>
                {conversation.is_deleted && <DeletedBadge />}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  disabled={previous == null}
                  aria-label={localize('com_ui_tars_audit_drawer_prev')}
                  title={localize('com_ui_tars_audit_drawer_prev')}
                  onClick={() => previous != null && onNavigate(previous.id)}
                >
                  <ChevronUp className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  disabled={next == null}
                  aria-label={localize('com_ui_tars_audit_drawer_next')}
                  title={localize('com_ui_tars_audit_drawer_next')}
                  onClick={() => next != null && onNavigate(next.id)}
                >
                  <ChevronDown className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={localize('com_ui_close')}
                  title={localize('com_ui_close')}
                  onClick={onClose}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="text-text-secondary flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <span className="text-text-primary flex min-w-0 items-center gap-2">
                <span className="truncate">{username}</span>
              </span>
              {agents.map((agent) => (
                <AgentBadge key={agent.key} label={agent.label} kind={agent.kind} />
              ))}
              <CountBadge count={conversation.messages.length} />
              <FeedbackBadges
                likes={conversation.likes}
                dislikes={conversation.dislikes}
                comments={conversation.comments}
                hideEmpty
              />
              <span className="tabular-nums">{period}</span>
            </div>

            {memory != null && (
              <div className="flex flex-wrap gap-1.5">
                {memory.memory_document ? (
                  <FlagBadge
                    icon={Paperclip}
                    label={memory.memory_document}
                    title={`${localize('com_ui_tars_audit_col_memory_doc')}: ${memory.memory_document}`}
                  />
                ) : null}
                {memory.memory_website ? (
                  <FlagBadge
                    icon={Globe}
                    label={memory.memory_website}
                    title={`${localize('com_ui_tars_audit_col_memory_site')}: ${memory.memory_website}`}
                  />
                ) : null}
              </div>
            )}
            <p className="text-text-secondary text-xs">
              {localize('com_ui_tars_audit_drawer_scope')}
            </p>
          </header>

          <div
            ref={scrollRef}
            className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5 sm:px-6"
          >
            {messages.map((row, position) => {
              const day = dayLabel(row.created_at, locale);
              const startsDay =
                position === 0 || day !== dayLabel(messages[position - 1].created_at, locale);
              return (
                <Fragment key={row.message_id}>
                  {startsDay && day !== '' && (
                    <div
                      className="text-text-secondary flex items-center gap-3 text-xs"
                      role="separator"
                    >
                      <span className="bg-border-light h-px flex-1" aria-hidden="true" />
                      {day}
                      <span className="bg-border-light h-px flex-1" aria-hidden="true" />
                    </div>
                  )}
                  <article
                    data-message-id={row.message_id}
                    aria-current={row.message_id === focusMessageId ? 'true' : undefined}
                    className={cn(
                      'space-y-3',
                      row.message_id === focusMessageId &&
                        'bg-accent-primary/5 ring-accent-primary/30 -mx-3 rounded-xl p-3 ring-1',
                    )}
                    aria-label={clockTime(row.created_at, locale)}
                  >
                    <Question row={row} locale={locale} />
                    <Answer
                      row={row}
                      showAgent={agents.length > 1}
                      onViewTrace={setTraceMessageId}
                    />
                  </article>
                </Fragment>
              );
            })}
          </div>

          <footer className="border-border-light text-text-secondary flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs sm:px-6">
            <span className="tabular-nums">
              {localize('com_ui_tars_audit_drawer_position', {
                0: String(index + 1),
                1: String(conversations.length),
              })}
            </span>
            {copyableId ? (
              <CopyButton
                isCopied={idCopy.isCopied}
                onClick={() => idCopy.copyText(copyableId)}
                label={localize('com_ui_tars_audit_trace_copy_conversation_id')}
                className="ml-0 text-xs font-medium"
              />
            ) : null}
          </footer>
        </div>
        {traceMessageId != null && (
          <TraceDialog messageId={traceMessageId} onClose={() => setTraceMessageId(null)} />
        )}
      </OGDialogContent>
    </OGDialog>
  );
}
