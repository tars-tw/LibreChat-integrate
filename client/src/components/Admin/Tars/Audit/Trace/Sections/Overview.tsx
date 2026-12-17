import { Separator } from '@librechat/client';
import {
  Bot,
  Box,
  Info,
  User,
  Zap,
  Clock,
  Timer,
  Gauge,
  Sheet,
  Image,
  Wrench,
  History,
  Activity,
  Workflow,
  Lightbulb,
  Paperclip,
  TriangleAlert,
} from 'lucide-react';
import type { TraceSummary } from '../summary';
import {
  IdText,
  Dot,
  Note,
  MetaItem,
  MetaStrip,
  TONE_TEXT,
  TraceBanner,
  useSeparators,
} from '../Parts';
import { turnAgentLabel, mirroredEffort, agentVersionLabel } from '../turn';
import { fmtMs, statusLabel, reasoningEffortLabel } from '../layout';
import ModelPath, { ProviderMark } from '../ModelPath';
import { overviewAttachments } from '../documents';
import AttachmentList from '../Attachments';
import { outcomeTone } from '../outcome';
import { didReason } from '../switches';
import { fmtTimestamp } from '../time';
import { useLocalize } from '~/hooks';
import BreakdownMeter from '../Meter';
import { cn } from '~/utils';

/** The run at a glance: banners for unusual runs, then how it ended, who ran which model and what it cost. */
export default function TraceOverview({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const { SEP, DOT } = useSeparators();
  const {
    message,
    user,
    requestRow,
    provenanceRow,
    rawPayload,
    rawTruncated,
    rawOriginalChars,
    isLangflowRoute,
    notAppliedRow,
    unappliedRegenerateCount,
    statusCode,
    isAborted,
  } = summary;
  const provenance = provenanceRow?.payload;
  const storedEffort = rawPayload.reasoning_effort?.toLowerCase().trim();
  const reasoningEffort = summary.mirrored ? mirroredEffort(storedEffort) : storedEffort;
  /** The level is what was asked for; it lights up only when the model did think. */
  const reasoned = didReason(summary.trace);
  const agentVersion = agentVersionLabel(localize, summary.agent);
  const statusTone = outcomeTone(statusCode, isAborted);
  /** With no call to count, the line of tools below already says none was on or used. */
  const showsToolCalls =
    summary.toolCallTotal > 0 || !summary.mirrored || !summary.turnTools.recorded;
  /** Every file the turn could read, once each; an older trace without the list keeps the three fields below. */
  const attachments = overviewAttachments(summary.longTermRow?.payload?.documents ?? [], {
    files: rawPayload.upload_files,
    filename: rawPayload.upload_filename,
  });

  return (
    <>
      {isLangflowRoute && (
        <TraceBanner icon={Workflow}>
          {localize('com_ui_tars_audit_trace_langflow_banner')}
        </TraceBanner>
      )}
      {notAppliedRow != null && (
        <TraceBanner icon={History}>
          {localize('com_ui_tars_audit_trace_regenerate_not_applied_banner')}
        </TraceBanner>
      )}
      {notAppliedRow == null && unappliedRegenerateCount > 0 && (
        <TraceBanner icon={Info}>
          {localize('com_ui_tars_audit_trace_unapplied_regenerate_count', {
            count: unappliedRegenerateCount,
          })}
        </TraceBanner>
      )}
      {rawPayload.replay_of && (
        <TraceBanner icon={History}>
          <IdText>
            {localize('com_ui_tars_audit_trace_replay_banner', { id: rawPayload.replay_of })}
          </IdText>
        </TraceBanner>
      )}
      {rawTruncated && (
        <TraceBanner icon={TriangleAlert}>
          {localize('com_ui_tars_audit_trace_request_raw_truncated_banner', {
            chars: rawOriginalChars?.toLocaleString() ?? '—',
          })}
        </TraceBanner>
      )}

      <div className="border-border-light bg-surface-secondary/40 mb-3.5 rounded-xl border p-3 sm:p-3.5">
        {/* How it ended, then who ran what, then what it cost. */}
        {!isLangflowRoute && (
          <>
            <MetaStrip>
              <MetaItem icon={Activity} label={localize('com_ui_tars_audit_trace_status')}>
                <Dot tone={statusTone} />
                <span className={cn('font-medium whitespace-nowrap', TONE_TEXT[statusTone])}>
                  {statusLabel(localize, statusCode, isAborted)}
                </span>
              </MetaItem>
              {((message.response_latency ?? 0) > 0 || summary.modelPercent != null) && (
                <MetaItem
                  icon={Timer}
                  label={localize('com_ui_tars_audit_trace_response_latency')}
                  hint="label"
                  tooltip={localize('com_ui_tars_audit_trace_response_latency_desc')}
                >
                  <span>
                    {fmtMs(
                      Math.round(
                        (message.response_latency ?? 0) > 0
                          ? (message.response_latency ?? 0) * 1000
                          : summary.modelDurationMs + summary.toolWaitDurationMs,
                      ),
                      localize,
                    )}
                  </span>
                  <BreakdownMeter summary={summary} />
                </MetaItem>
              )}
              <MetaItem icon={Clock} label={localize('com_ui_tars_audit_trace_sent_at')}>
                <span className="text-text-tertiary">{fmtTimestamp(summary.sentAt)}</span>
              </MetaItem>
            </MetaStrip>
            <Separator className="my-2.5" />
          </>
        )}

        <MetaStrip>
          <MetaItem icon={User} label={localize('com_ui_tars_audit_trace_user')}>
            {user?.username || localize('com_ui_tars_audit_trace_user_deleted')}
          </MetaItem>
          {summary.mirrored && (
            <MetaItem icon={Bot} label={localize('com_ui_tars_audit_col_agent')}>
              <IdText>{turnAgentLabel(localize, requestRow, summary.names)}</IdText>
              {agentVersion && (
                <Note>
                  {DOT}
                  {agentVersion}
                </Note>
              )}
            </MetaItem>
          )}
          <MetaItem
            icon={Box}
            mark={summary.provider ? <ProviderMark provider={summary.provider} /> : undefined}
            label={localize('com_ui_tars_audit_trace_model_label')}
          >
            <ModelPath provider={summary.provider} model={message.model_name} strip />
          </MetaItem>
          {/* "off" is a valid non-empty value, so truthiness alone would report it as enabled. */}
          <MetaItem
            icon={Lightbulb}
            label={localize(
              summary.mirrored
                ? 'com_endpoint_reasoning_effort'
                : 'com_ui_tars_audit_trace_reasoning_effort',
            )}
            tooltip={localize('com_ui_tars_audit_trace_reasoning_effort_desc')}
          >
            {rawTruncated ? (
              <Note>—</Note>
            ) : (
              <>
                <Dot tone={reasoned ? 'on' : 'off'} />
                <span className={reasoned ? 'text-status-success' : 'text-text-tertiary'}>
                  {reasoningEffortLabel(localize, reasoningEffort)}
                </span>
              </>
            )}
          </MetaItem>
        </MetaStrip>

        {!isLangflowRoute && (
          <>
            <Separator className="my-2.5" />
            <MetaStrip>
              <MetaItem
                icon={Zap}
                label={localize('com_ui_tars_audit_trace_token_usage')}
                tooltip={localize('com_ui_tars_audit_trace_token_usage_desc')}
              >
                <span>{(summary.totalIn + summary.totalOut).toLocaleString()}</span>
                <Note>
                  {DOT}
                  {localize('com_ui_tars_audit_trace_input')} {summary.totalIn.toLocaleString()}
                  {DOT}
                  {localize('com_ui_tars_audit_trace_output')} {summary.totalOut.toLocaleString()}
                  {summary.totalReasoning > 0 &&
                    localize('com_ui_tars_audit_trace_output_thinking', {
                      tokens: summary.totalReasoning.toLocaleString(),
                    })}
                  {summary.mirrored && summary.usageEstimated && (
                    <>
                      {DOT}
                      {localize('com_ui_tars_audit_trace_estimated')}
                    </>
                  )}
                </Note>
              </MetaItem>
              {showsToolCalls && (
                <MetaItem
                  icon={Wrench}
                  label={localize('com_ui_tars_audit_trace_tool_calls')}
                  hint="label"
                  tooltip={localize(
                    summary.toolCancelledCount > 0
                      ? 'com_ui_tars_audit_trace_tool_calls_desc_cancelled'
                      : 'com_ui_tars_audit_trace_tool_calls_desc',
                  )}
                >
                  {summary.toolCallTotal}
                  {summary.toolCallTotal > 0 && (
                    <Note>
                      {summary.toolSuccessCount} {localize('com_ui_tars_audit_trace_success')}
                      {DOT}
                      <span className={cn(summary.toolFailDisplayCount > 0 && TONE_TEXT.bad)}>
                        {summary.toolFailDisplayCount} {localize('com_ui_tars_audit_trace_fail')}
                      </span>
                      {summary.toolCancelledCount > 0 && (
                        <>
                          {DOT}
                          {summary.toolCancelledCount} {localize('com_ui_cancelled')}
                        </>
                      )}
                    </Note>
                  )}
                </MetaItem>
              )}
              {summary.promptTps != null && (
                <MetaItem
                  icon={Zap}
                  label={localize('com_ui_tars_audit_trace_prompt_tps')}
                  tooltip={localize('com_ui_tars_audit_trace_prompt_tps_desc')}
                >
                  {localize('com_ui_tars_audit_trace_tokens_per_second', {
                    tps: summary.promptTps.toFixed(2),
                  })}
                </MetaItem>
              )}
              {summary.tps != null && (
                <MetaItem
                  icon={Gauge}
                  label={localize('com_ui_tars_audit_trace_tps')}
                  tooltip={localize(
                    summary.mirrored
                      ? 'com_ui_tars_audit_trace_tps_desc_reasoning'
                      : 'com_ui_tars_audit_trace_tps_desc',
                  )}
                >
                  {localize('com_ui_tars_audit_trace_tokens_per_second', {
                    tps: summary.tps.toFixed(2),
                  })}
                </MetaItem>
              )}
            </MetaStrip>
          </>
        )}

        {attachments.length > 0 && (
          <>
            <Separator className="my-2.5" />
            <MetaStrip>
              <MetaItem
                icon={Paperclip}
                label={localize('com_ui_tars_audit_trace_attachments')}
                tooltip={localize('com_ui_tars_audit_trace_attachments_desc')}
              >
                <AttachmentList files={attachments} />
              </MetaItem>
            </MetaStrip>
          </>
        )}
        {attachments.length === 0 &&
          (rawPayload.upload_filename ||
            (provenance?.data_files?.length ?? 0) > 0 ||
            (provenance?.image_input_count ?? 0) > 0) && (
            <>
              <Separator className="my-2.5" />
              <MetaStrip>
                {rawPayload.upload_filename && (
                  <MetaItem
                    icon={Paperclip}
                    label={localize('com_ui_tars_audit_trace_upload_file')}
                  >
                    {rawPayload.upload_filename}
                  </MetaItem>
                )}
                {(provenance?.data_files?.length ?? 0) > 0 && (
                  <MetaItem icon={Sheet} label={localize('com_ui_tars_audit_trace_data_files')}>
                    {provenance?.data_files?.join(SEP)}
                  </MetaItem>
                )}
                {(provenance?.image_input_count ?? 0) > 0 && (
                  <MetaItem icon={Image} label={localize('com_ui_tars_audit_trace_image_inputs')}>
                    {localize('com_ui_tars_audit_trace_records_unit', {
                      count: provenance?.image_input_count ?? 0,
                    })}
                  </MetaItem>
                )}
              </MetaStrip>
            </>
          )}
      </div>
    </>
  );
}
