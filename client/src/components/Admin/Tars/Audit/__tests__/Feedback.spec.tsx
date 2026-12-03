import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import type { TTarsAuditMessage } from 'librechat-data-provider';
import FeedbackTable from '../Feedback';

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

const ROWS = [
  message({ message_id: 'liked', user_query: 'liked question', like_counts: 1 }),
  message({
    message_id: 'disliked',
    user_query: 'disliked question',
    dislike_counts: 1,
    comments: '- wrong total',
  }),
  message({ message_id: 'noted', user_query: 'noted question', comments: '- add a chart' }),
];

const renderTable = () => {
  const onOpen = jest.fn();
  render(
    <FeedbackTable
      rows={ROWS}
      isLoading={false}
      locale="en"
      onOpen={onOpen}
      exportName="FeedbackReport"
      emptyHint="empty"
    />,
  );
  return { onOpen };
};

const list = () => screen.getByRole('list', { name: 'com_ui_tars_audit_tab_feedback' });

describe('FeedbackTable', () => {
  it('says how each message was rated and shows the comments', () => {
    renderTable();
    expect(within(list()).getByText('com_ui_tars_audit_col_like')).toBeVisible();
    expect(within(list()).getByText('com_ui_tars_audit_col_dislike')).toBeVisible();
    expect(within(list()).getByText('wrong total')).toBeVisible();
    expect(within(list()).getByText('add a chart')).toBeVisible();
  });

  it('narrows to one kind of feedback, counting each kind', async () => {
    const user = userEvent.setup();
    renderTable();
    expect(screen.getByRole('radio', { name: /com_ui_tars_audit_feedback_all 3/ })).toBeVisible();

    await user.click(screen.getByRole('radio', { name: /com_ui_tars_audit_col_dislike 1/ }));
    expect(within(list()).getByText('disliked question')).toBeVisible();
    expect(within(list()).queryByText('liked question')).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /com_ui_tars_audit_feedback_commented 2/ }));
    expect(within(list()).getByText('noted question')).toBeVisible();
    expect(within(list()).getByText('disliked question')).toBeVisible();
    expect(within(list()).queryByText('liked question')).not.toBeInTheDocument();
  });

  it('opens a message in its conversation', async () => {
    const user = userEvent.setup();
    const { onOpen } = renderTable();
    const [first] = within(list()).getAllByRole('listitem');
    await user.click(
      within(first).getByRole('button', { name: /com_ui_tars_audit_view_conversation/ }),
    );
    expect(onOpen).toHaveBeenCalledWith(ROWS[0]);
  });
});
