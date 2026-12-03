import type { TTarsAuditMessage } from 'librechat-data-provider';
import { auditStats, messageTrend, DAILY_LIMIT } from '../stats';

const localize = (key: string, values?: Record<string, string>) =>
  values ? `${key}:${Object.values(values).join(',')}` : key;

const row = (overrides: Partial<TTarsAuditMessage>): TTarsAuditMessage => ({
  message_id: 'm-1',
  user_id: '3',
  username: 'ada',
  agent_id: null,
  agent_name: null,
  user_query: 'question',
  model_response: 'answer',
  conversation_id: 'c-1',
  conversation_name: 'Invoices',
  knowledge_base_ids: [],
  knowledge_base_name: null,
  uses_knowledge_search: false,
  model_name: 'gemma',
  created_at: '2026-11-10T04:00:00Z',
  upload_files: null,
  memory_document: null,
  memory_website: null,
  is_web_search: false,
  is_sql_agent: false,
  ip_address: null,
  like_counts: 0,
  dislike_counts: 0,
  comments: '',
  is_deleted: false,
  conversation_is_deleted: false,
  ...overrides,
});

/** Noon local time on a day of November 2026, so the bucket is the same in any time zone. */
const at = (day: number) => new Date(2026, 10, day, 12).toISOString();

describe('messageTrend', () => {
  it('lists every day of the period, empty ones included, and leaves out messages outside it', () => {
    const trend = messageTrend(
      [
        row({ created_at: at(10) }),
        row({ message_id: 'm-2', created_at: at(10) }),
        row({ message_id: 'm-3', created_at: at(12) }),
        row({ message_id: 'old', created_at: at(1) }),
      ],
      '2026-11-10',
      '2026-11-12',
      'en',
    );
    expect(trend.unit).toBe('day');
    expect(trend.buckets.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['2026-11-10', 2],
      ['2026-11-11', 0],
      ['2026-11-12', 1],
    ]);
  });

  it('counts by month once the period is long', () => {
    const trend = messageTrend([row({ created_at: at(10) })], '2026-08-01', '2026-11-30', 'en');
    expect(DAILY_LIMIT).toBeLessThan(122);
    expect(trend.unit).toBe('month');
    expect(trend.buckets.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['2026-08', 0],
      ['2026-09', 0],
      ['2026-10', 0],
      ['2026-11', 1],
    ]);
  });

  it('is empty for a range that is not one', () => {
    expect(messageTrend([], '2026-11-12', '2026-11-10', 'en').buckets).toEqual([]);
  });
});

describe('auditStats', () => {
  const stats = auditStats(
    [
      row({
        message_id: 'm-1',
        agent_id: 'agent_a',
        agent_name: 'Bot',
        knowledge_base_name: 'Tax, Law',
        like_counts: 1,
      }),
      row({
        message_id: 'm-2',
        agent_id: 'agent_a',
        agent_name: 'Bot',
        dislike_counts: 2,
        comments: '- wrong',
      }),
      row({
        message_id: 'm-3',
        conversation_id: 'c-2',
        agent_id: 'agent_b',
        agent_name: 'Bot',
        knowledge_base_name: 'Tax',
      }),
      row({
        message_id: 'm-4',
        conversation_id: 'c-3',
        user_id: '4',
        username: 'bo',
        model_name: 'qwen',
      }),
    ],
    localize,
  );

  it('ranks agents busiest first, 通用腦 included, keeping same-named ones apart', () => {
    expect(
      stats.agents.map((item) => [item.label, item.count, item.conversations, item.kind]),
    ).toEqual([
      ['Bot (agent_a)', 2, 1, 'agent'],
      ['Bot (agent_b)', 1, 1, 'agent'],
      ['com_ui_tars_audit_no_agent', 1, 1, 'general'],
    ]);
  });

  it('counts each knowledge base a message names, and users and models', () => {
    expect(stats.knowledgeBases.map((item) => [item.label, item.count])).toEqual([
      ['Tax', 2],
      ['Law', 1],
    ]);
    expect(stats.users.map((item) => [item.label, item.count])).toEqual([
      ['ada', 3],
      ['bo', 1],
    ]);
    expect(stats.models.map((item) => [item.label, item.count])).toEqual([
      ['gemma', 3],
      ['qwen', 1],
    ]);
  });

  it('totals the feedback and finds where the dislikes went', () => {
    expect([stats.likes, stats.dislikes, stats.commented]).toEqual([1, 2, 1]);
    expect(stats.dislikedAgents.map((item) => [item.label, item.count])).toEqual([['Bot', 2]]);
  });
});
