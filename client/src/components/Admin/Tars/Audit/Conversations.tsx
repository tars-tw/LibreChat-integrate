import { useMemo, useState } from 'react';
import { Spinner } from '@librechat/client';
import { ChevronRight, Inbox } from 'lucide-react';
import type { AuditColumn, AuditConversation, CellFormat } from './helpers';
import {
  cellText,
  agentLabel,
  PAGE_SIZES,
  relativeTime,
  shortDateTime,
  csvContinuation,
  conversationAgents,
  knowledgeBaseLabels,
  CONVERSATION_COLUMNS,
  conversationCellText,
} from './helpers';
import { downloadBlob, formatDateTime, toCsvBlob, toDateValue } from '../Users/helpers';
import { AgentBadge, CountBadge, DeletedBadge, FeedbackBadges } from './Badges';
import { useLocalize } from '~/hooks';
import Toolbar from './Toolbar';
import { cn } from '~/utils';
import Pager from './Pager';

/**
 * The column template once the list is wide enough to read as a table; below
 * that width each conversation is a card. Measured on the list's own width, so
 * a narrow window or a collapsed nav both get the layout that fits.
 */
const WIDE_GRID =
  '@4xl:grid @4xl:grid-cols-[minmax(8rem,1fr)_minmax(9rem,1fr)_minmax(14rem,2.6fr)_4.5rem_minmax(7rem,0.9fr)_minmax(7.5rem,0.8fr)_2.5rem] @4xl:items-center';
/** The padding of one wide-layout cell; a card lays its pieces out with gaps instead. */
const WIDE_CELL = '@4xl:order-none @4xl:px-3 @4xl:py-2.5';

const HEADERS = [
  'com_ui_tars_audit_col_user',
  'com_ui_tars_audit_col_agent',
  'com_ui_tars_audit_col_conversation_preview',
  'com_ui_tars_audit_col_message_count',
  'com_ui_tars_audit_col_feedback',
  'com_ui_tars_audit_col_last_active',
] as const;

/** One conversation: a card on a narrow list, a table row on a wide one. Opens the side panel. */
function ConversationRow({
  conversation,
  isSelected,
  locale,
  now,
  onOpen,
}: {
  conversation: AuditConversation;
  isSelected: boolean;
  locale: string;
  now: Date;
  onOpen: () => void;
}) {
  const localize = useLocalize();
  const untitled = !conversation.conversation_name;
  const name =
    conversation.conversation_name || localize('com_ui_tars_audit_untitled_conversation');
  const username = conversation.username ?? localize('com_ui_tars_audit_trace_user_deleted');
  const agents = conversationAgents(conversation, localize);
  const ago = relativeTime(conversation.latest_at, locale, now.getTime());
  const fullTime = formatDateTime(conversation.latest_at, locale);

  return (
    <li
      aria-current={isSelected ? 'true' : undefined}
      className="border-border-light border-t first:border-t-0"
    >
      <div
        onClick={() => {
          /** Selecting text to copy it is not a request to open the conversation. */
          if (window.getSelection()?.isCollapsed === false) {
            return;
          }
          onOpen();
        }}
        className={cn(
          'hover:bg-surface-tertiary flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-2 px-3 py-3 text-sm @4xl:gap-0 @4xl:p-0',
          WIDE_GRID,
          isSelected && 'bg-accent-primary/5 hover:bg-accent-primary/10',
        )}
      >
        <div className={cn('order-1 flex min-w-0 items-center gap-2', WIDE_CELL)}>
          <span className="text-text-primary truncate" title={username}>
            {username}
          </span>
        </div>

        <div className={cn('order-4 flex min-w-0 flex-wrap gap-1', WIDE_CELL)}>
          {agents.map((agent) => (
            <AgentBadge key={agent.key} label={agent.label} kind={agent.kind} />
          ))}
        </div>

        <div className={cn('order-3 min-w-0 basis-full @4xl:basis-auto', WIDE_CELL)}>
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={localize('com_ui_tars_audit_drawer_open', { 0: name })}
              onClick={(event) => {
                event.stopPropagation();
                onOpen();
              }}
              className={cn(
                'focus-visible:ring-ring-primary min-w-0 truncate rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:outline-none',
                untitled ? 'text-text-secondary' : 'text-text-primary font-medium',
              )}
              title={name}
            >
              {name}
            </button>
            {conversation.is_deleted && <DeletedBadge />}
          </div>
          {conversation.latest_query ? (
            <p
              className="text-text-secondary mt-0.5 truncate text-xs"
              title={conversation.latest_query}
            >
              {conversation.latest_query}
            </p>
          ) : null}
        </div>

        <div className={cn('order-5 @4xl:text-center', WIDE_CELL)}>
          <CountBadge count={conversation.messages.length} />
        </div>

        <div className={cn('order-6', WIDE_CELL)}>
          <FeedbackBadges
            likes={conversation.likes}
            dislikes={conversation.dislikes}
            comments={conversation.comments}
          />
        </div>

        <div className={cn('order-2 ml-auto text-right @4xl:ml-0 @4xl:text-left', WIDE_CELL)}>
          <time
            dateTime={conversation.latest_at ?? undefined}
            title={fullTime}
            className={cn(
              'text-text-primary tabular-nums',
              ago === '' ? 'block text-xs @4xl:text-sm' : 'hidden @4xl:block',
            )}
          >
            {shortDateTime(conversation.latest_at, locale, now)}
          </time>
          {ago !== '' && (
            <span className="text-text-secondary block text-xs" title={fullTime}>
              {ago}
            </span>
          )}
        </div>

        <div aria-hidden="true" className="order-7 hidden justify-center @4xl:flex">
          <ChevronRight
            className={cn('size-4', isSelected ? 'text-accent-primary' : 'text-text-tertiary')}
          />
        </div>
      </div>
    </li>
  );
}

/**
 * The report tab: one row per conversation; choosing one opens it in the side
 * panel. When the panel steps to a conversation on another page, the list
 * follows it there, and a new result set returns to the first page.
 */
export default function ConversationTable({
  conversations,
  columns,
  selectedId,
  onOpen,
  isLoading,
  locale,
  exportName,
  emptyHint,
}: {
  conversations: AuditConversation[];
  /** The message columns the CSV lists after each conversation's own. */
  columns: AuditColumn[];
  selectedId: string | null;
  onOpen: (id: string) => void;
  isLoading: boolean;
  locale: string;
  exportName: string;
  emptyHint: string;
}) {
  const localize = useLocalize();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[1]);
  const [shownConversations, setShownConversations] = useState(conversations);
  const [followed, setFollowed] = useState(selectedId);

  /** Reset while rendering, so a new result set never paints on a page it no longer has. */
  if (shownConversations !== conversations) {
    setShownConversations(conversations);
    setPage(1);
  }

  if (followed !== selectedId) {
    setFollowed(selectedId);
    const index = conversations.findIndex((item) => item.id === selectedId);
    if (index !== -1) {
      setPage(Math.floor(index / pageSize) + 1);
    }
  }

  const totalPages = Math.max(1, Math.ceil(conversations.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = useMemo(
    () => conversations.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [conversations, currentPage, pageSize],
  );

  /** One line per message, led by its conversation's columns, every column included. */
  const exportCsv = () => {
    const format: CellFormat = {
      date: (value) => formatDateTime(value, locale),
      agent: (row) => agentLabel(row, localize),
      knowledgeBases: (row) => knowledgeBaseLabels(row, localize).join(', '),
      deletedUser: localize('com_ui_tars_audit_trace_user_deleted'),
    };
    const exported = [...CONVERSATION_COLUMNS, ...columns];
    const headers = exported.map((column) => localize(column.labelKey));
    const body = conversations.flatMap((conversation) => {
      const lead = CONVERSATION_COLUMNS.map((column) =>
        conversationCellText(conversation, column, localize),
      );
      return conversation.messages.map((row) => [
        ...lead,
        ...columns.map((column) => cellText(row, column, format)),
      ]);
    });
    const stamp = toDateValue(new Date()).replace(/-/g, '');
    downloadBlob(
      toCsvBlob(headers, body, csvContinuation(exported, localize)),
      `${exportName}_${stamp}.csv`,
    );
  };

  const now = new Date();
  const messageCount = conversations.reduce((sum, item) => sum + item.messages.length, 0);

  return (
    <div className="space-y-2">
      {conversations.length > 0 && (
        <Toolbar
          summary={localize('com_ui_tars_audit_result_summary', {
            0: String(conversations.length),
            1: String(messageCount),
          })}
          onExport={exportCsv}
          canExport={conversations.length > 0}
        />
      )}

      <div className="@container">
        <div className="data-table-scroll border-border-light max-h-[70vh] overflow-auto rounded-lg border">
          {isLoading && (
            <div className="text-text-secondary flex items-center justify-center gap-2 py-10 text-sm">
              <Spinner className="size-4" />
              {localize('com_ui_loading')}
            </div>
          )}

          {!isLoading && conversations.length === 0 && (
            <div className="text-text-secondary flex flex-col items-center gap-2 py-10 text-sm">
              <Inbox className="size-6" aria-hidden />
              {emptyHint}
            </div>
          )}

          {!isLoading && conversations.length > 0 && (
            <>
              <div
                aria-hidden="true"
                className={cn(
                  'bg-surface-secondary text-text-secondary border-border-light sticky top-0 z-10 hidden border-b text-sm font-medium',
                  WIDE_GRID,
                )}
              >
                {HEADERS.map((key) => (
                  <span
                    key={key}
                    className={cn(
                      'px-3 py-2 whitespace-nowrap',
                      key === 'com_ui_tars_audit_col_message_count' && 'text-center',
                    )}
                  >
                    {localize(key)}
                  </span>
                ))}
                <span />
              </div>
              <ul aria-label={localize('com_ui_tars_audit_tab_report')}>
                {paged.map((conversation) => (
                  <ConversationRow
                    key={conversation.id}
                    conversation={conversation}
                    isSelected={conversation.id === selectedId}
                    locale={locale}
                    now={now}
                    onOpen={() => onOpen(conversation.id)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {conversations.length > 0 && (
        <Pager
          page={currentPage}
          totalPages={totalPages}
          total={conversations.length}
          pageSize={pageSize}
          unit="conversations"
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
