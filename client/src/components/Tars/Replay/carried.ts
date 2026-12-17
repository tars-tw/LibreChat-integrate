import type { TranslationKeys } from '~/hooks';
import type { ReplayPlan } from './state';

/** What every replay takes from the turn, whatever else the reader brings along. */
export function settingKeys({ settings, ragSelection, picks }: ReplayPlan): TranslationKeys[] {
  const withQuestion: TranslationKeys[] = [
    ...(picks.manualSkills.length > 0 ? (['com_ui_tars_replay_carried_skills'] as const) : []),
    ...(picks.quotes.length > 0 ? (['com_ui_tars_replay_carried_quotes'] as const) : []),
    'com_ui_tars_replay_carried_question',
  ];
  if (settings.agent_id) {
    return [
      'com_ui_tars_replay_carried_agent',
      ...(picks.reasoning ? (['com_ui_tars_replay_carried_effort'] as const) : []),
      ...(ragSelection ? (['com_ui_tars_replay_carried_knowledge'] as const) : []),
      ...withQuestion,
    ];
  }
  return [
    settings.reasoning_effort || settings.effort || settings.thinkingLevel || picks.reasoning
      ? 'com_ui_tars_replay_carried_model_effort'
      : 'com_ui_tars_replay_carried_model',
    'com_ui_tars_replay_carried_switches',
    ...withQuestion,
  ];
}
