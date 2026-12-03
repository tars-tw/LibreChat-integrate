import { useId, useMemo, useState } from 'react';
import { Radio, Button, Spinner } from '@librechat/client';
import { Inbox, ThumbsUp, ThumbsDown, PanelRightOpen, MessageSquareText } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AuditRow, CellFormat, FeedbackKind } from './helpers';
import type { TranslationKeys } from '~/hooks';
import {
  cellText,
  agentKind,
  agentLabel,
  PAGE_SIZES,
  commentLines,
  relativeTime,
  shortDateTime,
  FEEDBACK_KINDS,
  hasFeedbackKind,
  csvContinuation,
  FEEDBACK_COLUMNS,
  knowledgeBaseLabels,
} from './helpers';
import { downloadBlob, formatDateTime, toCsvBlob, toDateValue } from '../Users/helpers';
import { AgentBadge, CommentBox, RatingBadges } from './Badges';
import { useLocalize } from '~/hooks';
import Toolbar from './Toolbar';
import { cn } from '~/utils';
import Pager from './Pager';

/** The column template once the list is wide enough to read as a table; below that, cards. */
const WIDE_GRID =
  '@5xl:grid @5xl:grid-cols-[6.5rem_minmax(6rem,0.7fr)_minmax(12rem,1.8fr)_minmax(10rem,1.5fr)_minmax(8.5rem,1.1fr)_7.5rem_7.5rem] @5xl:items-start';
const WIDE_CELL = '@5xl:order-none @5xl:px-3 @5xl:py-3';

const HEADERS: TranslationKeys[] = [
  'com_ui_tars_audit_col_rating',
  'com_ui_tars_audit_col_user',
  'com_ui_tars_audit_col_query',
  'com_ui_tars_audit_col_comments',
  'com_ui_tars_audit_col_agent',
  'com_ui_tars_audit_col_created_at',
];

const KIND_LABELS: Record<FeedbackKind, TranslationKeys> = {
  all: 'com_ui_tars_audit_feedback_all',
  like: 'com_ui_tars_audit_col_like',
  dislike: 'com_ui_tars_audit_col_dislike',
  comment: 'com_ui_tars_audit_feedback_commented',
};

const KIND_ICONS: Partial<Record<FeedbackKind, ReactNode>> = {
  like: <ThumbsUp className="text-status-success size-4" />,
  dislike: <ThumbsDown className="text-status-error size-4" />,
  comment: <MessageSquareText className="text-status-warning size-4" />,
};

/** One rated message: a card on a narrow list, a table row on a wide one. */
function FeedbackRow({
  row,
  locale,
  now,
  onOpen,
}: {
  row: AuditRow;
  locale: string;
  now: Date;
  onOpen: () => void;
}) {
  const localize = useLocalize();
  const username = row.username ?? localize('com_ui_tars_audit_trace_user_deleted');
  const conversationName =
    row.conversation_name || localize('com_ui_tars_audit_untitled_conversation');
  const comments = commentLines(row.comments);
  const ago = relativeTime(row.created_at, locale, now.getTime());
  const fullTime = formatDateTime(row.created_at, locale);

  return (
    <li className="border-border-light border-t first:border-t-0">
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-3 text-sm @5xl:gap-0 @5xl:p-0',
          WIDE_GRID,
        )}
      >
        <div className={cn('order-1', WIDE_CELL)}>
          <RatingBadges
            likes={Number(row.like_counts || 0)}
            dislikes={Number(row.dislike_counts || 0)}
          />
        </div>

        <div className={cn('order-2 flex min-w-0 items-center gap-2', WIDE_CELL)}>
          <span className="text-text-primary truncate" title={username}>
            {username}
          </span>
        </div>

        <div className={cn('order-4 min-w-0 basis-full @5xl:basis-auto', WIDE_CELL)}>
          <p className="text-text-primary line-clamp-2 break-words" title={row.user_query ?? ''}>
            {row.user_query || '—'}
          </p>
          <p className="text-text-secondary mt-0.5 truncate text-xs" title={conversationName}>
            {localize('com_ui_tars_audit_in_conversation', { 0: conversationName })}
          </p>
        </div>

        <div className={cn('order-5 min-w-0 basis-full @5xl:basis-auto', WIDE_CELL)}>
          {comments.length > 0 ? (
            <CommentBox lines={comments} />
          ) : (
            <span className="text-text-tertiary hidden @5xl:inline" aria-hidden="true">
              —
            </span>
          )}
        </div>

        <div className={cn('order-6 flex min-w-0', WIDE_CELL)}>
          <AgentBadge label={agentLabel(row, localize)} kind={agentKind(row)} />
        </div>

        <div className={cn('order-3 ml-auto text-right @5xl:ml-0 @5xl:text-left', WIDE_CELL)}>
          <time
            dateTime={row.created_at ?? undefined}
            title={fullTime}
            className={cn(
              'text-text-primary tabular-nums',
              ago === '' ? 'block text-xs @5xl:text-sm' : 'hidden @5xl:block',
            )}
          >
            {shortDateTime(row.created_at, locale, now)}
          </time>
          {ago !== '' && (
            <span className="text-text-secondary block text-xs" title={fullTime}>
              {ago}
            </span>
          )}
        </div>

        <div className={cn('order-7 ml-auto @5xl:ml-0 @5xl:text-right', WIDE_CELL)}>
          <Button type="button" variant="outline" size="xs" onClick={onOpen}>
            <PanelRightOpen className="size-3.5" aria-hidden="true" />
            {localize('com_ui_tars_audit_view_conversation')}
          </Button>
        </div>
      </div>
    </li>
  );
}

/**
 * The feedback tab: every rated or commented message, narrowed by the kind of
 * feedback, each opening its conversation in the side panel at that message.
 */
export default function FeedbackTable({
  rows,
  isLoading,
  locale,
  onOpen,
  exportName,
  emptyHint,
}: {
  rows: AuditRow[];
  isLoading: boolean;
  locale: string;
  onOpen: (row: AuditRow) => void;
  exportName: string;
  emptyHint: string;
}) {
  const localize = useLocalize();
  const kindLabelId = useId();
  const [kind, setKind] = useState<FeedbackKind>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[1]);
  const [shownRows, setShownRows] = useState(rows);

  /** A new result set starts over: every kind, first page. */
  if (shownRows !== rows) {
    setShownRows(rows);
    setKind('all');
    setPage(1);
  }

  const { counts, filtered } = useMemo(() => {
    const tally: Record<FeedbackKind, number> = {
      all: rows.length,
      like: 0,
      dislike: 0,
      comment: 0,
    };
    const kept: AuditRow[] = [];
    for (const row of rows) {
      for (const candidate of ['like', 'dislike', 'comment'] as const) {
        if (hasFeedbackKind(row, candidate)) {
          tally[candidate] += 1;
        }
      }
      if (hasFeedbackKind(row, kind)) {
        kept.push(row);
      }
    }
    return { counts: tally, filtered: kept };
  }, [rows, kind]);

  const kindOptions = useMemo(
    () =>
      FEEDBACK_KINDS.map((value) => ({
        value,
        label: `${localize(KIND_LABELS[value])} ${counts[value]}`,
        icon: KIND_ICONS[value],
      })),
    [counts, localize],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  /** Exports every rated message and every column, whatever kind is on show. */
  const exportCsv = () => {
    const format: CellFormat = {
      date: (value) => formatDateTime(value, locale),
      agent: (row) => agentLabel(row, localize),
      knowledgeBases: (row) => knowledgeBaseLabels(row, localize).join(', '),
      deletedUser: localize('com_ui_tars_audit_trace_user_deleted'),
    };
    const headers = FEEDBACK_COLUMNS.map((column) => localize(column.labelKey));
    const body = rows.map((row) => FEEDBACK_COLUMNS.map((column) => cellText(row, column, format)));
    const stamp = toDateValue(new Date()).replace(/-/g, '');
    downloadBlob(
      toCsvBlob(headers, body, csvContinuation(FEEDBACK_COLUMNS, localize)),
      `${exportName}_${stamp}.csv`,
    );
  };

  const now = new Date();

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span id={kindLabelId} className="sr-only">
            {localize('com_ui_tars_audit_feedback_kind')}
          </span>
          <Radio
            tone="accent"
            options={kindOptions}
            value={kind}
            onChange={(value) => {
              setKind(value as FeedbackKind);
              setPage(1);
            }}
            wrap
            aria-labelledby={kindLabelId}
          />
        </div>
      )}

      {rows.length > 0 && (
        <Toolbar
          summary={localize('com_ui_tars_audit_feedback_summary', {
            0: String(filtered.length),
          })}
          onExport={exportCsv}
          canExport={rows.length > 0}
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

          {!isLoading && filtered.length === 0 && (
            <div className="text-text-secondary flex flex-col items-center gap-2 py-10 text-sm">
              <Inbox className="size-6" aria-hidden />
              {rows.length === 0 ? emptyHint : localize('com_ui_tars_audit_no_data')}
            </div>
          )}

          {!isLoading && filtered.length > 0 && (
            <>
              <div
                aria-hidden="true"
                className={cn(
                  'bg-surface-secondary text-text-secondary border-border-light sticky top-0 z-10 hidden border-b text-sm font-medium',
                  WIDE_GRID,
                )}
              >
                {HEADERS.map((key) => (
                  <span key={key} className="px-3 py-2 whitespace-nowrap">
                    {localize(key)}
                  </span>
                ))}
                <span />
              </div>
              <ul aria-label={localize('com_ui_tars_audit_tab_feedback')}>
                {paged.map((row) => (
                  <FeedbackRow
                    key={row.message_id}
                    row={row}
                    locale={locale}
                    now={now}
                    onOpen={() => onOpen(row)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {filtered.length > 0 && (
        <Pager
          page={currentPage}
          totalPages={totalPages}
          total={filtered.length}
          pageSize={pageSize}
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
