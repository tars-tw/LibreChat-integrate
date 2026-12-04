import { useId, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dropdown, Input, Label, Radio, Switch } from '@librechat/client';
import { unitKey, monthAfter, cadenceText, FREQUENCY_UNITS, formatLocalDisplay } from './helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useLocalize } from '~/hooks';

export interface ScheduleSettingsValue {
  frequency: string;
  frequencyUnit: string;
  startTime: string;
  endTime: string;
}

/** The one-click choices; minutes are reached through 自訂. */
const PRESET_UNITS: string[] = FREQUENCY_UNITS.filter((unit) => unit !== 'minute');

/** Must match UNIT_MINUTES in pwc_tars's schedule_limit.py. */
const UNIT_MINUTES: Record<string, number> = {
  minute: 1,
  hour: 60,
  day: 1440,
  week: 10080,
  month: 43200,
};

const belowMinimum = (frequency: number, unit: string, minMinutes: number): boolean =>
  frequency * (UNIT_MINUTES[unit] ?? 0) < minMinutes;

/** Whether the cadence is one pwc_tars will accept. */
export const settingsInvalid = (value: ScheduleSettingsValue, minMinutes: number = 1): boolean => {
  const frequency = Number(value.frequency);
  if (!Number.isInteger(frequency) || frequency < 1) {
    return true;
  }
  if (belowMinimum(frequency, value.frequencyUnit, minMinutes)) {
    return true;
  }
  if (value.startTime === '') {
    return true;
  }
  /** An end before the start would arm a job that can never run. */
  return value.endTime !== '' && value.endTime <= value.startTime;
};

const CUSTOM = 'custom';

/** Once an hour, day, week or month is the common case; anything else is typed in. */
const isPreset = (value: ScheduleSettingsValue): boolean =>
  value.frequency === '1' && PRESET_UNITS.includes(value.frequencyUnit);

/**
 * The cadence fields, shared by the create and edit dialogs and the document
 * group's own schedule section.
 *
 * Hourly, daily, weekly and monthly are one click; 自訂 opens 每 N
 * 分鐘/小時/天/週/月 for the rest. The end time is opt-in, and the sentence underneath reads the
 * whole setting back so it can be checked before saving.
 */
export default function ScheduleSettings({
  value,
  onChange,
  minMinutes = 1,
  fileCount,
}: {
  value: ScheduleSettingsValue;
  onChange: (next: ScheduleSettingsValue) => void;
  /** The shortest interval pwc_tars allows for the chosen source. */
  minMinutes?: number;
  /** The file count behind the limit; 0 when the fixed minimum applies instead. */
  fileCount?: number;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const dropdownSearch = useTarsDropdownSearch();
  const ids = useId();
  const [custom, setCustom] = useState(() => !isPreset(value));
  const [hasEnd, setHasEnd] = useState(() => value.endTime !== '');

  const set = <K extends keyof ScheduleSettingsValue>(key: K, next: ScheduleSettingsValue[K]) =>
    onChange({ ...value, [key]: next });

  const frequency = Number(value.frequency);
  const frequencyInvalid = !Number.isInteger(frequency) || frequency < 1;
  const tooShort = !frequencyInvalid && belowMinimum(frequency, value.frequencyUnit, minMinutes);
  const rangeInvalid = value.endTime !== '' && value.endTime <= value.startTime;

  const unitLabel = (unit: string) => {
    const key = unitKey(unit);
    return key != null ? localize(key) : unit;
  };

  const pickPreset = (next: string) => {
    if (next === CUSTOM) {
      setCustom(true);
      return;
    }
    setCustom(false);
    onChange({ ...value, frequency: '1', frequencyUnit: next });
  };

  const toggleEnd = (on: boolean) => {
    setHasEnd(on);
    set('endTime', on ? monthAfter(value.startTime) : '');
  };

  const preview = () => {
    if (frequencyInvalid || tooShort || value.startTime === '' || rangeInvalid) {
      return null;
    }
    const start = formatLocalDisplay(value.startTime, i18n.language);
    const cadence = cadenceText(localize, frequency, value.frequencyUnit);
    if (value.endTime === '') {
      return localize('com_ui_tars_sched_preview_open', { 0: start, 1: cadence });
    }
    return localize('com_ui_tars_sched_preview_until', {
      0: start,
      1: cadence,
      2: formatLocalDisplay(value.endTime, i18n.language),
    });
  };
  const summary = preview();

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label id={`${ids}-frequency`}>
          {localize('com_ui_tars_sched_frequency')}
          <span className="text-status-error-strong ml-0.5">*</span>
        </Label>
        <Radio
          options={[
            ...PRESET_UNITS.map((unit) => ({
              value: unit,
              label: cadenceText(localize, 1, unit),
            })),
            { value: CUSTOM, label: localize('com_ui_tars_sched_custom') },
          ]}
          value={custom ? CUSTOM : value.frequencyUnit}
          onChange={pickPreset}
          wrap
          aria-labelledby={`${ids}-frequency`}
        />
        {custom && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-text-primary text-sm">
                {localize('com_ui_tars_sched_every_prefix')}
              </span>
              <Input
                type="number"
                min={value.frequencyUnit === 'minute' ? minMinutes : 1}
                value={value.frequency}
                onChange={(event) => set('frequency', event.target.value)}
                aria-invalid={frequencyInvalid || tooShort}
                aria-label={localize('com_ui_tars_sched_frequency')}
                className="w-24"
              />
              <Dropdown
                {...dropdownSearch}
                value={value.frequencyUnit}
                onChange={(next) => set('frequencyUnit', next)}
                options={FREQUENCY_UNITS.map((unit) => ({ value: unit, label: unitLabel(unit) }))}
                ariaLabel={localize('com_ui_tars_sched_frequency_unit')}
                variant="field"
                className="w-28"
              />
            </div>
            {frequencyInvalid && (
              <p className="text-text-destructive text-xs">
                {localize('com_ui_tars_sched_frequency_invalid')}
              </p>
            )}
          </div>
        )}
        {/* Outside the custom fields, so a preset such as 每小時 shows it too. */}
        {tooShort && (
          <p className="text-text-destructive text-xs" role="alert">
            {fileCount != null && fileCount > 0
              ? localize('com_ui_tars_sched_min_interval_files', {
                  0: String(fileCount),
                  1: String(minMinutes),
                  /* A file-based limit is files × minutes each, so this is exact. */
                  2: String(minMinutes / fileCount),
                })
              : localize('com_ui_tars_sched_min_interval', { 0: String(minMinutes) })}
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-start`}>
            {localize('com_ui_tars_sched_start')}
            <span className="text-status-error-strong ml-0.5">*</span>
          </Label>
          <Input
            id={`${ids}-start`}
            type="datetime-local"
            value={value.startTime}
            onChange={(event) => set('startTime', event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={`${ids}-end`}>{localize('com_ui_tars_sched_end')}</Label>
            <Switch
              checked={hasEnd}
              onCheckedChange={toggleEnd}
              aria-label={localize('com_ui_tars_sched_end_set')}
            />
          </div>
          {hasEnd ? (
            <>
              <Input
                id={`${ids}-end`}
                type="datetime-local"
                value={value.endTime}
                onChange={(event) => set('endTime', event.target.value)}
                aria-invalid={rangeInvalid}
              />
              {rangeInvalid ? (
                <p className="text-text-destructive text-xs">
                  {localize('com_ui_tars_sched_range_invalid')}
                </p>
              ) : (
                /* pwc_tars marks a schedule stopped once the end time passes. */
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_sched_end_hint')}
                </p>
              )}
            </>
          ) : (
            <p className="text-text-secondary flex h-10 items-center text-sm">
              {localize('com_ui_tars_sched_no_end')}
            </p>
          )}
        </div>
      </div>

      {summary != null && (
        <p
          className="bg-surface-secondary text-text-primary flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
          aria-live="polite"
        >
          <CalendarClock className="text-text-secondary mt-0.5 size-4 shrink-0" aria-hidden />
          {summary}
        </p>
      )}
    </div>
  );
}
