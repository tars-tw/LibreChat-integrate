import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import type { TTarsModelProfile } from 'librechat-data-provider';
import ModelProfileModal from '../Modal';

const mockUpdate = jest.fn();
const mockCreate = jest.fn();

/** What pwc_tars `cloud_type_rules` answers: OpenAI's key is set, Vertex AI's is not. */
const cloudRules = {
  cloud_types: ['CLOUD', 'OPEN_AI', 'GOOGLE_VERTEX'],
  local_types: ['VLLM'],
  local_type_prefixes: ['VLLM'],
  type_to_key: { OPEN_AI: 'KEY_OPEN_AI_API', GOOGLE_VERTEX: 'KEY_VERTEX_AI_API' },
  all_keys: ['KEY_OPEN_AI_API', 'KEY_VERTEX_AI_API'],
  key_labels: { KEY_OPEN_AI_API: 'OpenAI', KEY_VERTEX_AI_API: 'Vertex AI' },
  key_status: { KEY_OPEN_AI_API: true, KEY_VERTEX_AI_API: false },
};
const mockRules: { data?: typeof cloudRules; isError: boolean } = {
  data: cloudRules,
  isError: false,
};

jest.mock('~/data-provider', () => ({
  useTarsCloudTypeRulesQuery: () => mockRules,
  useCreateTarsModelProfileMutation: () => ({ mutate: mockCreate, isLoading: false }),
  useUpdateTarsModelProfileMutation: () => ({ mutate: mockUpdate, isLoading: false }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${Object.values(options).join(',')}` : key,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

const profile: TTarsModelProfile = {
  id: 'p-1',
  name: 'gpt-5.4',
  version: null,
  type: 'CLOUD',
  description: null,
  status: 1,
  config: '{"is_multi_modal": true,"context_windows": 192000}',
  endpoint: 'https://api.openai.com/v1',
  api_version: null,
};

const vllmProfile: TTarsModelProfile = {
  ...profile,
  name: 'gemma-4-31B',
  type: 'VLLM',
  endpoint: 'http://10.0.0.5:8000/v1',
};

const configBox = () => screen.getByLabelText('com_ui_tars_models_config') as HTMLTextAreaElement;
const queryConfigBox = () => screen.queryByLabelText('com_ui_tars_models_config');

const renderModal = (target?: TTarsModelProfile) =>
  render(
    <ModelProfileModal
      profile={target}
      profiles={target ? [target] : []}
      onOpenChange={jest.fn()}
    />,
  );

beforeEach(() => {
  mockUpdate.mockClear();
  mockCreate.mockClear();
  mockRules.data = cloudRules;
  mockRules.isError = false;
});

describe('ModelProfileModal type and endpoint', () => {
  it('only lets the type be picked from the list', async () => {
    const user = userEvent.setup();
    renderModal();
    expect(screen.queryByRole('textbox', { name: /com_ui_tars_models_type/ })).toBeNull();

    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    expect(
      screen.getAllByRole('option', { hidden: true }).map((option) => option.textContent),
    ).toEqual([
      'com_ui_tars_models_type_select',
      'com_ui_tars_models_type_cloud',
      'com_ui_tars_models_type_vllm',
      'com_ui_tars_models_type_google_vertex',
      'com_ui_tars_models_type_azure_openai',
    ]);
  });

  it('keeps a legacy type on offer when editing a row that still has one', async () => {
    const user = userEvent.setup();
    renderModal({ ...profile, type: 'OPEN_AI' });
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    expect(
      screen.getByRole('option', { name: /com_ui_tars_models_type_legacy:OPEN_AI/, hidden: true }),
    ).toBeInTheDocument();
  });

  it('refuses an endpoint that is not an http(s) URL', async () => {
    const user = userEvent.setup();
    renderModal({ ...profile, endpoint: 'fasdfa' });
    const endpoint = screen.getByLabelText(/com_ui_tars_models_endpoint/);

    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(screen.getByText('com_ui_tars_models_endpoint_invalid')).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();

    await user.clear(endpoint);
    await user.type(endpoint, 'ftp://10.0.0.5');
    await user.tab();
    expect(screen.getByText('com_ui_tars_models_endpoint_invalid')).toBeInTheDocument();

    await user.clear(endpoint);
    await user.type(endpoint, 'http://10.0.0.5:8000/v1');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).toHaveBeenCalledWith({
      id: 'p-1',
      data: { endpoint: 'http://10.0.0.5:8000/v1' },
    });
  });
});

describe('ModelProfileModal display name', () => {
  const displayNameBox = () =>
    screen.getByLabelText('com_ui_tars_models_display_name') as HTMLInputElement;

  it('saves a display name on its own, leaving the model name out of the update', async () => {
    const user = userEvent.setup();
    renderModal(profile);
    expect(displayNameBox().value).toBe('');

    await user.type(displayNameBox(), ' 快速模型 ');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'p-1', data: { displayName: '快速模型' } });
  });

  it("clears a stored display name with ''", async () => {
    const user = userEvent.setup();
    renderModal({ ...profile, display_name: '快速模型' });
    expect(displayNameBox().value).toBe('快速模型');

    await user.clear(displayNameBox());
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'p-1', data: { displayName: '' } });
  });

  it('sends a trimmed display name on create, with the model name as its placeholder', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    await user.type(screen.getByLabelText(/^com_ui_tars_models_name/), 'qwen-local');
    expect(displayNameBox()).toHaveAttribute('placeholder', 'qwen-local');
    await user.type(displayNameBox(), ' 地端模型 ');
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(
      screen.getByRole('option', { name: 'com_ui_tars_models_type_vllm', hidden: true }),
    );
    await user.type(screen.getByLabelText(/com_ui_tars_models_endpoint/), 'http://10.0.0.5:8000');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'qwen-local', displayName: '地端模型' }),
    );
  });

  it('caps the display name at the shared limit', () => {
    renderModal(profile);
    expect(displayNameBox()).toHaveAttribute('maxLength', '100');
  });

  it('closes without a request when only whitespace was added to the display name', async () => {
    const onOpenChange = jest.fn();
    const user = userEvent.setup();
    render(
      <ModelProfileModal profile={profile} profiles={[profile]} onOpenChange={onOpenChange} />,
    );
    await user.type(displayNameBox(), '   ');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('explains the name and the display name behind a help button each', () => {
    renderModal(profile);
    expect(
      screen.getByRole('button', {
        name: 'com_ui_tars_field_help:com_ui_tars_models_name',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'com_ui_tars_field_help:com_ui_tars_models_display_name',
      }),
    ).toBeInTheDocument();
  });
});

describe('ModelProfileModal config visibility', () => {
  it('shows the config only once the type is VLLM', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    expect(queryConfigBox()).toBeNull();

    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(
      screen.getByRole('option', { name: 'com_ui_tars_models_type_vllm', hidden: true }),
    );
    expect(configBox()).toBeInTheDocument();
  });

  it('hides the config for other types and leaves the stored value out of the save', async () => {
    const user = userEvent.setup();
    renderModal({ ...profile, config: 'not json' });
    expect(queryConfigBox()).toBeNull();

    const endpoint = screen.getByLabelText(/com_ui_tars_models_endpoint/);
    await user.clear(endpoint);
    await user.type(endpoint, 'https://api.openai.com/v2');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).toHaveBeenCalledWith({
      id: 'p-1',
      data: { endpoint: 'https://api.openai.com/v2' },
    });
  });

  it('creates a non-VLLM model without a config', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    await user.type(screen.getByLabelText(/^com_ui_tars_models_name/), 'gpt-6');
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(
      screen.getByRole('option', { name: 'com_ui_tars_models_type_cloud', hidden: true }),
    );
    await user.type(
      screen.getByLabelText(/com_ui_tars_models_endpoint/),
      'https://api.openai.com/v1',
    );
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_api_key_source/ }));
    await user.click(screen.getByRole('option', { name: /OpenAI/, hidden: true }));
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('config');
  });
});

describe('ModelProfileModal cloud API key', () => {
  const fillBasics = async (user: ReturnType<typeof userEvent.setup>, typeKey: string) => {
    await user.type(screen.getByLabelText(/^com_ui_tars_models_name/), 'new-model');
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(screen.getByRole('option', { name: typeKey, hidden: true }));
    await user.type(screen.getByLabelText(/com_ui_tars_models_endpoint/), 'https://h/v1');
  };

  it('makes the generic CLOUD type pick one of the keys before saving', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    await fillBasics(user, 'com_ui_tars_models_type_cloud');

    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screen.getByText('com_ui_tars_models_api_key_select_required')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_api_key_source/ }));
    /** The closed type dropdown's options stay in the DOM; the key picker's come last. */
    expect(
      screen
        .getAllByRole('option', { hidden: true })
        .map((option) => option.textContent)
        .slice(-3),
    ).toEqual([
      'com_ui_tars_models_api_key_select',
      'OpenAI — com_ui_tars_models_api_key_configured',
      'Vertex AI — com_ui_tars_models_api_key_not_configured',
    ]);
    await user.click(screen.getByRole('option', { name: /OpenAI/, hidden: true }));
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'CLOUD', sysConfigKey: 'KEY_OPEN_AI_API', apiKeyValue: '' }),
    );
  });

  it('resolves a provider type to its own key and demands a value while it is unset', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    await fillBasics(user, 'com_ui_tars_models_type_google_vertex');

    expect(
      screen.queryByRole('combobox', { name: /com_ui_tars_models_api_key_source/ }),
    ).toBeNull();
    expect(screen.getByText('Vertex AI')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_models_api_key_not_configured')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screen.getByText('com_ui_tars_models_api_key_required')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/com_ui_tars_models_api_key_value/), ' vx-secret ');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ sysConfigKey: 'KEY_VERTEX_AI_API', apiKeyValue: 'vx-secret' }),
    );
  });

  it('asks nothing about keys for a local model or when editing', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { unmount } = renderModal();
    await fillBasics(user, 'com_ui_tars_models_type_vllm');
    expect(screen.queryByText(/com_ui_tars_models_api_key_hint/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('sysConfigKey');
    unmount();

    renderModal(profile);
    expect(screen.queryByText(/com_ui_tars_models_api_key_hint/)).toBeNull();
  });

  it('holds a cloud model back until the rules load, but not a local one', async () => {
    mockRules.data = undefined;
    mockRules.isError = true;
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderModal();
    await fillBasics(user, 'com_ui_tars_models_type_cloud');

    expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
    expect(screen.getByText('com_ui_tars_models_api_key_rules_unavailable')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(
      screen.getByRole('option', { name: 'com_ui_tars_models_type_vllm', hidden: true }),
    );
    expect(screen.queryByText('com_ui_tars_models_api_key_rules_unavailable')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe('ModelProfileModal config editor', () => {
  it('lays a pasted one-line JSON object out with indentation', async () => {
    const user = userEvent.setup();
    renderModal({ ...vllmProfile, config: null });
    await user.click(configBox());
    await user.paste('{"thinking": {"mode": "toggleable", "levels": ["off", "low"]}, "x": 1}');
    expect(configBox().value).toBe(
      [
        '{',
        '  "thinking": {',
        '    "mode": "toggleable",',
        '    "levels": [',
        '      "off",',
        '      "low"',
        '    ]',
        '  },',
        '  "x": 1',
        '}',
      ].join('\n'),
    );
  });

  it('pastes anything that is not a whole JSON object as typed', async () => {
    const user = userEvent.setup();
    renderModal({ ...vllmProfile, config: null });
    await user.click(configBox());
    await user.paste('{"partial": ');
    expect(configBox().value).toBe('{"partial": ');
  });

  it('formats on leaving the field, or flags it when it is not valid JSON', async () => {
    const user = userEvent.setup();
    renderModal({ ...vllmProfile, config: null });
    await user.click(configBox());
    await user.paste('{"a": ');
    await user.tab();
    expect(screen.getByText('com_ui_tars_models_config_invalid')).toBeInTheDocument();

    await user.click(configBox());
    await user.paste('1}');
    await user.tab();
    expect(configBox().value).toBe('{\n  "a": 1\n}');
    expect(screen.queryByText('com_ui_tars_models_config_invalid')).not.toBeInTheDocument();
  });

  it('shows a stored config formatted without counting that as a change', async () => {
    const user = userEvent.setup();
    renderModal(vllmProfile);
    expect(configBox().value).toBe('{\n  "is_multi_modal": true,\n  "context_windows": 192000\n}');

    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('ModelProfileModal default model', () => {
  const defaultSwitch = () => screen.getByRole('switch', { name: 'com_ui_tars_models_default' });
  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'com_ui_save' }));

  it('always says that only a model open to everyone can be the default', () => {
    renderModal(profile);
    expect(screen.getByText('com_ui_tars_models_default_hint')).toBeInTheDocument();
    expect(defaultSwitch()).toBeEnabled();
    expect(defaultSwitch()).not.toBeChecked();
  });

  it('sends only the mark, naming the model that loses it', async () => {
    const user = userEvent.setup();
    const previous = { ...vllmProfile, id: 'p-2', is_default: true };
    render(
      <ModelProfileModal
        profile={profile}
        profiles={[previous, profile]}
        onOpenChange={jest.fn()}
      />,
    );
    await user.click(defaultSwitch());
    expect(screen.getByText('com_ui_tars_models_default_replaces:gemma-4-31B')).toBeInTheDocument();
    await save(user);
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'p-1', data: { isDefault: true } });
  });

  it('lets the current default be cleared, saying that none is left', async () => {
    const user = userEvent.setup();
    renderModal({ ...profile, is_default: true });
    await user.click(defaultSwitch());
    expect(screen.getByText('com_ui_tars_models_default_none')).toBeInTheDocument();
    await save(user);
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'p-1', data: { isDefault: false } });
  });

  it.each([
    ['com_ui_tars_models_default_blocked_assigned', profile, true],
    ['com_ui_tars_models_default_blocked_disabled', { ...profile, status: 0 }, false],
    [
      'com_ui_tars_models_default_blocked_not_chat',
      { ...profile, config: '{"capability": "transcription"}' },
      false,
    ],
  ])('locks the switch and explains why: %s', (reason, target, assigned) => {
    render(
      <ModelProfileModal
        profile={target}
        profiles={[target]}
        assigned={assigned}
        onOpenChange={jest.fn()}
      />,
    );
    expect(defaultSwitch()).toBeDisabled();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it('warns, without refusing, when the model cannot be used right now', async () => {
    const user = userEvent.setup();
    render(
      <ModelProfileModal
        profile={profile}
        profiles={[profile]}
        unavailable={true}
        onOpenChange={jest.fn()}
      />,
    );
    const hint = 'com_ui_tars_models_default_unavailable_hint';
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    await user.click(defaultSwitch());
    expect(screen.getByText(hint)).toBeInTheDocument();
    await save(user);
    expect(mockUpdate).toHaveBeenCalledWith({ id: 'p-1', data: { isDefault: true } });
  });

  it('can mark a model as the default while creating it', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.type(screen.getByLabelText(/^com_ui_tars_models_name/), 'gemma-4-31B');
    await user.click(screen.getByRole('combobox', { name: /com_ui_tars_models_type/ }));
    await user.click(
      screen.getByRole('option', { name: 'com_ui_tars_models_type_vllm', hidden: true }),
    );
    await user.type(
      screen.getByLabelText(/com_ui_tars_models_endpoint/),
      'http://10.0.0.5:8000/v1',
    );
    await user.click(defaultSwitch());
    await save(user);
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ isDefault: true }));
  });
});
