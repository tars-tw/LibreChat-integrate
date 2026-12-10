import { useId, useMemo } from 'react';
import { Chip, Input, Label, Radio, Button, Spinner } from '@librechat/client';
import {
  Users,
  Search,
  Filter,
  Calendar,
  RotateCcw,
  RefreshCw,
  ChevronUp,
  UserRound,
  SlidersHorizontal,
} from 'lucide-react';
import type { TTarsTokenUser } from 'librechat-data-provider';
import type { PickerOption } from '../../Audit/Picker';
import type { DatePreset } from '../../Audit/helpers';
import { DATE_PRESETS, matchPreset, presetRange } from '../../Audit/helpers';
import { PRESET_LABELS } from '../../Audit/Filters';
import { defaultReportRange } from './helpers';
import PersonSearch from './PersonSearch';
import Picker from '../../Audit/Picker';
import { personName } from '../helpers';
import { useLocalize } from '~/hooks';

/** Whose usage the report reads: everyone, chosen groups, or one person. */
export type ReportScope = 'all' | 'groups' | 'person';

export interface ReportFilterState {
  start: string;
  end: string;
  scope: ReportScope;
  groupIds: string[];
  person: TTarsTokenUser | null;
}

export const initialReportFilters = (): ReportFilterState => ({
  ...defaultReportRange(),
  scope: 'all',
  groupIds: [],
  person: null,
});

/** One person over the last 30 days: the period the quota list's usage column covers. */
export const recentPersonFilters = (person: TTarsTokenUser): ReportFilterState => ({
  ...presetRange('month30'),
  scope: 'person',
  groupIds: [],
  person,
});

/** Whether the filters can be searched: a real range, and a pick for a narrowed scope. */
export const reportFiltersReady = (filters: ReportFilterState): boolean =>
  filters.start !== '' &&
  filters.end !== '' &&
  filters.start <= filters.end &&
  (filters.scope !== 'groups' || filters.groupIds.length > 0) &&
  (filters.scope !== 'person' || filters.person != null);

/**
 * The token report's filter bar. The scope is chosen first, so only the picker
 * it needs is on show (rather than two fields where one disables the other).
 * A search folds it into one line of the conditions in force; a narrowed scope
 * can be cleared on the spot, which searches again for everyone.
 */
export default function Filters({
  filters,
  onChange,
  onSubmit,
  collapsed,
  onCollapsedChange,
  isLoading,
  groupOptions,
}: {
  filters: ReportFilterState;
  onChange: (next: ReportFilterState) => void;
  /** Runs the search; given the filters when they changed in the same step. */
  onSubmit: (next?: ReportFilterState) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  isLoading: boolean;
  groupOptions: PickerOption[];
}) {
  const localize = useLocalize();
  const dateLabelId = useId();
  const scopeLabelId = useId();
  const preset = matchPreset(filters);
  const rangeInvalid = filters.start === '' || filters.end === '' || filters.start > filters.end;
  const ready = reportFiltersReady(filters);

  const presetOptions = useMemo(
    () => DATE_PRESETS.map((value) => ({ value, label: localize(PRESET_LABELS[value]) })),
    [localize],
  );
  const scopeOptions = useMemo(
    () => [
      { value: 'all', label: localize('com_ui_tars_report_scope_all') },
      { value: 'groups', label: localize('com_ui_tars_report_scope_groups') },
      { value: 'person', label: localize('com_ui_tars_report_scope_person') },
    ],
    [localize],
  );

  const range = `${filters.start} ~ ${filters.end}`;
  const dateText = preset === '' ? range : `${localize(PRESET_LABELS[preset])} · ${range}`;
  let scopeText: string | null = null;
  if (filters.scope === 'groups' && filters.groupIds.length > 0) {
    const names =
      filters.groupIds.length === 1
        ? (groupOptions.find((option) => option.value === filters.groupIds[0])?.label ??
          filters.groupIds[0])
        : localize('com_ui_tars_audit_selected_count', { 0: String(filters.groupIds.length) });
    scopeText = localize('com_ui_tars_audit_filter_chip', {
      0: localize('com_ui_tars_quota_col_group'),
      1: names,
    });
  } else if (filters.scope === 'person' && filters.person != null) {
    scopeText = localize('com_ui_tars_audit_filter_chip', {
      0: localize('com_ui_tars_quota_col_user'),
      1: personName(filters.person, filters.person.id),
    });
  }

  if (collapsed) {
    return (
      <section
        aria-label={localize('com_ui_tars_audit_filters')}
        className="border-border-light bg-surface-primary flex shrink-0 flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5"
      >
        <span className="text-text-primary flex items-center gap-1.5 text-sm font-medium">
          <Filter className="text-text-secondary size-4" aria-hidden="true" />
          {localize('com_ui_tars_audit_filters')}
        </span>
        <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <li className="min-w-0">
            <Chip
              tone="surface"
              leading={<Calendar className="size-3.5 shrink-0" aria-hidden="true" />}
              title={dateText}
            >
              {dateText}
            </Chip>
          </li>
          {scopeText != null && (
            <li className="min-w-0">
              <Chip
                tone="surface"
                leading={
                  filters.scope === 'person' ? (
                    <UserRound className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Users className="size-3.5 shrink-0" aria-hidden="true" />
                  )
                }
                onRemove={() => {
                  const next = { ...filters, scope: 'all' as const, groupIds: [], person: null };
                  onChange(next);
                  onSubmit(next);
                }}
                removeLabel={localize('com_ui_tars_audit_remove_option', { 0: scopeText })}
                title={scopeText}
              >
                {scopeText}
              </Chip>
            </li>
          )}
        </ul>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onCollapsedChange(false)}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {localize('com_ui_tars_audit_edit_filters')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={() => onSubmit()}
          >
            {isLoading ? (
              <Spinner className="size-4" />
            ) : (
              <RefreshCw className="size-4" aria-hidden="true" />
            )}
            {localize('com_ui_tars_audit_search_again')}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="border-border-light bg-surface-primary shrink-0 rounded-xl border">
      <header className="border-border-light flex items-center justify-between gap-2 border-b px-4 py-2">
        <h2 className="text-text-primary flex items-center gap-1.5 text-sm font-medium">
          <Filter className="text-text-secondary size-4" aria-hidden="true" />
          {localize('com_ui_tars_audit_filters')}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onCollapsedChange(true)}
          aria-label={localize('com_ui_collapse')}
          title={localize('com_ui_collapse')}
        >
          <ChevronUp className="size-4" aria-hidden />
        </Button>
      </header>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) {
            onSubmit();
          }
        }}
      >
        <div className="grid gap-x-4 gap-y-5 p-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <Label id={dateLabelId}>{localize('com_ui_tars_audit_date_range')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Radio
                tone="accent"
                options={presetOptions}
                value={preset}
                onChange={(value) => onChange({ ...filters, ...presetRange(value as DatePreset) })}
                wrap
                aria-labelledby={dateLabelId}
              />
              <div className="flex min-w-[18rem] flex-1 items-center gap-2">
                <Input
                  type="date"
                  value={filters.start}
                  max={filters.end === '' ? undefined : filters.end}
                  onChange={(event) => onChange({ ...filters, start: event.target.value })}
                  aria-label={localize('com_ui_tars_audit_start_date')}
                  className="min-w-0 flex-1"
                />
                <span className="text-text-secondary" aria-hidden="true">
                  →
                </span>
                <Input
                  type="date"
                  value={filters.end}
                  min={filters.start === '' ? undefined : filters.start}
                  onChange={(event) => onChange({ ...filters, end: event.target.value })}
                  aria-label={localize('com_ui_tars_audit_end_date')}
                  className="min-w-0 flex-1"
                />
              </div>
            </div>
            {rangeInvalid && (
              <p className="text-status-error text-xs">
                {localize('com_ui_tars_audit_date_range_invalid')}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label id={scopeLabelId}>{localize('com_ui_tars_report_scope')}</Label>
            <div className="flex flex-wrap items-start gap-2">
              <Radio
                tone="accent"
                options={scopeOptions}
                value={filters.scope}
                onChange={(value) => onChange({ ...filters, scope: value as ReportScope })}
                aria-labelledby={scopeLabelId}
              />
              {filters.scope === 'groups' && (
                <div className="min-w-[14rem] flex-1">
                  <Picker
                    id="tars-report-groups"
                    options={groupOptions}
                    selected={filters.groupIds}
                    onChange={(groupIds) => onChange({ ...filters, groupIds })}
                    placeholder={localize('com_ui_tars_report_pick_groups')}
                    chips
                  />
                </div>
              )}
              {filters.scope === 'person' && (
                <div className="min-w-[14rem] flex-1">
                  <PersonSearch
                    selected={filters.person}
                    onSelect={(person) => onChange({ ...filters, person })}
                    hideLabel
                  />
                </div>
              )}
            </div>
            {filters.scope === 'all' && (
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_report_scope_all_hint')}
              </p>
            )}
          </div>
        </div>

        <div className="border-border-light flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={() => onChange(initialReportFilters())}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {localize('com_ui_reset')}
          </Button>
          <Button type="submit" variant="submit" disabled={isLoading || !ready}>
            {isLoading ? (
              <Spinner className="size-4" />
            ) : (
              <Search className="size-4" aria-hidden="true" />
            )}
            {localize('com_ui_tars_audit_search')}
          </Button>
        </div>
      </form>
    </section>
  );
}
