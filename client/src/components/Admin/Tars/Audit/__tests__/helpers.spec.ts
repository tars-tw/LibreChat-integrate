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
  csvContinuation,
  groupConversations,
  knowledgeBaseLabels,
  CONVERSATION_COLUMNS,
  conversationCellText,
  conversationAgentLabel,
} from '../helpers';
import { toCsvBlob, CSV_CELL_LIMIT } from '../../Users/helpers';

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

describe('CSV cells too long for Excel', () => {
  const readBlob = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });

  /** RFC 4180, as Excel reads it: quoted cells may hold commas, quotes and line breaks. */
  const parseCsv = (text: string): string[][] => {
    const rows: string[][] = [];
    let cells: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (char === '"') {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ',') {
        cells.push(cell);
        cell = '';
      } else if (char === '\r' && text[i + 1] === '\n') {
        rows.push([...cells, cell]);
        cells = [];
        cell = '';
        i++;
      } else {
        cell += char;
      }
    }
    rows.push([...cells, cell]);
    return rows;
  };

  const rowsOf = async (...args: Parameters<typeof toCsvBlob>) =>
    parseCsv((await readBlob(toCsvBlob(...args))).replace(/^\uFEFF/, '')).slice(1);

  /** A markdown table like the one that broke the customer's export. */
  const table = (length: number) => {
    const lines = ['| 物質 | CAS |', '|---|---|'];
    for (let i = 0; lines.join('\n').length < length; i++) {
      lines.push(`| HCFC-${i} 五氟二氯丙烷 | 422-56-0 |`);
    }
    return lines.join('\n');
  };

  const continued = {
    label: (part: number, total: number) => `(續上列 ${part}/${total})`,
    keep: new Set([0]),
  };
  const headers = ['user', 'reply', 'model', 'tokens'];

  it('keeps a row whose cells all fit as one row', async () => {
    const reply = table(CSV_CELL_LIMIT - 100);
    expect(await rowsOf(headers, [['ada', reply, 'gpt', '12']], continued)).toEqual([
      ['ada', reply, 'gpt', '12'],
    ]);
  });

  it('continues a long cell on the rows below, at line breaks, repeating only the kept columns', async () => {
    const reply = table(CSV_CELL_LIMIT * 2 + 500);
    const rows = await rowsOf(
      headers,
      [
        ['ada', reply, 'gpt', '12'],
        ['bob', 'short', 'gpt', '3'],
      ],
      continued,
    );

    expect(rows.map((r) => [r[0], r[2], r[3]])).toEqual([
      ['ada', 'gpt', '12'],
      ['ada', '', ''],
      ['ada', '', ''],
      ['bob', 'gpt', '3'],
    ]);
    const parts = rows.slice(0, 3).map((r) => r[1]);
    expect(parts.every((part) => part.length <= CSV_CELL_LIMIT + 20)).toBe(true);
    expect(parts[1].startsWith('(續上列 2/3)\n| HCFC-')).toBe(true);
    expect(parts[2].startsWith('(續上列 3/3)\n| HCFC-')).toBe(true);
    const rejoined = [parts[0], ...parts.slice(1).map((part) => part.replace(/^.*\n/, ''))];
    expect(rejoined.join('\n')).toBe(reply);
  });

  it('gives each long cell its own parts and leaves the rows it does not need empty', async () => {
    const rows = await rowsOf(
      headers,
      [['ada', table(CSV_CELL_LIMIT * 2 + 500), table(CSV_CELL_LIMIT + 500), '12']],
      continued,
    );
    expect(rows).toHaveLength(3);
    expect(rows[1][2].startsWith('(續上列 2/2)')).toBe(true);
    expect(rows[2][2]).toBe('');
  });

  it('repeats every other column and adds no label when the export names neither', async () => {
    const rows = await rowsOf(headers, [['ada', table(CSV_CELL_LIMIT + 500), 'gpt', '12']]);
    expect(rows.map((r) => [r[0], r[2], r[3]])).toEqual([
      ['ada', 'gpt', '12'],
      ['ada', 'gpt', '12'],
    ]);
    expect(rows[1][1].startsWith('| HCFC-')).toBe(true);
  });

  it('never cuts a character in half when there is no line break to cut at', async () => {
    const text = `a${'😀'.repeat(CSV_CELL_LIMIT)}`;
    const rows = await rowsOf(['h'], [[text]]);
    expect(rows.map((r) => r[0]).join('')).toBe(text);
    expect(rows.every(([part]) => !/^[\udc00-\udfff]/.test(part))).toBe(true);
  });

  it('keeps who, which agent, which conversation and when on the report and feedback CSVs', () => {
    const report = [...CONVERSATION_COLUMNS, ...MESSAGE_COLUMNS];
    const kept = csvContinuation(report, localize).keep!;
    expect([...kept].map((index) => report[index].field)).toEqual([
      'username',
      'agent_name',
      'conversation_name',
      'created_at',
      'agent_name',
    ]);
    expect(csvContinuation(report, localize).label!(2, 3)).toBe(
      'com_ui_tars_audit_csv_continued:2,3',
    );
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
