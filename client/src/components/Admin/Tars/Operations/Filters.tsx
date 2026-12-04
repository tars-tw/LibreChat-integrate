import { useId, useMemo } from 'react';
import { Chip, Input, Label, Radio, Button, Spinner } from '@librechat/client';
import {
  Search,
  Filter,
  Layers,
  Calendar,
  RotateCcw,
  RefreshCw,
  ChevronUp,
  UserRound,
  ListChecks,
  SlidersHorizontal,
} from 'lucide-react';
import type { TTarsActionLogOptionsResponse } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { PickerOption } from '../Audit/Picker';
import type { DatePreset } from '../Audit/helpers';
import type { TranslationKeys } from '~/hooks';
import {
  ACTION_ORDER,
  actionConfig,
  presetWindow,
  defaultWindow,
  matchWindowPreset,
} from './helpers';
import { PRESET_LABELS } from '../Audit/Filters';
import { DATE_PRESETS } from '../Audit/helpers';
import { pickerLabel } from '../Audit/Picker';
import { useLocalize } from '~/hooks';
import Picker from '../Audit/Picker';

export interface OpsFilterState {
  start: string;
  end: string;
  userIds: string[];
  actionTypes: string[];
  modules: string[];
  keyword: string;
}

export const initialOpsFilters = (): OpsFilterState => {
  const { start, end } = defaultWindow();
  return { start, end, userIds: [], actionTypes: [], modules: [], keyword: '' };
};

/** One condition in force as the folded bar shows it; the time window cannot be removed. */
interface ActiveFilter {
  key: string;
  icon: LucideIcon;
  text: string;
  clear?: (filters: OpsFilterState) => OpsFilterState;
}

const EXTRA_MODULES: PickerOption[] = [
  { value: 'AUTH', label: 'AUTH' },
  { value: 'Agent', label: 'Agent' },
];

/**
 * The operation-audit filter bar, laid out and behaving as the other audit
 * pages' do: a quick range beside the exact times, the pickers, then reset and
 * search. A search folds it into a line of the conditions in force, each
 * removable on the spot, which searches again.
 */
export default function Filters({
  filters,
  onChange,
  onSubmit,
  collapsed,
  onCollapsedChange,
  isLoading,
  options,
  optionsLoading,
}: {
  filters: OpsFilterState;
  onChange: (next: OpsFilterState) => void;
  /** Runs the search; given the filters when they changed in the same step. */
  onSubmit: (next?: OpsFilterState) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  isLoading: boolean;
  options: TTarsActionLogOptionsResponse | undefined;
  optionsLoading: boolean;
}) {
  const localize = useLocalize();
  const rangeLabelId = useId();

  const set = <K extends keyof OpsFilterState>(key: K, value: OpsFilterState[K]) =>
    onChange({ ...filters, [key]: value });

  const userOptions: PickerOption[] = useMemo(
    () =>
      (options?.users ?? []).map((user) => ({
        value: user.user_id,
        label: pickerLabel(user.username, user.user_email, user.user_id),
      })),
    [options],
  );

  const moduleOptions: PickerOption[] = useMemo(() => {
    const extraValues = new Set(EXTRA_MODULES.map((option) => option.value));
    const fromApi: PickerOption[] = (options?.modules ?? [])
      .filter((module) => !extraValues.has(module.value))
      .map((module) => ({ value: module.value, label: module.title }));
    return [...EXTRA_MODULES, ...fromApi];
  }, [options]);

  /**
   * The full verb list, not only the verbs already present in the trail —
   * "nothing was deleted this month" is itself a finding worth being able to ask
   * for, and pwc_tars only reports the verbs it has rows for.
   */
  const actionOptions: PickerOption[] = useMemo(
    () =>
      ACTION_ORDER.map((action) => {
        const config = actionConfig(action);
        return { value: action, label: config != null ? localize(config.labelKey) : action };
      }),
    [localize],
  );
  const presetOptions = useMemo(
    () => DATE_PRESETS.map((value) => ({ value, label: localize(PRESET_LABELS[value]) })),
    [localize],
  );

  const rangeInvalid = filters.start === '' || filters.end === '' || filters.start > filters.end;
  const preset = matchWindowPreset(filters);

  const active = useMemo((): ActiveFilter[] => {
    const chip = (labelKey: TranslationKeys, value: string) =>
      localize('com_ui_tars_audit_filter_chip', { 0: localize(labelKey), 1: value });
    const picked = (ids: string[], list: PickerOption[]) =>
      ids.length === 1
        ? (list.find((option) => option.value === ids[0])?.label ?? ids[0])
        : localize('com_ui_tars_audit_selected_count', { 0: String(ids.length) });
    const range = `${filters.start.replace('T', ' ')} ~ ${filters.end.replace('T', ' ')}`;
    const items: ActiveFilter[] = [
      {
        key: 'range',
        icon: Calendar,
        text: preset === '' ? range : `${localize(PRESET_LABELS[preset as DatePreset])} · ${range}`,
      },
    ];
    if (filters.userIds.length > 0) {
      items.push({
        key: 'users',
        icon: UserRound,
        text: chip('com_ui_tars_audit_col_user', picked(filters.userIds, userOptions)),
        clear: (current) => ({ ...current, userIds: [] }),
      });
    }
    if (filters.actionTypes.length > 0) {
      items.push({
        key: 'actions',
        icon: ListChecks,
        text: chip('com_ui_tars_ops_col_action', picked(filters.actionTypes, actionOptions)),
        clear: (current) => ({ ...current, actionTypes: [] }),
      });
    }
    if (filters.modules.length > 0) {
      items.push({
        key: 'modules',
        icon: Layers,
        text: chip('com_ui_tars_ops_col_module', picked(filters.modules, moduleOptions)),
        clear: (current) => ({ ...current, modules: [] }),
      });
    }
    if (filters.keyword.trim() !== '') {
      items.push({
        key: 'keyword',
        icon: Search,
        text: chip('com_ui_tars_audit_keyword', `「${filters.keyword.trim()}」`),
        clear: (current) => ({ ...current, keyword: '' }),
      });
    }
    return items;
  }, [filters, preset, userOptions, actionOptions, moduleOptions, localize]);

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
          {active.map(({ key, icon: Icon, text, clear }) => (
            <li key={key} className="min-w-0">
              <Chip
                tone="surface"
                leading={<Icon className="size-3.5 shrink-0" aria-hidden="true" />}
                onRemove={
                  clear == null
                    ? undefined
                    : () => {
                        const next = clear(filters);
                        onChange(next);
                        onSubmit(next);
                      }
                }
                removeLabel={localize('com_ui_tars_audit_remove_option', { 0: text })}
                title={text}
              >
                {text}
              </Chip>
            </li>
          ))}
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
          if (!rangeInvalid) {
            onSubmit();
          }
        }}
      >
        <div className="grid gap-x-4 gap-y-5 p-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5 md:col-span-2 xl:col-span-3">
            <Label id={rangeLabelId}>{localize('com_ui_tars_ops_time_range')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Radio
                tone="accent"
                options={presetOptions}
                value={preset}
                onChange={(value) => onChange({ ...filters, ...presetWindow(value as DatePreset) })}
                wrap
                aria-labelledby={rangeLabelId}
              />
              <div className="flex min-w-[22rem] flex-1 items-center gap-2">
                <Input
                  type="datetime-local"
                  value={filters.start}
                  max={filters.end === '' ? undefined : filters.end}
                  onChange={(event) => set('start', event.target.value)}
                  aria-label={localize('com_ui_tars_audit_start_date')}
                  className="min-w-0 flex-1"
                />
                <span className="text-text-secondary" aria-hidden="true">
                  →
                </span>
                <Input
                  type="datetime-local"
                  value={filters.end}
                  min={filters.start === '' ? undefined : filters.start}
                  onChange={(event) => set('end', event.target.value)}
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

          <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
            <Label htmlFor="tars-ops-keyword">{localize('com_ui_tars_audit_keyword')}</Label>
            <Input
              id="tars-ops-keyword"
              value={filters.keyword}
              onChange={(event) => set('keyword', event.target.value)}
              placeholder={localize('com_ui_tars_ops_keyword_placeholder')}
            />
          </div>

          <div className="md:col-span-2">
            <Picker
              id="tars-ops-modules"
              label={localize('com_ui_tars_ops_col_module')}
              options={moduleOptions}
              selected={filters.modules}
              onChange={(values) => set('modules', values)}
              placeholder={localize('com_ui_tars_ops_all_modules')}
              disabled={optionsLoading}
              chips
            />
          </div>

          <Picker
            id="tars-ops-users"
            label={localize('com_ui_tars_audit_col_user')}
            options={userOptions}
            selected={filters.userIds}
            onChange={(values) => set('userIds', values)}
            placeholder={localize('com_ui_tars_audit_all_users')}
            disabled={optionsLoading}
            chips
          />
          <Picker
            id="tars-ops-actions"
            label={localize('com_ui_tars_ops_col_action')}
            options={actionOptions}
            selected={filters.actionTypes}
            onChange={(values) => set('actionTypes', values)}
            placeholder={localize('com_ui_tars_ops_all_actions')}
            chips
          />
        </div>

        <div className="border-border-light flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={() => onChange(initialOpsFilters())}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {localize('com_ui_reset')}
          </Button>
          <Button type="submit" variant="submit" disabled={isLoading || rangeInvalid}>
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
