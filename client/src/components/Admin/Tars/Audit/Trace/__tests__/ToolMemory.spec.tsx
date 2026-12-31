import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { TARS_TRACE_EVENT, normalizeTarsMessageTrace } from 'librechat-data-provider';
import type { TTarsMessageTrace } from 'librechat-data-provider';
import TraceToolMemory from '../Sections/ToolMemory';
import { buildTraceDownloadText } from '../report';
import { summarizeTrace } from '../summary';
import TraceView from '../View';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: {} }),
}));

function makeTrace(
  toolMemoryPayload?: Record<string, unknown>,
  extra?: {
    calledTools?: string[];
    servers?: Record<string, string>;
  },
): TTarsMessageTrace {
  const traceRows: Record<string, unknown>[] = [];
  if (toolMemoryPayload) {
    traceRows.push({
      id: 'row-tm',
      seq: 1,
      message_id: 'msg-1',
      event_type: TARS_TRACE_EVENT.toolMemory,
      started_at: '2026-12-30T02:00:00Z',
      payload: toolMemoryPayload,
    });
  }
  (extra?.calledTools ?? []).forEach((toolName, index) => {
    traceRows.push({
      id: `row-call-${index}`,
      seq: index + 2,
      message_id: 'msg-1',
      event_type: TARS_TRACE_EVENT.toolCall,
      tool_name: toolName,
      started_at: '2026-12-30T02:00:01Z',
      payload: { input: {} },
    });
  });

  const normalized = normalizeTarsMessageTrace({
    message: {
      id: 'msg-1',
      conversation_id: 'conv-1',
      model_name: 'gpt-4o-mini',
      created_at: '2026-12-30T02:00:00Z',
      query: '跑月結異常稽核',
      response: '已完成',
      status: 200,
    },
    user: { id: 'u-1', username: 'Admin', email: 'admin@example.com', user_groups: [] },
    trace: traceRows,
    conversation_history: [],
  });
  if (!normalized) {
    throw new Error('Failed to normalize sample trace');
  }
  return {
    ...normalized,
    ...(extra?.servers ? { names: { servers: extra.servers } } : {}),
  };
}

describe('TraceToolMemory section and report export', () => {
  it('renders nothing when the trace has no tool_memory row', () => {
    const summary = summarizeTrace(makeTrace());
    const { container } = render(<TraceToolMemory summary={summary} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders deduplicated short MCP tool pills, called highlights, collapsible raw candidates, and full report export', async () => {
    const summary = summarizeTrace(
      makeTrace(
        {
          mode: 'filtered',
          shadow_mode: true,
          embedding_profile: 'embedding-0001',
          retrieval_ms: 142,
          total_tools: 60,
          bound_tools: 12,
          deferred_tools: 48,
          baseline_schema_tokens: 9000,
          bound_schema_tokens: 1800,
          injected_context_tokens_est: 240,
          saved_schema_tokens_est: 7200,
          matched_sop_ids: ['sop-fin-close'],
          track_a_tools: [
            'me_auth_me_mcp_tars_bug-issue-tracker',
            'list_issues_mcp_tars_bug-issue-tracker',
          ],
          track_b_tools: [
            'me_auth_me_mcp_tars_bug-issue-tracker',
            'get_board_mcp_tars_bug-issue-tracker',
            'list_notifications_mcp_tars_bug-issue-tracker',
          ],
          intersection_tools: ['me_auth_me_mcp_tars_bug-issue-tracker'],
          sop_only_tools: ['list_issues_mcp_tars_bug-issue-tracker'],
          search_only_tools: ['get_board_mcp_tars_bug-issue-tracker'],
          core_tools: ['tars_core_status'],
          recommended_tools: [
            'get_board_mcp_tars_bug-issue-tracker',
            'list_issues_mcp_tars_bug-issue-tracker',
            'me_auth_me_mcp_tars_bug-issue-tracker',
            'tars_core_status',
          ],
          skipped_reason: 'session_cached',
          tool_search_calls: 1,
          load_all_triggered: true,
          discovered_tools: ['sec_check_certificate_expiry_mcp_tars_bug-issue-tracker'],
        },
        {
          calledTools: [
            'me_auth_me_mcp_tars_bug-issue-tracker',
            'list_issues_mcp_tars_bug-issue-tracker',
          ],
          servers: { 'tars_bug-issue-tracker': 'Bug Tracker' },
        },
      ),
    );

    render(<TraceToolMemory summary={summary} />);

    // Collapsed header exposes mode, shadow badge, and latency without middle-dot separators.
    const toggle = screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ });
    expect(toggle).toHaveTextContent('com_ui_tars_audit_trace_tool_memory_mode_filtered');
    expect(toggle).toHaveTextContent('com_ui_tars_tool_memory_shadow_mode');
    expect(toggle).toHaveTextContent('com_ui_tars_audit_trace_duration_ms:{"value":142}');
    expect(document.body.textContent).not.toContain('·');

    await userEvent.click(toggle);

    // No middle-dot characters anywhere in visible text or pill tooltips after expansion.
    expect(document.body.textContent).not.toContain('·');
    for (const el of document.querySelectorAll('[title]')) {
      expect(el.getAttribute('title')).not.toContain('·');
    }

    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_mode_filtered'),
    ).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_tool_memory_shadow_mode')).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_reason_session_cached'),
    ).toBeInTheDocument();
    expect(screen.getByText('embedding-0001')).toBeInTheDocument();
    expect(screen.getByText('sop-fin-close')).toBeInTheDocument();

    // Segmented token meter displays savings headline, per-share color legend, and keeps original/actual totals in the HoverCard.
    expect(
      screen.getByText(
        'com_ui_tars_audit_trace_tool_memory_tokens_saved_headline:{"pct":80,"saved":"7,200"}',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('com_ui_tars_audit_trace_tool_memory_tokens_hover_baseline_bar'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_bound_label 1,800'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_injected_label 240'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_saved_label 7,200'),
    ).toBeInTheDocument();
    const tokenMeter = screen.getByRole('img', {
      name: /com_ui_tars_audit_trace_tool_memory_tokens_saved_label/,
    });
    expect(tokenMeter).toHaveAttribute(
      'aria-label',
      expect.stringContaining('com_ui_tars_audit_trace_tool_memory_tokens_bound_label'),
    );
    expect(tokenMeter).toHaveAttribute(
      'aria-label',
      expect.stringContaining('com_ui_tars_audit_trace_tool_memory_tokens_injected_label'),
    );

    // Hovering the token meter reveals baseline (full multi-color bar swatch) vs actual sent (bound + injected swatch) totals.
    await userEvent.hover(tokenMeter);
    const hoverBaseline = await screen.findByText(
      'com_ui_tars_audit_trace_tool_memory_tokens_hover_baseline_bar',
    );
    expect(hoverBaseline).toBeInTheDocument();
    expect(
      hoverBaseline.parentElement?.querySelector('[aria-hidden="true"]')?.querySelectorAll('span'),
    ).toHaveLength(3);
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_value:{"tokens":"9,000"}'),
    ).toBeInTheDocument();
    const hoverActual = screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_hover_actual');
    expect(hoverActual).toBeInTheDocument();
    expect(
      hoverActual.parentElement?.querySelector('[aria-hidden="true"]')?.querySelectorAll('span'),
    ).toHaveLength(2);
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_value:{"tokens":"2,040"}'),
    ).toBeInTheDocument();
    await userEvent.unhover(tokenMeter);

    // Preloaded breakdown shows clean stripped MCP names once each (no raw `_mcp_tars_*` wall).
    expect(screen.getByText('com_ui_tars_audit_trace_tool_memory_breakdown')).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_called_summary:{"called":2,"total":4}'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('me_auth_me')).toHaveLength(1);
    expect(screen.getAllByText('list_issues')).toHaveLength(1);
    expect(screen.getAllByText('get_board')).toHaveLength(1);
    expect(screen.getAllByText('tars_core_status')).toHaveLength(1);
    expect(screen.getByText('sec_check_certificate_expiry')).toBeInTheDocument();
    expect(screen.queryByText('me_auth_me_mcp_tars_bug-issue-tracker')).not.toBeInTheDocument();

    // Single MCP server is summarized once instead of repeating a prefix on every pill.
    expect(screen.getByText('com_ui_mcp_servers Bug Tracker')).toBeInTheDocument();

    // Raw candidate pool (including dropped candidate `list_notifications`) is collapsed by default.
    expect(screen.queryByText('list_notifications')).not.toBeInTheDocument();
    const candidatesToggle = screen.getByRole('button', {
      name: 'com_ui_tars_audit_trace_tool_memory_candidates_toggle_unselected:{"sop":2,"search":3,"dropped":1}',
    });
    await userEvent.click(candidatesToggle);
    expect(screen.getByText('com_ui_tars_audit_trace_tool_memory_unselected')).toBeInTheDocument();
    expect(screen.getAllByText('list_notifications').length).toBeGreaterThanOrEqual(2);

    // Plain-text download report retains full raw identifiers for exact reproduction.
    const report = buildTraceDownloadText(
      (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
      summary,
    );
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_mode_filtered');
    expect(report).toContain('com_ui_tars_tool_memory_shadow_mode');
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_reason_session_cached');
    expect(report).toContain(
      'com_ui_tars_audit_trace_tool_memory_tokens_range:{"baseline":"9,000","bound":"1,800"}',
    );
    expect(report).toContain(
      'com_ui_tars_audit_trace_tool_memory_tokens_saved:{"saved":"7,200","pct":" (80%)"}',
    );
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_sop_tokens:{"tokens":"240"}');
    expect(report).toContain('tars_core_status');
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_load_all_triggered');
    expect(report).toContain('sec_check_certificate_expiry_mcp_tars_bug-issue-tracker');
    expect(report).toContain('sop-fin-close');
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_intersection');
    expect(report).toContain('me_auth_me_mcp_tars_bug-issue-tracker');
  });

  it('adds server prefix on pills when preloaded tools come from multiple MCP servers', async () => {
    const summary = summarizeTrace(
      makeTrace(
        {
          mode: 'filtered',
          total_tools: 30,
          bound_tools: 2,
          deferred_tools: 28,
          intersection_tools: ['list_issues_mcp_tars_jira'],
          search_only_tools: ['post_msg_mcp_tars_slack'],
          recommended_tools: ['list_issues_mcp_tars_jira', 'post_msg_mcp_tars_slack'],
        },
        {
          servers: { tars_jira: 'Jira', tars_slack: 'Slack' },
        },
      ),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );

    expect(screen.getByText('Jira /')).toBeInTheDocument();
    expect(screen.getByText('Slack /')).toBeInTheDocument();
    expect(screen.getByText('list_issues')).toBeInTheDocument();
    expect(screen.getByText('post_msg')).toBeInTheDocument();
  });

  it('falls back to Final preloaded tools row when tier buckets are absent (e.g. anchored_restored)', async () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'filtered',
        skipped_reason: 'anchored_restored',
        total_tools: 30,
        bound_tools: 2,
        deferred_tools: 28,
        recommended_tools: ['tool_alpha', 'tool_beta'],
      }),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );

    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_final_preloaded'),
    ).toBeInTheDocument();
    expect(screen.getByText('tool_alpha')).toBeInTheDocument();
    expect(screen.getByText('tool_beta')).toBeInTheDocument();
  });

  it('falls back to raw skipped_reason text when reason code is unknown', async () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'skipped',
        skipped_reason: 'custom_future_reason',
        total_tools: 10,
        bound_tools: 10,
        deferred_tools: 0,
      }),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );
    expect(screen.getByText('custom_future_reason')).toBeInTheDocument();

    const report = buildTraceDownloadText(
      (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
      summary,
    );
    expect(report).toContain('com_ui_tars_audit_trace_tool_memory_mode_skipped');
    expect(report).toContain('custom_future_reason');
  });

  it('localizes disabled_remote and invalid_payload skipped reasons', async () => {
    for (const [reason, expectedKey] of [
      ['disabled_remote', 'com_ui_tars_audit_trace_tool_memory_reason_disabled_remote'],
      ['invalid_payload', 'com_ui_tars_audit_trace_tool_memory_reason_invalid_payload'],
    ] as const) {
      const summary = summarizeTrace(
        makeTrace({
          mode: 'skipped',
          skipped_reason: reason,
          total_tools: 10,
          bound_tools: 10,
          deferred_tools: 0,
        }),
      );
      const { unmount } = render(<TraceToolMemory summary={summary} />);
      await userEvent.click(
        screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
      );
      expect(screen.getByText(expectedKey)).toBeInTheDocument();
      unmount();
    }
  });

  it('shows Personal SOP candidates directly without candidate-pool toggle in light mode', async () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'light',
        total_tools: 8,
        bound_tools: 8,
        deferred_tools: 0,
        matched_sop_ids: ['sop-light'],
        track_a_tools: ['tool_a'],
        track_b_tools: [],
        intersection_tools: [],
      }),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );
    expect(screen.getByText('com_ui_tars_audit_trace_tool_memory_track_a')).toBeInTheDocument();
    expect(screen.getByText('tool_a')).toBeInTheDocument();
    expect(
      screen.queryByText('com_ui_tars_audit_trace_tool_memory_track_b'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('com_ui_tars_audit_trace_tool_memory_intersection'),
    ).not.toBeInTheDocument();
  });

  it('hides the tool_memory section in TraceView by default and opens it when showToolMemory is enabled', () => {
    const trace = makeTrace({
      mode: 'filtered',
      total_tools: 60,
      bound_tools: 10,
      deferred_tools: 50,
      baseline_schema_tokens: 7889,
      bound_schema_tokens: 1560,
      injected_context_tokens_est: 1502,
      saved_schema_tokens_est: 4827,
      matched_sop_ids: ['sop-fin-close'],
      intersection_tools: ['fin_list_cost_centers'],
      recommended_tools: ['fin_list_cost_centers'],
    });

    const { rerender } = render(<TraceView data={trace} />);
    expect(
      screen.queryByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    ).not.toBeInTheDocument();

    rerender(<TraceView data={trace} showToolMemory />);

    expect(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_mode_filtered'),
    ).toBeInTheDocument();
    expect(screen.getByText('sop-fin-close')).toBeInTheDocument();
  });

  it('renders full-load token meter without negative savings when shadow or light mode binds all tools', async () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'filtered',
        shadow_mode: true,
        total_tools: 60,
        bound_tools: 60,
        deferred_tools: 0,
        baseline_schema_tokens: 15505,
        bound_schema_tokens: 15505,
        injected_context_tokens_est: 472,
        saved_schema_tokens_est: -472,
      }),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );

    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_full_loaded:{"bound":"15,505"}'),
    ).toBeInTheDocument();
    const tokenMeter = screen.getByRole('img', {
      name: /com_ui_tars_audit_trace_tool_memory_tokens_bound_label/,
    });
    expect(tokenMeter.getAttribute('aria-label')).not.toContain('tokens_saved_label');
    await userEvent.hover(tokenMeter);
    expect(
      await screen.findByText('com_ui_tars_audit_trace_tool_memory_tokens_hover_actual_bar'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_value:{"tokens":"15,977"}'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_hover_baseline'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_audit_trace_tool_memory_tokens_value:{"tokens":"15,505"}'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('·');
  });

  it('highlights degraded timeout reason and latency in the collapsed header', () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'skipped',
        skipped_reason: 'timeout',
        retrieval_ms: 1200,
        total_tools: 30,
        bound_tools: 30,
        deferred_tools: 0,
      }),
    );

    render(<TraceToolMemory summary={summary} />);
    const toggle = screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ });
    expect(toggle).toHaveTextContent('com_ui_tars_audit_trace_tool_memory_reason_timeout');
    expect(toggle).toHaveTextContent('com_ui_tars_audit_trace_duration_seconds:{"value":"1.20"}');
    expect(document.body.textContent).not.toContain('·');
  });

  it('expands matched personal SOP cards to reveal description, steps, tools, triggers, and ID', async () => {
    const summary = summarizeTrace(
      makeTrace(
        {
          mode: 'filtered',
          total_tools: 40,
          bound_tools: 4,
          deferred_tools: 36,
          matched_sop_ids: ['sop-health-1', 'sop-id-only'],
          matched_sops: [
            {
              id: 'sop-health-1',
              name: '服務健康檢查 SOP',
              description: '檢查 Issue Tracker 服務狀態後輸出簡報摘要',
              triggers: ['檢查服務狀態', 'health check'],
              tools: ['health_health_mcp_tars_bug-issue-tracker'],
              workflow_steps: ['1. 呼叫 health_health 檢查服務狀態', '2. 彙整結果回報'],
            },
          ],
          sop_only_tools: ['health_health_mcp_tars_bug-issue-tracker'],
          recommended_tools: ['health_health_mcp_tars_bug-issue-tracker'],
        },
        {
          servers: { tars_bug_issue_tracker: 'Issue_Tracker_API' },
          calledTools: ['health_health_mcp_tars_bug-issue-tracker'],
        },
      ),
    );

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );

    // SOP details stay collapsed in a bordered card header while the ID-only fallback still renders cleanly.
    const sopToggle = screen.getByRole('button', { name: /服務健康檢查 SOP/ });
    expect(sopToggle).toBeInTheDocument();
    expect(sopToggle).toHaveTextContent(
      'com_ui_tars_audit_trace_tool_memory_sop_step_count:{"count":2}',
    );
    expect(screen.getByText('sop-id-only')).toBeInTheDocument();
    expect(screen.queryByText('檢查 Issue Tracker 服務狀態後輸出簡報摘要')).not.toBeInTheDocument();

    // Expanding the SOP reveals description, steps, stripped tool pill, triggers, and ID.
    await userEvent.click(sopToggle);
    expect(screen.getByText('檢查 Issue Tracker 服務狀態後輸出簡報摘要')).toBeInTheDocument();
    expect(screen.getByText('1. 呼叫 health_health 檢查服務狀態')).toBeInTheDocument();
    expect(screen.getByText('2. 彙整結果回報')).toBeInTheDocument();
    expect(screen.getByText(/檢查服務狀態.*health check/)).toBeInTheDocument();
    expect(screen.getByText('sop-health-1')).toBeInTheDocument();
    expect(screen.getAllByText('health_health').length).toBeGreaterThanOrEqual(2);
    expect(document.body.textContent).not.toContain('·');

    const report = buildTraceDownloadText(
      (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
      summary,
    );
    expect(report).toContain('服務健康檢查 SOP (sop-health-1)');
    expect(report).toContain('sop-id-only');
  });

  it('falls back safely to disabled when mode is an Object.prototype property name', async () => {
    for (const protoMode of ['toString', 'constructor'] as const) {
      const summary = summarizeTrace(
        makeTrace({
          mode: protoMode,
          total_tools: 10,
          bound_tools: 10,
          deferred_tools: 0,
        }),
      );

      const { unmount } = render(<TraceToolMemory summary={summary} />);
      await userEvent.click(
        screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
      );
      expect(
        screen.getByText('com_ui_tars_audit_trace_tool_memory_mode_disabled'),
      ).toBeInTheDocument();

      const report = buildTraceDownloadText(
        (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
        summary,
      );
      expect(report).toContain('com_ui_tars_audit_trace_tool_memory_mode_disabled');
      unmount();
    }
  });

  it('ignores malformed null entries inside raw matched_sops without crashing UI or report export', async () => {
    const summary = summarizeTrace(
      makeTrace({
        mode: 'filtered',
        total_tools: 30,
        bound_tools: 8,
        deferred_tools: 22,
        matched_sop_ids: ['sop-valid'],
      }),
    );
    if (summary.toolMemoryRow?.payload) {
      summary.toolMemoryRow.payload.matched_sops = [
        null as never,
        'invalid' as never,
        { id: 'sop-valid', name: '月結稽核 SOP', description: '確認差異後產出摘要' },
      ];
    }

    render(<TraceToolMemory summary={summary} />);
    await userEvent.click(
      screen.getByRole('button', { name: /com_ui_tars_audit_trace_tool_memory/ }),
    );
    expect(screen.getByRole('button', { name: '月結稽核 SOP' })).toBeInTheDocument();

    const report = buildTraceDownloadText(
      (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
      summary,
    );
    expect(report).toContain('月結稽核 SOP (sop-valid)');
  });
});
