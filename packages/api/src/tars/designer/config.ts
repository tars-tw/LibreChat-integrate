import {
  TARS_DESIGNER_TOOL_NAMES,
  tarsScenarioDesignerConfigSchema,
} from 'librechat-data-provider';
import type {
  TTarsConfig,
  TEphemeralAgent,
  TTarsScenarioDesignerConfig,
} from 'librechat-data-provider';
import { isTarsConfigured } from '~/tars/client';

/** `tars.scenarioDesigner` with its defaults, for a config that left any of it out. */
export const resolveScenarioDesignerConfig = (
  tars: Partial<TTarsConfig> | null | undefined,
): TTarsScenarioDesignerConfig => tarsScenarioDesignerConfigSchema.parse(tars?.scenarioDesigner);

/** Whether 情境設計師 is offered: switched on in librechat.yaml, with pwc_tars to work against. */
export const isTarsScenarioDesignerEnabled = (
  tars: Partial<TTarsConfig> | null | undefined,
): boolean => isTarsConfigured() && resolveScenarioDesignerConfig(tars).enabled;

/** The designer's tools for a chat that switched 情境設計師 on; the capability filter gates them. */
export const tarsDesignerToolsForToggle = (
  toggles: Pick<TEphemeralAgent, 'scenario_designer'> | null | undefined,
): string[] => (toggles?.scenario_designer === true ? [...TARS_DESIGNER_TOOL_NAMES] : []);
