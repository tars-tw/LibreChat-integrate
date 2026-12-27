import { TARS_MODEL_TYPES } from 'librechat-data-provider';
import type { TTarsModelProfile } from 'librechat-data-provider';
import {
  displayModelType,
  collectModelTypes,
  displayDescription,
  modelTypeBadgeClass,
  defaultBlockedReason,
} from '../helpers';

const profile = (type: string | null): TTarsModelProfile => ({
  id: type ?? 'none',
  name: 'm',
  version: null,
  type,
  description: null,
  status: 1,
  config: null,
  endpoint: null,
  api_version: null,
});

describe('collectModelTypes', () => {
  it('offers every selectable type plus any legacy one still in use', () => {
    expect(collectModelTypes([profile('OPEN_AI'), profile(' VLLM '), profile(null)])).toEqual([
      'AZURE_OPENAI',
      'CLOUD',
      'GOOGLE_VERTEX',
      'OPEN_AI',
      'VLLM',
    ]);
  });
});

describe('displayModelType', () => {
  it('shows VLLM as vLLM and leaves every other code as stored', () => {
    expect(displayModelType('VLLM')).toBe('vLLM');
    expect(displayModelType('CLOUD')).toBe('CLOUD');
    expect(displayModelType('OPEN_AI')).toBe('OPEN_AI');
  });
});

describe('modelTypeBadgeClass', () => {
  it('gives each selectable type its own color and a legacy type the neutral surface', () => {
    const classes = TARS_MODEL_TYPES.map(modelTypeBadgeClass);
    expect(new Set(classes).size).toBe(TARS_MODEL_TYPES.length);
    expect(classes).not.toContain(modelTypeBadgeClass('OPEN_AI'));
    expect(modelTypeBadgeClass('OPEN_AI')).toBe('bg-surface-tertiary text-text-primary');
  });
});

describe('description', () => {
  const stored = '{"zh-TW":"雲端模型","en-US":"Cloud model"}';

  it('shows the UI language first and falls back to the other one', () => {
    expect(displayDescription(stored, 'zh-Hant')).toBe('雲端模型');
    expect(displayDescription(stored, 'en-US')).toBe('Cloud model');
    expect(displayDescription('{"zh-TW":"只有中文"}', 'en-US')).toBe('只有中文');
  });

  it('strips the legacy `[tag]` prefix from plain text', () => {
    expect(displayDescription('[GPT] 綜合能力最強', 'en-US')).toBe('綜合能力最強');
  });
});

describe('defaultBlockedReason', () => {
  const open = { enabled: true, restricted: false, config: null };

  it('takes an enabled chat model open to everyone, with or without a stated capability', () => {
    expect(defaultBlockedReason(open)).toBeNull();
    expect(defaultBlockedReason({ ...open, config: '{"capability": "chat"}' })).toBeNull();
    expect(defaultBlockedReason({ ...open, config: '{"capability": null}' })).toBeNull();
    expect(defaultBlockedReason({ ...open, config: 'not json' })).toBeNull();
  });

  it('names what rules a model out', () => {
    expect(defaultBlockedReason({ ...open, enabled: false })).toBe(
      'com_ui_tars_models_default_blocked_disabled',
    );
    expect(defaultBlockedReason({ ...open, restricted: true })).toBe(
      'com_ui_tars_models_default_blocked_assigned',
    );
    expect(defaultBlockedReason({ ...open, config: '{"capability": "transcription"}' })).toBe(
      'com_ui_tars_models_default_blocked_not_chat',
    );
  });
});
