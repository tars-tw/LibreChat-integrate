import { useRef, useState } from 'react';
import { Activity, FileSearch } from 'lucide-react';
import {
  Alert,
  Spinner,
  OGDialog,
  EmptyState,
  OGDialogTitle,
  OGDialogContent,
} from '@librechat/client';
import type { TraceFeedbackData } from './Feedback';
import {
  DialogBar,
  ScrollBox,
  DialogFrame,
  ErrorDetails,
  TraceErrorAlert,
  TraceErrorBoundary,
  TraceMessageContext,
} from './Parts';
import { useTarsAuditMessageTraceQuery } from '~/data-provider';
import { traceErrorInfo } from './errors';
import { useLocalize } from '~/hooks';
import TraceReplay from './Replay';
import TraceMenu from './Menu';
import TraceView from './View';

/** Consecutive clicks on the header icon needed to reveal (or re-hide) the Tool Memory section. */
const TOOL_MEMORY_UNLOCK_CLICKS = 5;
const TOOL_MEMORY_CLICK_WINDOW_MS = 1500;

/**
 * The 執行明細 dialog for one audited message. It mounts only while open, and
 * the query keeps no cache, so every opening fetches the latest trace.
 */
export default function TraceDialog({
  messageId,
  feedback,
  onClose,
}: {
  messageId: string;
  /** What the user thought of the reply, as the report lists it. */
  feedback?: TraceFeedbackData;
  onClose: () => void;
}) {
  const localize = useLocalize();
  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogContent className="flex max-h-[90vh] w-11/12 max-w-7xl flex-col overflow-hidden">
        {/* The report page is this dialog's parent: a crash anywhere in the panel stays here, closable. */}
        <TraceErrorBoundary
          title={localize('com_ui_tars_audit_trace_view_error')}
          fallback={(error) => (
            <div className="pr-8">
              {/* The dialog still needs its accessible name once the header is gone. */}
              <OGDialogTitle className="sr-only">
                {localize('com_ui_tars_audit_trace_dialog_title')}
              </OGDialogTitle>
              <Alert variant="warning" role="alert">
                <div className="text-xs">
                  <p className="font-medium">{localize('com_ui_tars_audit_trace_view_error')}</p>
                  <p className="text-text-secondary mt-1">
                    {localize('com_ui_tars_audit_trace_err_render_hint')}
                  </p>
                  <ErrorDetails details={`${messageId} · ${error.message}`} />
                </div>
              </Alert>
            </div>
          )}
        >
          <TraceDialogPanel key={messageId} messageId={messageId} feedback={feedback} />
        </TraceErrorBoundary>
      </OGDialogContent>
    </OGDialog>
  );
}

/** The header and body; a child of the dialog's boundary, so anything it throws is caught there. */
function TraceDialogPanel({
  messageId,
  feedback,
}: {
  messageId: string;
  feedback?: TraceFeedbackData;
}) {
  const localize = useLocalize();
  const query = useTarsAuditMessageTraceQuery(messageId);
  const [toolMemoryOpen, setToolMemoryOpen] = useState(false);
  const iconClicksRef = useRef<{ count: number; lastAt: number | null }>({
    count: 0,
    lastAt: null,
  });

  const handleIconClick = () => {
    const now = Date.now();
    const { count, lastAt } = iconClicksRef.current;
    const nextCount =
      lastAt !== null && now - lastAt <= TOOL_MEMORY_CLICK_WINDOW_MS ? count + 1 : 1;
    if (nextCount >= TOOL_MEMORY_UNLOCK_CLICKS) {
      iconClicksRef.current = { count: 0, lastAt: null };
      setToolMemoryOpen((prev) => !prev);
      return;
    }
    iconClicksRef.current = { count: nextCount, lastAt: now };
  };

  const renderBody = () => {
    if (query.isLoading) {
      return (
        <div className="text-text-secondary flex justify-center py-6" role="status">
          <Spinner className="size-5" />
          <span className="sr-only">{localize('com_ui_tars_audit_trace_loading')}</span>
        </div>
      );
    }
    /** A gone message is an answer, not a failure; anything else says why and what to do. */
    if (query.isError) {
      const info = traceErrorInfo(query.error);
      return info.kind === 'message_not_found' ? (
        <EmptyState icon={FileSearch} title={localize('com_ui_tars_audit_trace_not_found')} />
      ) : (
        <TraceErrorAlert info={info} context={messageId} onRetry={() => query.refetch()} />
      );
    }
    if (!query.data?.trace?.length) {
      return <EmptyState icon={FileSearch} title={localize('com_ui_tars_audit_trace_no_data')} />;
    }
    /** TraceView summarizes the trace before its own boundary renders; this one catches that. */
    return (
      <TraceErrorBoundary
        title={localize('com_ui_tars_audit_trace_view_error')}
        hint={localize('com_ui_tars_audit_trace_err_render_hint')}
        resetKey={query.data}
      >
        <TraceMessageContext.Provider value={query.data.message.id}>
          <TraceView data={query.data} feedback={feedback} showToolMemory={toolMemoryOpen} />
        </TraceMessageContext.Provider>
      </TraceErrorBoundary>
    );
  };

  return (
    <DialogFrame>
      <DialogBar>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              tabIndex={-1}
              aria-label={localize('com_ui_tars_audit_trace_dialog_title')}
              onClick={handleIconClick}
              className="bg-surface-tertiary text-text-secondary flex size-7 shrink-0 cursor-default items-center justify-center rounded-lg select-none focus:outline-none"
            >
              <Activity className="size-4" aria-hidden="true" />
            </button>
            <OGDialogTitle>{localize('com_ui_tars_audit_trace_dialog_title')}</OGDialogTitle>
          </div>
          <div className="flex items-center gap-1.5">
            {query.data?.trace?.length ? <TraceReplay data={query.data} /> : null}
            {query.data && <TraceMenu data={query.data} />}
          </div>
        </div>
      </DialogBar>
      <ScrollBox
        content={query.data}
        className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5"
      >
        {renderBody()}
      </ScrollBox>
    </DialogFrame>
  );
}
