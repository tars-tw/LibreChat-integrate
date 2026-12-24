import { useId, useMemo } from 'react';
import { Input, Label, Radio } from '@librechat/client';
import type { ModifiedChoice, ModifiedProblem, DatePreset, DatedFiles } from './dates';
import type { TranslationKeys } from '~/hooks';
import { DATE_PRESETS, displayDay, applyPreset, modifiedProblem } from './dates';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const PRESET_LABELS: Record<DatePreset, TranslationKeys> = {
  any: 'com_ui_any',
  year1: 'com_ui_tars_kb_ds_modified_year1',
  year3: 'com_ui_tars_kb_ds_modified_year3',
  year5: 'com_ui_tars_kb_ds_modified_year5',
  custom: 'com_ui_custom',
};

const PROBLEM_LABELS: Record<ModifiedProblem, TranslationKeys> = {
  blank: 'com_ui_tars_kb_ds_modified_blank',
  order: 'com_ui_tars_kb_ds_modified_order',
};

/** Keeps the year to four digits, which a date input without a maximum does not. */
const LAST_DAY = '9999-12-31';

/**
 * Which files a document group takes by when they were last updated: a preset that
 * fills in the start date, or any dates, either side of which may stay blank. The
 * sentence below says what the dates mean, so a preset reads as the fixed day it is.
 */
export default function ModifiedField({
  value,
  onChange,
  disabled,
}: {
  value: ModifiedChoice;
  onChange: (value: ModifiedChoice) => void;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const labelId = useId();
  const hintId = useId();
  const { preset, modifiedFrom, modifiedTo } = value;
  const problem = modifiedProblem(value);

  const options = useMemo(
    () => DATE_PRESETS.map((option) => ({ value: option, label: localize(PRESET_LABELS[option]) })),
    [localize],
  );

  const hint = (): string => {
    if (problem != null) {
      return localize(PROBLEM_LABELS[problem]);
    }
    const from = displayDay(modifiedFrom);
    const to = displayDay(modifiedTo);
    if (from !== '' && to !== '') {
      return localize('com_ui_tars_kb_ds_modified_between_hint', { 0: from, 1: to });
    }
    if (from !== '') {
      return localize('com_ui_tars_kb_ds_modified_since_hint', { 0: from });
    }
    return to !== ''
      ? localize('com_ui_tars_kb_ds_modified_until_hint', { 0: to })
      : localize('com_ui_tars_kb_ds_modified_any_hint');
  };

  return (
    <div className="space-y-1.5">
      <Label id={labelId}>{localize('com_ui_tars_kb_ds_modified')}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Radio
          tone="accent"
          options={options}
          value={preset}
          onChange={(next) => onChange(applyPreset(next as DatePreset, value))}
          disabled={disabled}
          wrap
          aria-labelledby={labelId}
        />
        <div className="flex min-w-[min(18rem,100%)] flex-1 items-center gap-2">
          <Input
            type="date"
            value={modifiedFrom}
            max={modifiedTo === '' ? LAST_DAY : modifiedTo}
            onChange={(event) =>
              onChange({ preset: 'custom', modifiedFrom: event.target.value, modifiedTo })
            }
            disabled={disabled}
            aria-label={localize('com_ui_tars_audit_start_date')}
            aria-describedby={hintId}
            aria-invalid={problem === 'order'}
            className="min-w-0 flex-1"
          />
          <span className="text-text-secondary" aria-hidden="true">
            →
          </span>
          <Input
            type="date"
            value={modifiedTo}
            min={modifiedFrom === '' ? undefined : modifiedFrom}
            max={LAST_DAY}
            onChange={(event) =>
              onChange({ preset: 'custom', modifiedFrom, modifiedTo: event.target.value })
            }
            disabled={disabled}
            aria-label={localize('com_ui_tars_audit_end_date')}
            aria-describedby={hintId}
            aria-invalid={problem === 'order'}
            className="min-w-0 flex-1"
          />
        </div>
      </div>
      <p
        id={hintId}
        className={cn('text-xs', problem === 'order' ? 'text-status-error' : 'text-text-secondary')}
      >
        {hint()}
      </p>
    </div>
  );
}

/** How the dates split a listed folder: the files they let in, and those they leave out. */
export function ModifiedMatch({ dated }: { dated: DatedFiles }) {
  const localize = useLocalize();
  const { files, skippedByDate, skippedUnknownTime } = dated;
  return (
    <p role="status" className="text-text-secondary flex flex-wrap gap-x-2 text-sm">
      <span>
        {localize('com_ui_tars_kb_ds_modified_match', {
          0: String(files.length),
          1: String(skippedByDate),
        })}
      </span>
      {skippedUnknownTime > 0 && (
        <span>
          {localize('com_ui_tars_kb_ds_modified_unknown', { 0: String(skippedUnknownTime) })}
        </span>
      )}
    </p>
  );
}
