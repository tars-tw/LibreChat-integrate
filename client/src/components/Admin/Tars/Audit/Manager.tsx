import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger, useToastContext } from '@librechat/client';
import type { TTarsAuditQuery } from 'librechat-data-provider';
import type { ResultCounts } from './Summary';
import type { FilterState } from './Filters';
import {
  agentLabel,
  MESSAGE_COLUMNS,
  feedbackTotals,
  conversationKey,
  groupConversations,
  latestFeedbackRows,
} from './helpers';
import { useTarsAuditOptionsQuery, useTarsAuditReportQuery } from '~/data-provider';
import Filters, { initialFilters } from './Filters';
import ConversationTable from './Conversations';
import ConversationDrawer from './Drawer';
import FeedbackTable from './Feedback';
import Statistics from './Statistics';
import { useLocalize } from '~/hooks';
import Summary from './Summary';

/** `TabsContent` ships with `mt-2 p-6`; each panel owns its own spacing instead. */
const TAB_PANEL = 'mt-3 p-0';
/**
 * The table panels stay mounted, so their expanded rows and pages survive a look at
 * another tab; only a new result set resets them. Radix never sets `hidden` on a
 * force-mounted panel, so the inactive state hides it here.
 */
const KEPT_TAB_PANEL = `${TAB_PANEL} data-[state=inactive]:hidden`;

type ResultTab = 'report' | 'feedback' | 'stats';

/** A tab's result count, lit with the brand accent on the tab in view. */
function TabCount({ count, active }: { count: number; active: boolean }) {
  return (
    <span
      className={`ml-2 rounded-full px-2 py-0.5 text-xs tabular-nums ${
        active
          ? 'bg-accent-primary/10 text-accent-primary'
          : 'bg-surface-tertiary text-text-secondary'
      }`}
    >
      {count.toLocaleString()}
    </span>
  );
}

const toQuery = (filters: FilterState): TTarsAuditQuery => ({
  start_date: filters.start,
  end_date: filters.end,
  filter_user_ids: filters.userIds,
  agent_ids: filters.agentIds,
  knowledge_base_ids: filters.knowledgeBaseIds,
  query_filter: filters.keyword.trim(),
});

/** Message audit report (訊息稽核報表): filters on top, three result tabs below. */
export default function AuditManager() {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();

  const [filters, setFilters] = useState<FilterState>(initialFilters);
  /** The filter form folds into a line of its conditions once a search has run. */
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [tab, setTab] = useState<ResultTab>('report');
  /** Null until the operator runs a search, which is what gates the query. */
  const [submitted, setSubmitted] = useState<TTarsAuditQuery | null>(null);
  const [feedbackOnly, setFeedbackOnly] = useState(false);
  /** The conversation open in the side panel; a new search closes it. */
  const [openConversationId, setOpenConversationId] = useState<string | null>(null);
  /** The message the panel was opened for from the feedback tab, brought into view there. */
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);

  const optionsQuery = useTarsAuditOptionsQuery();
  const reportQuery = useTarsAuditReportQuery(submitted);

  useEffect(() => {
    if (optionsQuery.error != null) {
      showToast({
        message: localize('com_ui_tars_audit_options_failed'),
        status: 'error',
      });
    }
  }, [optionsQuery.error, showToast, localize]);

  useEffect(() => {
    if (reportQuery.error != null) {
      showToast({
        message: localize('com_ui_tars_audit_query_failed'),
        status: 'error',
      });
    }
  }, [reportQuery.error, showToast, localize]);

  const report = reportQuery.data;

  const feedbackRows = useMemo(() => latestFeedbackRows(report?.data ?? []), [report]);

  /**
   * The feedback filter is applied here rather than upstream: pwc_tars has no
   * such parameter, and the rows it needs are already in the response. Messages
   * are filtered before grouping, so a conversation with no rated message drops out.
   */
  const visibleRows = useMemo(() => {
    const rows = report?.data ?? [];
    if (!feedbackOnly) {
      return rows;
    }
    const rated = new Set(feedbackRows.map((row) => row.message_id));
    return rows.filter((row) => rated.has(row.message_id));
  }, [report, feedbackOnly, feedbackRows]);

  const conversations = useMemo(() => groupConversations(visibleRows), [visibleRows]);

  const totals = useMemo(() => feedbackTotals(feedbackRows), [feedbackRows]);

  /** The headline numbers, over the same rows the report tab lists, in one pass. */
  const counts = useMemo((): ResultCounts => {
    const users = new Set<string>();
    const agents = new Set<string>();
    let messages = 0;
    for (const conversation of conversations) {
      messages += conversation.messages.length;
      for (const row of conversation.messages) {
        users.add(row.user_id ?? row.username ?? '');
        if (row.agent_id != null) {
          agents.add(row.agent_id);
        }
      }
    }
    return {
      conversations: conversations.length,
      messages,
      users: users.size,
      agents: agents.size,
      likes: totals.likes,
      dislikes: totals.dislikes,
    };
  }, [conversations, totals]);
  const isLoading = reportQuery.isFetching;
  const hasRun = submitted != null;

  /** Searching again with the same filters must still read the latest records. */
  const runSearch = (next: FilterState = filters) => {
    const query = toQuery(next);
    setOpenConversationId(null);
    setFocusMessageId(null);
    setFiltersCollapsed(true);
    setFeedbackOnly(next.feedbackOnly);
    if (submitted != null && JSON.stringify(query) === JSON.stringify(submitted)) {
      reportQuery.refetch();
      return;
    }
    setSubmitted(query);
  };

  /** Deleted agents keep their history; the picker offers the ones this result named. */
  const missingAgents = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of report?.data ?? []) {
      if (row.agent_id != null && row.agent_name == null && !seen.has(row.agent_id)) {
        seen.set(row.agent_id, agentLabel(row, localize));
      }
    }
    return [...seen].map(([id, label]) => ({ id, label }));
  }, [report, localize]);

  const emptyHint = hasRun
    ? localize('com_ui_tars_audit_no_data')
    : localize('com_ui_tars_audit_prompt');

  return (
    <div className="space-y-4">
      <Filters
        filters={filters}
        onChange={setFilters}
        onSubmit={runSearch}
        collapsed={filtersCollapsed}
        onCollapsedChange={setFiltersCollapsed}
        isLoading={isLoading}
        options={optionsQuery.data}
        optionsLoading={optionsQuery.isFetching}
        missingAgents={missingAgents}
      />

      {hasRun && <Summary counts={counts} isLoading={isLoading} />}

      <Tabs value={tab} onValueChange={(value) => setTab(value as ResultTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="report" variant="underline">
            {localize('com_ui_tars_audit_tab_report')}
            {hasRun && <TabCount count={conversations.length} active={tab === 'report'} />}
          </TabsTrigger>
          <TabsTrigger value="feedback" variant="underline">
            {localize('com_ui_tars_audit_tab_feedback')}
            {hasRun && <TabCount count={feedbackRows.length} active={tab === 'feedback'} />}
          </TabsTrigger>
          <TabsTrigger value="stats" variant="underline">
            {localize('com_ui_tars_audit_tab_stats')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="report" className={KEPT_TAB_PANEL} forceMount>
          <ConversationTable
            conversations={conversations}
            columns={MESSAGE_COLUMNS}
            selectedId={openConversationId}
            onOpen={(id) => {
              setOpenConversationId(id);
              setFocusMessageId(null);
            }}
            isLoading={isLoading}
            locale={i18n.language}
            exportName="AuditReport"
            emptyHint={emptyHint}
          />
        </TabsContent>

        <TabsContent value="feedback" className={KEPT_TAB_PANEL} forceMount>
          <FeedbackTable
            rows={feedbackRows}
            isLoading={isLoading}
            locale={i18n.language}
            onOpen={(row) => {
              setOpenConversationId(conversationKey(row));
              setFocusMessageId(row.message_id);
            }}
            exportName="FeedbackReport"
            emptyHint={emptyHint}
          />
        </TabsContent>

        <TabsContent value="stats" className={TAB_PANEL}>
          {hasRun && submitted != null ? (
            <Statistics
              rows={visibleRows}
              start={submitted.start_date}
              end={submitted.end_date}
              locale={i18n.language}
            />
          ) : (
            <div className="text-text-secondary py-12 text-center text-sm">{emptyHint}</div>
          )}
        </TabsContent>
      </Tabs>

      <ConversationDrawer
        conversations={conversations}
        openId={openConversationId}
        focusMessageId={focusMessageId}
        locale={i18n.language}
        onNavigate={(id) => {
          setOpenConversationId(id);
          setFocusMessageId(null);
        }}
        onClose={() => {
          setOpenConversationId(null);
          setFocusMessageId(null);
        }}
      />
    </div>
  );
}
