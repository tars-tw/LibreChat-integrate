import type { TTarsAuditMessage } from 'librechat-data-provider';
import type { CellFormat } from '../helpers';
import {
  cellText,
  agentKind,
  agentLabel,
  pageWindow,
  matchPreset,
  presetRange,
  relativeTime,
  shortDateTime,
  distinctLabels,
  MESSAGE_COLUMNS,
  groupConversations,
  knowledgeBaseLabels,
  CONVERSATION_COLUMNS,
  conversationCellText,
  conversationAgentLabel,
} from '../helpers';
import { toCsvBlob } from '../../Users/helpers';

const localize = (key: string, values?: Record<string, string>) =>
  values ? `${key}:${Object.values(values).join(',')}` : key;

const row = (overrides: Partial<TTarsAuditMessage>): TTarsAuditMessage => ({
  message_id: 'm-1',
  user_id: '3',
  username: 'ada',
  agent_id: null,
  agent_name: null,
  user_query: 'q',
  model_response: 'a',
  conversation_id: 'c-1',
  conversation_name: 'Invoices',
  knowledge_base_ids: [],
  knowledge_base_name: null,
  uses_knowledge_search: false,
  model_name: null,
  created_at: null,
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

const column = (field: string) => CONVERSATION_COLUMNS.find((c) => c.field === field)!;

describe('agent labels', () => {
  it('names the agent, the lack of one, or a deleted one by its id', () => {
    expect(agentLabel({ agent_id: 'agent_a', agent_name: 'Bot' }, localize)).toBe('Bot');
    expect(agentLabel({ agent_id: null, agent_name: null }, localize)).toBe(
      'com_ui_tars_audit_no_agent',
    );
    expect(agentLabel({ agent_id: 'agent_x', agent_name: null }, localize)).toBe(
      'com_ui_tars_audit_agent_deleted:agent_x',
    );
  });

  /** Two agents that share a name are two agents, in a conversation row too. */
  it('lists two same-named agents of one conversation apart', () => {
    const [conversation] = groupConversations([
      row({ message_id: 'm-1', agent_id: 'agent_a', agent_name: 'Bot' }),
      row({ message_id: 'm-2', agent_id: 'agent_b', agent_name: 'Bot' }),
      row({ message_id: 'm-3', agent_id: 'agent_a', agent_name: 'Bot' }),
    ]);
    expect(conversationAgentLabel(conversation, localize)).toBe(
      ['Bot', 'Bot'].join('com_ui_tars_audit_trace_list_separator'),
    );
  });

  it('appends the id only to labels that collide', () => {
    expect(
      distinctLabels([
        { id: 'agent_a', label: 'Bot' },
        { id: 'agent_b', label: 'Bot' },
        { id: 'agent_c', label: 'Helper' },
      ]).map((item) => item.label),
    ).toEqual(['Bot (agent_a)', 'Bot (agent_b)', 'Helper']);
  });
});

describe('conversation cells', () => {
  /** The CSV says what the screen says, so an untitled conversation is named the same way. */
  it('names an untitled conversation as the screen does', () => {
    const [conversation] = groupConversations([row({ conversation_name: null })]);
    expect(conversationCellText(conversation, column('conversation_name'), localize)).toBe(
      'com_ui_tars_audit_untitled_conversation',
    );
  });

  /** Accounts are hard-deleted; the row still says whose message it was. */
  it('names a deleted account rather than leaving the user blank', () => {
    const [conversation] = groupConversations([row({ username: null })]);
    expect(conversationCellText(conversation, column('username'), localize)).toBe(
      'com_ui_tars_audit_trace_user_deleted',
    );
    const format: CellFormat = {
      date: () => '',
      agent: () => '',
      knowledgeBases: () => '',
      deletedUser: 'gone',
    };
    expect(cellText(row({ username: null }), column('username'), format)).toBe('gone');
  });

  it('marks the conversation deleted when any of its rows says so', () => {
    const [conversation] = groupConversations([
      row({ message_id: 'm-1' }),
      row({ message_id: 'm-2', conversation_is_deleted: true }),
    ]);
    expect(conversationCellText(conversation, column('is_deleted'), localize)).toBe('V');
    expect(conversationCellText(conversation, column('message_count'), localize)).toBe('2');
  });
});

describe('CSV cells', () => {
  /** jsdom's Blob has no `text()`, so it is read the way a browser without it would. */
  const readBlob = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });

  const csvOf = async (cells: string[]) => {
    const text = await readBlob(toCsvBlob(['h'], [cells]));
    return text
      .replace(/^\uFEFF/, '')
      .split('\r\n')
      .slice(1)
      .join('\r\n');
  };

  /** Exports carry what users typed; Excel must not run it as a formula. */
  it.each(['=HYPERLINK("x")', '+1+1', '-cmd', '@SUM(A1)'])('keeps %s as text', async (cell) => {
    expect(await csvOf([cell])).toMatch(/^"?'/);
  });

  it('leaves signed numbers as numbers', async () => {
    expect(await csvOf(['-5', '+3.5', '42'])).toBe('-5,+3.5,42');
  });

  it('quotes a bare carriage return so it cannot split the row', async () => {
    expect(await csvOf(['a\rb'])).toBe('"a\rb"');
  });
});

describe('knowledge-base labels', () => {
  it('lists the names, or none when 知識庫檢索 reached nothing', () => {
    expect(
      knowledgeBaseLabels(row({ knowledge_base_name: 'Tax rules, GP 規格' }), localize),
    ).toEqual(['Tax rules', 'GP 規格']);
    expect(knowledgeBaseLabels(row({}), localize)).toEqual([]);
  });

  /**
   * A deleted agent's tools and picks are gone with it, so neither whether nor where it
   * searched can be known.
   */
  it('says the agent was deleted for every turn of one', () => {
    const deleted = { agent_id: 'agent_gone', agent_name: null };
    for (const uses_knowledge_search of [true, false]) {
      expect(knowledgeBaseLabels(row({ ...deleted, uses_knowledge_search }), localize)).toEqual([
        'com_ui_tars_audit_kb_agent_deleted',
      ]);
    }
    expect(knowledgeBaseLabels(row({ agent_id: null, agent_name: null }), localize)).toEqual([]);
  });

  it('exports the same text in the knowledge-base column', () => {
    const kbColumn = MESSAGE_COLUMNS.find((c) => c.field === 'knowledge_base_name')!;
    const format: CellFormat = {
      date: () => '',
      agent: () => '',
      knowledgeBases: (r) => knowledgeBaseLabels(r, localize).join(', '),
      deletedUser: '',
    };
    expect(cellText(row({ knowledge_base_name: 'Tax rules, GP 規格' }), kbColumn, format)).toBe(
      'Tax rules, GP 規格',
    );
    expect(
      cellText(
        row({ agent_id: 'agent_gone', agent_name: null, uses_knowledge_search: true }),
        kbColumn,
        format,
      ),
    ).toBe('com_ui_tars_audit_kb_agent_deleted');
  });
});

describe('agent kinds', () => {
  /** A chat without a saved agent ran on 通用腦; a named-less agent id is one since deleted. */
  it('tells 通用腦, a saved agent and a deleted one apart', () => {
    expect(agentKind({ agent_id: null, agent_name: null })).toBe('general');
    expect(agentKind({ agent_id: 'agent_a', agent_name: 'Bot' })).toBe('agent');
    expect(agentKind({ agent_id: 'agent_x', agent_name: null })).toBe('deleted');
  });
});

describe('times', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');

  it('says how long ago, in the largest whole unit, until a month has passed', () => {
    expect(relativeTime('2026-12-02T11:59:30Z', 'en', now)).toBe('now');
    expect(relativeTime('2026-12-02T11:15:00Z', 'en', now)).toBe('45 minutes ago');
    expect(relativeTime('2026-12-02T09:00:00Z', 'en', now)).toBe('3 hours ago');
    expect(relativeTime('2026-12-01T12:00:00Z', 'en', now)).toBe('yesterday');
    expect(relativeTime('2026-10-01T12:00:00Z', 'en', now)).toBe('');
    expect(relativeTime(null, 'en', now)).toBe('');
    /** A record stamped in the future is a clock slip, not "in 7 hours". */
    expect(relativeTime('2026-12-02T19:00:00Z', 'en', now)).toBe('');
  });

  it('leaves the year out only while it is the current one', () => {
    const today = new Date(now);
    expect(shortDateTime('2026-12-01T04:05:00Z', 'en', today)).not.toMatch(/2026/);
    expect(shortDateTime('2025-12-01T04:05:00Z', 'en', today)).toMatch(/2025/);
    expect(shortDateTime('not a date', 'en', today)).toBe('');
  });
});

describe('date presets', () => {
  const today = new Date(2026, 11, 2);

  it('counts each range back from today', () => {
    expect(presetRange('today', today)).toEqual({ start: '2026-12-02', end: '2026-12-02' });
    expect(presetRange('week', today)).toEqual({ start: '2026-11-25', end: '2026-12-02' });
    expect(presetRange('month30', today)).toEqual({ start: '2026-11-02', end: '2026-12-02' });
    expect(presetRange('thisMonth', today)).toEqual({ start: '2026-12-01', end: '2026-12-02' });
  });

  it('names the preset a range is, and none for one picked by hand', () => {
    expect(matchPreset({ start: '2026-11-25', end: '2026-12-02' }, today)).toBe('week');
    expect(matchPreset({ start: '2026-11-20', end: '2026-12-02' }, today)).toBe('');
  });
});

describe('pageWindow', () => {
  it('lists every page when there are few', () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps seven slots with gaps around the current page', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, 5, null, 20]);
    expect(pageWindow(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pageWindow(19, 20)).toEqual([1, null, 16, 17, 18, 19, 20]);
  });
});
