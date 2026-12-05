import { useId, useMemo } from 'react';
import { TARS_AUDIT_NO_AGENT } from 'librechat-data-provider';
import { Chip, Input, Label, Radio, Button, Spinner, Checkbox } from '@librechat/client';
import {
  Bot,
  Search,
  Filter,
  BookOpen,
  Calendar,
  ThumbsUp,
  RotateCcw,
  ChevronUp,
  RefreshCw,
  UserRound,
  SlidersHorizontal,
} from 'lucide-react';
import type { TTarsAuditOptionsResponse } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { DatePreset } from './helpers';
import {
  DATE_PRESETS,
  matchPreset,
  presetRange,
  distinctLabels,
  defaultDateRange,
} from './helpers';
import { knowledgeBasePickerOptions } from '../Sources/helpers';
import Picker, { type PickerOption } from './Picker';
import { useLocalize } from '~/hooks';

/** Everything the operator can narrow the report by. */
export interface FilterState {
  start: string;
  end: string;
  userIds: string[];
  agentIds: string[];
  knowledgeBaseIds: string[];
  keyword: string;
  feedbackOnly: boolean;
}

export const initialFilters = (): FilterState => {
  const { start, end } = defaultDateRange();
  return {
    start,
    end,
    userIds: [],
    agentIds: [],
    knowledgeBaseIds: [],
    keyword: '',
    feedbackOnly: false,
  };
};

export const PRESET_LABELS: Record<DatePreset, TranslationKeys> = {
  today: 'com_ui_tars_audit_preset_today',
  week: 'com_ui_tars_audit_preset_week',
  month30: 'com_ui_tars_audit_preset_month30',
  thisMonth: 'com_ui_tars_audit_preset_this_month',
};

/** One active condition as the collapsed bar shows it; the date range alone cannot be removed. */
interface ActiveFilter {
  key: string;
  icon: LucideIcon;
  text: string;
  clear?: (filters: FilterState) => FilterState;
}

/**
 * The audit filter bar. A search folds it into one line of the conditions in
 * force, each removable on the spot, so the results get the screen; editing
 * opens the full form again.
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
  missingAgents = [],
}: {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  /** Runs the search; given the filters when they changed in the same step. */
  onSubmit: (next?: FilterState) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  isLoading: boolean;
  options: TTarsAuditOptionsResponse | undefined;
  optionsLoading: boolean;
  /** Agents a past result named that no longer exist, so their history can still be filtered. */
  missingAgents?: { id: string; label: string }[];
}) {
  const localize = useLocalize();
  const dateLabelId = useId();

  const set = <K extends keyof FilterState>(key: K, value: FilterState[K]) =>
    onChange({ ...filters, [key]: value });

  const userOptions: PickerOption[] = useMemo(
    () => (options?.users ?? []).map((user) => ({ value: user.id, label: user.username })),
    [options],
  );
  /** Chats run without a saved agent are 通用腦's, so they get an entry of their own. */
  const agentOptions: PickerOption[] = useMemo(() => {
    const live = (options?.agents ?? []).map((agent) => ({ id: agent.id, label: agent.name }));
    const known = new Set(live.map((agent) => agent.id));
    const agents = distinctLabels([
      ...live,
      ...missingAgents.filter((agent) => !known.has(agent.id)),
    ]);
    return [
      { value: TARS_AUDIT_NO_AGENT, label: localize('com_ui_tars_audit_no_agent') },
      ...agents.map((agent) => ({ value: agent.id, label: agent.label })),
    ];
  }, [options, missingAgents, localize]);
  const kbOptions: PickerOption[] = useMemo(
    () => knowledgeBasePickerOptions(options?.knowledge_bases ?? []),
    [options],
  );

  const rangeInvalid = filters.start === '' || filters.end === '' || filters.start > filters.end;
  const preset = matchPreset(filters);

  const presetOptions = useMemo(
    () => DATE_PRESETS.map((value) => ({ value, label: localize(PRESET_LABELS[value]) })),
    [localize],
  );

  /** The conditions in force, in the form's order, for the folded bar. */
  const active = useMemo((): ActiveFilter[] => {
    const chip = (labelKey: TranslationKeys, value: string) =>
      localize('com_ui_tars_audit_filter_chip', { 0: localize(labelKey), 1: value });
    const picked = (ids: string[], list: PickerOption[]) => {
      if (ids.length === 1) {
        return list.find((option) => option.value === ids[0])?.label ?? ids[0];
      }
      return localize('com_ui_tars_audit_selected_count', { 0: String(ids.length) });
    };
    const range = `${filters.start} ~ ${filters.end}`;
    const items: ActiveFilter[] = [
      {
        key: 'date',
        icon: Calendar,
        text: preset === '' ? range : `${localize(PRESET_LABELS[preset])} · ${range}`,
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
    if (filters.agentIds.length > 0) {
      items.push({
        key: 'agents',
        icon: Bot,
        text: chip('com_ui_tars_audit_col_agent', picked(filters.agentIds, agentOptions)),
        clear: (current) => ({ ...current, agentIds: [] }),
      });
    }
    if (filters.knowledgeBaseIds.length > 0) {
      items.push({
        key: 'kbs',
        icon: BookOpen,
        text: chip('com_ui_tars_audit_col_kb', picked(filters.knowledgeBaseIds, kbOptions)),
        clear: (current) => ({ ...current, knowledgeBaseIds: [] }),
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
    if (filters.feedbackOnly) {
      items.push({
        key: 'feedback',
        icon: ThumbsUp,
        text: localize('com_ui_tars_audit_feedback_only'),
        clear: (current) => ({ ...current, feedbackOnly: false }),
      });
    }
    return items;
  }, [filters, preset, userOptions, agentOptions, kbOptions, localize]);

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
          {/* Records keep arriving, so the same conditions are worth reading again. */}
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
            <Label id={dateLabelId}>{localize('com_ui_tars_audit_date_range')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Radio
                tone="accent"
                options={presetOptions}
                value={preset}
                onChange={(value) => {
                  const range = presetRange(value as DatePreset);
                  onChange({ ...filters, ...range });
                }}
                wrap
                aria-labelledby={dateLabelId}
              />
              <div className="flex min-w-[18rem] flex-1 items-center gap-2">
                <Input
                  type="date"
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
                  type="date"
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
            <Label htmlFor="tars-audit-keyword">{localize('com_ui_tars_audit_keyword')}</Label>
            <Input
              id="tars-audit-keyword"
              value={filters.keyword}
              onChange={(event) => set('keyword', event.target.value)}
              placeholder={localize('com_ui_tars_audit_keyword_placeholder')}
            />
          </div>

          <Picker
            id="tars-audit-users"
            label={localize('com_ui_tars_audit_col_user')}
            options={userOptions}
            selected={filters.userIds}
            onChange={(values) => set('userIds', values)}
            placeholder={localize('com_ui_tars_audit_all_users')}
            disabled={optionsLoading}
            chips
          />

          <Picker
            id="tars-audit-agents"
            label={localize('com_ui_tars_audit_col_agent')}
            options={agentOptions}
            selected={filters.agentIds}
            onChange={(values) => set('agentIds', values)}
            placeholder={localize('com_ui_tars_audit_all_agents')}
            disabled={optionsLoading}
            chips
          />
          <Picker
            id="tars-audit-kbs"
            label={localize('com_ui_tars_audit_col_kb')}
            options={kbOptions}
            selected={filters.knowledgeBaseIds}
            onChange={(values) => set('knowledgeBaseIds', values)}
            placeholder={localize('com_ui_tars_audit_all_kbs')}
            disabled={optionsLoading}
            chips
          />
          <div className="h-theme-field flex items-center">
            <label className="text-text-primary flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                aria-label={localize('com_ui_tars_audit_feedback_only')}
                checked={filters.feedbackOnly}
                onCheckedChange={(checked) => set('feedbackOnly', checked === true)}
              />
              {localize('com_ui_tars_audit_feedback_only')}
            </label>
          </div>
        </div>

        <div className="border-border-light flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={() => onChange(initialFilters())}>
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
