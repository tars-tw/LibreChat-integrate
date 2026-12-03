import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Plus, RotateCw, Search } from 'lucide-react';
import { Button, Dropdown, Input, Label, Spinner } from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { ScheduleView } from './helpers';
import { useTarsKnowledgeBasesQuery, useTarsSchedulesQuery } from '~/data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { knowledgeBasePickerOptions } from '../Sources/helpers';
import { countViews, inView, scheduleState } from './helpers';
import ScheduleCreateDialog from './CreateDialog';
import ScheduleLoadFailed from './LoadFailed';
import ScheduleSummary from './Summary';
import { useLocalize } from '~/hooks';
import OrphanNotice from './Orphans';
import ScheduleSheet from './Detail';
import ScheduleTable from './Table';

/** Sentinel for the "all" options, which have no value of their own. */
const ALL = '__all__';

/** API datasets are no longer offered, so the filter leaves them out. */
const SCHEDULE_TYPES: { value: string; labelKey: TranslationKeys }[] = [
  { value: 'website', labelKey: 'com_ui_tars_kb_stat_websites' },
  { value: 'file_system', labelKey: 'com_ui_tars_kb_stat_file_systems' },
];

/**
 * Every schedule the caller can see: counted by state in cards that also
 * filter, then narrowed by knowledge base, type and name.
 *
 * Creating one is always open: the dialog asks for the knowledge base itself,
 * starting on the one this page is filtered to.
 */
export default function ScheduleManager() {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { i18n } = useTranslation();

  const [knowledgeBaseId, setKnowledgeBaseId] = useState(ALL);
  const [datasetType, setDatasetType] = useState(ALL);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<ScheduleView>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const { data: knowledgeBases = [] } = useTarsKnowledgeBasesQuery();
  const scoped = knowledgeBaseId === ALL ? undefined : knowledgeBaseId;
  const schedulesQuery = useTarsSchedulesQuery(scoped);

  const schedules = useMemo(() => schedulesQuery.data ?? [], [schedulesQuery.data]);
  /** Read back from the list, so the panel follows a run or an edit and closes once deleted. */
  const selected = schedules.find((schedule) => schedule.id === selectedId);
  /** The load's own time, so "within 24 hours" stays put between the counts and the rows. */
  const now = schedulesQuery.dataUpdatedAt || Date.now();

  /** What the knowledge base, type and search leave; the cards count within it. */
  const narrowed = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return schedules.filter(
      (schedule) =>
        (datasetType === ALL || schedule.dataset_type === datasetType) &&
        (needle === '' ||
          schedule.dataset_name.toLowerCase().includes(needle) ||
          schedule.knowledge_base_name.toLowerCase().includes(needle)),
    );
  }, [schedules, search, datasetType]);
  const counts = useMemo(() => countViews(narrowed, now), [narrowed, now]);
  const orphans = useMemo(
    () => narrowed.filter((schedule) => scheduleState(schedule) === 'orphan'),
    [narrowed],
  );
  const filtered = useMemo(
    () => (view === 'all' ? narrowed : narrowed.filter((schedule) => inView(schedule, view, now))),
    [narrowed, view, now],
  );

  /** Leaves the knowledge base alone: it also scopes the request and is chosen on purpose. */
  const clearFilters = () => {
    setView('all');
    setDatasetType(ALL);
    setSearch('');
  };

  /** Loading, empty and populated are three outcomes, not a nested ternary. */
  const body = () => {
    if (schedulesQuery.isLoading) {
      return (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      );
    }
    /** Checked before the empty state, which it would otherwise look like. */
    if (schedulesQuery.isError) {
      return <ScheduleLoadFailed onRetry={() => void schedulesQuery.refetch()} />;
    }
    if (filtered.length === 0) {
      const narrowedByUs = schedules.length > 0;
      return (
        <div className="text-text-secondary flex flex-col items-center gap-3 py-16 text-sm">
          <CalendarClock className="text-text-tertiary size-10" aria-hidden />
          {localize(narrowedByUs ? 'com_ui_tars_sched_no_match' : 'com_ui_tars_sched_empty')}
          {narrowedByUs && (
            <Button variant="outline" size="sm" onClick={clearFilters}>
              {localize('com_ui_clear_filters')}
            </Button>
          )}
        </div>
      );
    }
    return (
      <ScheduleTable
        schedules={filtered}
        locale={i18n.language}
        showKnowledgeBase
        onSelect={(schedule: TTarsSchedule) => setSelectedId(schedule.id)}
      />
    );
  };

  return (
    <div className="space-y-4">
      <ScheduleSummary
        counts={counts}
        view={view}
        loading={schedulesQuery.isLoading}
        onChange={setView}
      />

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label id="tars-sched-kb-label">{localize('com_ui_tars_sched_knowledge_base')}</Label>
          <Dropdown
            {...dropdownSearch}
            value={knowledgeBaseId}
            onChange={setKnowledgeBaseId}
            options={[
              { value: ALL, label: localize('com_ui_tars_sched_all_knowledge_bases') },
              ...knowledgeBasePickerOptions(knowledgeBases),
            ]}
            aria-labelledby="tars-sched-kb-label"
            sizeClasses="min-w-[16rem]"
          />
        </div>

        <div className="space-y-1.5">
          <Label id="tars-sched-type-label">{localize('com_ui_tars_sched_type')}</Label>
          <Dropdown
            {...dropdownSearch}
            value={datasetType}
            onChange={setDatasetType}
            options={[
              { value: ALL, label: localize('com_ui_tars_sched_all_types') },
              ...SCHEDULE_TYPES.map((type) => ({
                value: type.value,
                label: localize(type.labelKey),
              })),
            ]}
            aria-labelledby="tars-sched-type-label"
            sizeClasses="min-w-[10rem]"
          />
        </div>

        <div className="relative min-w-[9rem] flex-1 sm:max-w-xs">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localize('com_ui_tars_kb_ds_search')}
            aria-label={localize('com_ui_tars_kb_ds_search')}
            className="pl-9"
          />
        </div>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => void schedulesQuery.refetch()}
          disabled={schedulesQuery.isFetching}
          aria-label={localize('com_ui_refresh')}
          title={localize('com_ui_refresh')}
          className="text-text-secondary"
        >
          {schedulesQuery.isFetching ? (
            <Spinner className="size-4" />
          ) : (
            <RotateCw className="size-4" aria-hidden />
          )}
        </Button>

        <Button variant="submit" onClick={() => setCreating(true)} className="ml-auto gap-1.5">
          <Plus className="size-4" aria-hidden />
          {localize('com_ui_tars_sched_new')}
        </Button>
      </div>

      {!schedulesQuery.isLoading && (
        <OrphanNotice
          orphans={orphans}
          onView={view === 'orphan' ? undefined : () => setView('orphan')}
        />
      )}

      {body()}

      {selected != null && (
        <ScheduleSheet
          schedule={selected}
          locale={i18n.language}
          onClose={() => setSelectedId(null)}
        />
      )}

      {creating && (
        <ScheduleCreateDialog knowledgeBaseId={scoped} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}
