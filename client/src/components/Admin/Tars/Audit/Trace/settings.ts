import type { TTarsJsonField, TTarsTracePayload } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { Localize } from './layout';

type Setting = {
  labelKey: TranslationKeys;
  /** The names each provider's client gives it. */
  keys: readonly string[];
  /** Listed even when the request left it out, as it is what a reader looks for. */
  always?: boolean;
};

const SETTINGS: readonly Setting[] = [
  { labelKey: 'com_endpoint_temperature', keys: ['temperature'], always: true },
  { labelKey: 'com_endpoint_top_k', keys: ['topK', 'top_k'] },
  {
    labelKey: 'com_endpoint_max_output_tokens',
    keys: [
      'maxOutputTokens',
      'max_output_tokens',
      'max_completion_tokens',
      'maxTokens',
      'max_tokens',
    ],
  },
  {
    labelKey: 'com_endpoint_frequency_penalty',
    keys: ['frequencyPenalty', 'frequency_penalty'],
  },
  { labelKey: 'com_endpoint_presence_penalty', keys: ['presencePenalty', 'presence_penalty'] },
];

/** What has a row of its own, so the rest is not a repeat of it. */
const LISTED = new Set(['model', ...SETTINGS.flatMap(({ keys }) => keys)]);

export type ModelSettingRow = { label: string; value: string; sent: boolean };

/**
 * The settings a LibreChat turn's model was called with, under the names of the chat's own
 * settings, and whatever else the call carried. A setting the request left out says so: nobody
 * set it, or the model does not take it and LibreChat dropped it.
 */
export function modelSettings(
  localize: Localize,
  provenance: TTarsTracePayload,
): { rows: ModelSettingRow[]; rest: Record<string, TTarsJsonField> } {
  const sent: Record<string, TTarsJsonField | undefined> = {
    ...(provenance.temperature != null && { temperature: provenance.temperature }),
    ...provenance.model_kwargs,
  };
  const rows = SETTINGS.flatMap(({ labelKey, keys, always }) => {
    const key = keys.find((name) => sent[name] != null);
    if (key == null && !always) {
      return [];
    }
    const value = key == null ? localize('com_ui_tars_audit_trace_not_sent') : String(sent[key]);
    return [{ label: localize(labelKey), value, sent: key != null }];
  });
  const rest = Object.fromEntries(
    Object.entries(provenance.model_kwargs ?? {}).filter(([key]) => !LISTED.has(key)),
  );
  return { rows, rest };
}
