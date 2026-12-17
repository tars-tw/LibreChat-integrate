import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsAuditMessage } from 'librechat-data-provider';
import { groupConversations } from '../helpers';
import ConversationDrawer from '../Drawer';

const mockTrace = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

jest.mock('../MessageEmbeddingUsage', () => ({
  __esModule: true,
  default: ({ messageId }: { messageId: string }) => <div>{`usage of ${messageId}`}</div>,
}));

jest.mock('../Trace', () => ({
  TraceDialog: ({ messageId, feedback }: { messageId: string; feedback: TTarsAuditMessage }) => {
    mockTrace(messageId, feedback);
    return <div>{`trace of ${messageId}`}</div>;
  },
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

/** Newest first, as pwc_tars sends them. */
const ROWS = [
  message({
    message_id: 'm-2',
    created_at: '2026-11-10T05:00:00Z',
    user_query: 'second question',
    model_response: 'second answer',
    dislike_counts: 1,
    comments: '- wrong total',
    is_web_search: true,
  }),
  message({ message_id: 'm-1', user_query: 'first question', model_response: 'first answer' }),
  message({ message_id: 'm-3', conversation_id: 'c-2', conversation_name: 'Holidays' }),
];

const renderDrawer = (openId: string | null = 'c-1') => {
  const onNavigate = jest.fn();
  const onClose = jest.fn();
  render(
    <ConversationDrawer
      conversations={groupConversations(ROWS)}
      openId={openId}
      locale="en"
      onNavigate={onNavigate}
      onClose={onClose}
    />,
  );
  return { onNavigate, onClose };
};

describe('ConversationDrawer', () => {
  beforeEach(() => mockTrace.mockClear());

  it('renders nothing while no conversation is open', () => {
    renderDrawer(null);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reads the conversation oldest first, each answer with what produced it', () => {
    renderDrawer();
    const panel = screen.getByRole('dialog');
    expect(within(panel).getByRole('heading', { name: 'Invoices' })).toBeVisible();

    const answers = within(panel)
      .getAllByTestId('markdown')
      .map((node) => node.textContent);
    expect(answers).toEqual(['first answer', 'second answer']);
    expect(within(panel).getByText('first question')).toBeVisible();
    expect(within(panel).getAllByText('Tax rules')).toHaveLength(2);
    expect(within(panel).getAllByText('gemma')).toHaveLength(2);
    expect(within(panel).getByText('com_ui_tars_audit_col_web_search')).toBeVisible();
    expect(within(panel).getByText('wrong total')).toBeVisible();
    expect(within(panel).getByText('com_ui_tars_audit_drawer_position:1,2')).toBeVisible();
  });

  it('steps to the neighbouring conversation and stops at the ends', async () => {
    const user = userEvent.setup();
    const { onNavigate } = renderDrawer();
    const panel = screen.getByRole('dialog');
    expect(
      within(panel).getByRole('button', { name: 'com_ui_tars_audit_drawer_prev' }),
    ).toBeDisabled();
    await user.click(within(panel).getByRole('button', { name: 'com_ui_tars_audit_drawer_next' }));
    expect(onNavigate).toHaveBeenCalledWith('c-2');
  });

  it('opens a message trace and its embedding usage from the message', async () => {
    const user = userEvent.setup();
    renderDrawer();
    const panel = screen.getByRole('dialog');
    const [, second] = within(panel).getAllByRole('article');

    await user.click(within(second).getByRole('button', { name: 'com_ui_tars_embedding_title' }));
    expect(within(second).getByText('usage of m-2')).toBeVisible();

    await user.click(
      within(second).getByRole('button', { name: 'com_ui_tars_audit_trace_view_button' }),
    );
    expect(mockTrace).toHaveBeenLastCalledWith(
      'm-2',
      expect.objectContaining({ dislike_counts: 1, comments: '- wrong total' }),
    );
  });

  it('folds a very long answer until asked', async () => {
    const user = userEvent.setup();
    const long = 'x'.repeat(2000);
    render(
      <ConversationDrawer
        conversations={groupConversations([message({ model_response: long })])}
        openId="c-1"
        locale="en"
        onNavigate={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'com_ui_show_more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'com_ui_show_less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('closes from its close button', async () => {
    const user = userEvent.setup();
    const { onClose } = renderDrawer();
    await user.click(screen.getByRole('button', { name: 'com_ui_close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
