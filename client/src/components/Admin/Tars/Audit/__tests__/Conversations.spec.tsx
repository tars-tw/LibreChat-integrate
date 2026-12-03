import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { TTarsAuditMessage } from 'librechat-data-provider';
import { MESSAGE_COLUMNS, groupConversations } from '../helpers';
import ConversationTable from '../Conversations';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

const message = (overrides: Partial<TTarsAuditMessage>): TTarsAuditMessage => ({
  message_id: 'm-1',
  user_id: '3',
  username: 'ada',
  agent_id: null,
  agent_name: null,
  user_query: 'question',
  model_response: 'answer',
  conversation_id: 'c-1',
  conversation_name: 'Invoices',
  knowledge_base_ids: ['kb-tax'],
  knowledge_base_name: 'Tax rules',
  uses_knowledge_search: true,
  model_name: 'gemma',
  created_at: '2026-11-10T04:00:00Z',
  upload_files: null,
  memory_document: null,
  memory_website: null,
  is_web_search: false,
  is_sql_agent: false,
  ip_address: '10.0.0.1',
  like_counts: 0,
  dislike_counts: 0,
  comments: '',
  is_deleted: false,
  conversation_is_deleted: false,
  ...overrides,
});

/** Twelve messages in one conversation, one in another: enough to page the first. */
const ROWS = [
  ...Array.from({ length: 12 }, (_, index) =>
    message({
      message_id: `a-${index + 1}`,
      user_query: `invoice question ${index + 1}`,
      agent_id: 'agent_a',
      agent_name: 'Invoice bot',
    }),
  ),
  message({
    message_id: 'b-1',
    conversation_id: 'c-2',
    conversation_name: null,
    user_query: 'holiday question',
    conversation_is_deleted: true,
  }),
];

const renderTable = (rows = ROWS, selectedId: string | null = null) => {
  const onOpen = jest.fn();
  const props = {
    columns: MESSAGE_COLUMNS,
    onOpen,
    isLoading: false,
    locale: 'en',
    exportName: 'AuditReport',
    emptyHint: 'empty',
  };
  const view = render(
    <ConversationTable
      conversations={groupConversations(rows)}
      selectedId={selectedId}
      {...props}
    />,
  );
  return {
    ...view,
    onOpen,
    rerenderWith: (next: TTarsAuditMessage[], nextSelected: string | null = selectedId) =>
      view.rerender(
        <ConversationTable
          conversations={groupConversations(next)}
          selectedId={nextSelected}
          {...props}
        />,
      ),
  };
};

const openButton = (name: string) =>
  screen.getByRole('button', { name: `com_ui_tars_audit_drawer_open:${name}` });

/** One message in each of `count` conversations, newest first as pwc_tars sends them. */
const manyConversations = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    message({
      message_id: `m-${index + 1}`,
      conversation_id: `c-${index + 1}`,
      conversation_name: `Topic ${index + 1}`,
    }),
  );

describe('groupConversations', () => {
  it('groups by conversation in arrival order and keeps the deleted flag', () => {
    const groups = groupConversations(ROWS);
    expect(groups.map((group) => [group.id, group.messages.length, group.is_deleted])).toEqual([
      ['c-1', 12, false],
      ['c-2', 1, true],
    ]);
  });

  /** The row shows when it was last active and what was asked then, whatever order rows arrive in. */
  it('keeps the newest message and adds up the feedback', () => {
    const [group] = groupConversations([
      message({ message_id: 'm-1', created_at: '2026-11-10T04:00:00Z', user_query: 'older' }),
      message({
        message_id: 'm-2',
        created_at: '2026-11-11T04:00:00Z',
        user_query: 'newer',
        like_counts: 2,
        comments: '- slow\n- wrong table',
      }),
      message({ message_id: 'm-3', created_at: '2026-11-09T04:00:00Z', dislike_counts: 1 }),
    ]);
    expect(group).toMatchObject({
      latest_at: '2026-11-11T04:00:00Z',
      latest_query: 'newer',
      likes: 2,
      dislikes: 1,
      comments: 2,
    });
  });
});

describe('ConversationTable', () => {
  it('lists one row per conversation with its user, agents, preview and counts', () => {
    renderTable();
    expect(screen.getByText('com_ui_tars_audit_range_conversations:1,2,2')).toBeVisible();
    expect(screen.getByText('Invoice bot')).toBeVisible();
    expect(screen.getByText('com_ui_tars_audit_no_agent')).toBeVisible();
    expect(screen.getByText('12')).toBeVisible();
    expect(screen.getByText('com_ui_tars_audit_col_deleted')).toBeVisible();
    /** The row previews its newest question; the rest wait for the side panel. */
    expect(screen.getByText('invoice question 1')).toBeVisible();
    expect(screen.queryByText('invoice question 2')).not.toBeInTheDocument();
  });

  it('opens a conversation from its name or anywhere on its row', async () => {
    const user = userEvent.setup();
    const { onOpen } = renderTable();
    await user.click(openButton('Invoices'));
    expect(onOpen).toHaveBeenLastCalledWith('c-1');

    await user.click(screen.getByText('holiday question'));
    expect(onOpen).toHaveBeenLastCalledWith('c-2');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('marks the open conversation', () => {
    renderTable(ROWS, 'c-2');
    const rows = screen.getAllByRole('listitem');
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).not.toHaveAttribute('aria-current');
  });

  /** Stepping to a conversation on another page in the panel turns the list's page with it. */
  it('follows the open conversation to its page', () => {
    const rows = manyConversations(25);
    const { rerenderWith } = renderTable(rows);
    expect(screen.getByText('com_ui_tars_audit_range_conversations:1,20,25')).toBeVisible();

    rerenderWith(rows, 'c-22');
    expect(screen.getByText('com_ui_tars_audit_range_conversations:21,25,25')).toBeVisible();
    expect(screen.getByText('Topic 22')).toBeVisible();
  });

  it('returns to the first page when the results change', async () => {
    const user = userEvent.setup();
    const rows = manyConversations(25);
    const { rerenderWith } = renderTable(rows);
    await user.click(screen.getByRole('button', { name: 'com_ui_tars_users_next_page' }));
    expect(screen.getByText('Topic 25')).toBeVisible();

    rerenderWith([...rows]);
    expect(screen.getByText('com_ui_tars_audit_range_conversations:1,20,25')).toBeVisible();
  });

  /** Selecting a conversation name to copy it must not open it. */
  it('ignores a row click that ends a text selection', async () => {
    const user = userEvent.setup();
    const { onOpen } = renderTable();
    const selection = jest
      .spyOn(window, 'getSelection')
      .mockReturnValue({ isCollapsed: false } as Selection);
    await user.click(screen.getByText('holiday question'));
    expect(onOpen).not.toHaveBeenCalled();

    selection.mockRestore();
    await user.click(screen.getByText('holiday question'));
    expect(onOpen).toHaveBeenCalledWith('c-2');
  });
});
