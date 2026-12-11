import type { TTarsNotificationTemplateDetail } from 'librechat-data-provider';
import { outcomeVariables } from '../Preview';

const template = {
  id: 'system.kb_schedule.finished.zh-Hant',
  outcomes: [
    { value: 'success', label: '成功' },
    { value: 'warning', label: '警告', tone: 'warning' },
    { value: 'failed', label: '失敗' },
  ],
  variables: [
    { key: 'status', label: '結果代碼', sample: 'failed' },
    { key: 'status_label', label: '結果', sample: '失敗' },
    { key: 'message', label: '訊息', sample: '2 個檔案處理失敗' },
    { key: 'failed_items', label: '處理失敗的項目', sample: ['a.pdf'] },
  ],
} as TTarsNotificationTemplateDetail;

describe('outcomeVariables', () => {
  it('sets the result code, its label and its colour', () => {
    expect(outcomeVariables(template, 'warning')).toEqual({
      status: 'warning',
      status_label: '警告',
      tone: 'warning',
    });
  });

  it('clears the problem fields for a success', () => {
    expect(outcomeVariables(template, 'success')).toEqual({
      status: 'success',
      status_label: '成功',
      message: '',
      failed_items: [],
    });
  });

  it('always sets the label and colour, but other fields only when the template has them', () => {
    expect(outcomeVariables({ ...template, variables: [] }, 'warning')).toEqual({
      status_label: '警告',
      tone: 'warning',
    });
  });
});
