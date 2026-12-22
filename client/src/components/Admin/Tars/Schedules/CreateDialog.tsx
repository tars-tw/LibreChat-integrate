import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, RotateCw } from 'lucide-react';
import {
  Alert,
  Button,
  Dropdown,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { ScheduleSettingsValue } from './Settings';
import {
  useTarsSchedulesQuery,
  useTarsScheduleLimitQuery,
  useTarsKnowledgeBasesQuery,
  useCreateTarsScheduleMutation,
  useTarsKnowledgeBaseDatasetsQuery,
} from '~/data-provider';
import { useNewScheduleNotification } from './Notification/useNotification';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useRefuseIncomplete } from '../Notifications/Rules/fields';
import { knowledgeBasePickerOptions } from '../Sources/helpers';
import ScheduleSettings, { settingsInvalid } from './Settings';
import { errorMessage } from '../Notifications/helpers';
import DeliveryConfirm from './Notification/Confirm';
import NotificationPanel from './Notification/Panel';
import { scheduleSources } from './sources';
import SourcePicker from './SourcePicker';
import { defaultStart } from './helpers';
import { useLocalize } from '~/hooks';

/** A numbered heading, so the choices read in the order they depend on each other. */
function Step({
  index,
  id,
  label,
  required = true,
}: {
  index: number;
  id: string;
  label: string;
  required?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="bg-surface-tertiary text-text-secondary flex size-5 items-center justify-center rounded-full text-xs font-medium"
        aria-hidden
      >
        {index}
      </span>
      <Label id={id}>
        {label}
        {required && <span className="text-status-error-strong ml-0.5">*</span>}
      </Label>
    </div>
  );
}

/**
 * Schedules a website or document-group import that is already in a knowledge
 * base.
 *
 * The knowledge base is the dialog's first choice rather than a filter that has
 * to be set on the page before the button works. It starts on whatever the page
 * is showing, and is fixed when opened from one knowledge base's own page.
 *
 * Every source is listed, a scheduled one disabled with the reason beside it;
 * a document group is matched and sent by its import, since pwc_tars refuses a
 * group imported twice without knowing which import is meant.
 *
 * Notifications are optional and off to begin with. pwc_tars keeps them as a rule
 * scoped to the schedule, so they are saved once the schedule exists; if that save
 * fails the schedule stays, and the toast says to finish them in 編輯.
 */
export default function ScheduleCreateDialog({
  knowledgeBaseId: initialKnowledgeBaseId,
  lockKnowledgeBase = false,
  onClose,
}: {
  knowledgeBaseId?: string;
  lockKnowledgeBase?: boolean;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const ids = useId();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();

  const [knowledgeBaseId, setKnowledgeBaseId] = useState(initialKnowledgeBaseId ?? '');
  const [picked, setPicked] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [value, setValue] = useState<ScheduleSettingsValue>(() => ({
    frequency: '1',
    frequencyUnit: 'day',
    startTime: defaultStart(),
    endTime: '',
  }));

  const knowledgeBasesQuery = useTarsKnowledgeBasesQuery({ enabled: !lockKnowledgeBase });
  const datasetsQuery = useTarsKnowledgeBaseDatasetsQuery(knowledgeBaseId);
  const schedulesQuery = useTarsSchedulesQuery(knowledgeBaseId, {
    enabled: knowledgeBaseId !== '',
  });

  const sources = useMemo(
    () =>
      datasetsQuery.data == null || schedulesQuery.data == null
        ? []
        : scheduleSources(datasetsQuery.data, schedulesQuery.data, localize),
    [datasetsQuery.data, schedulesQuery.data, localize],
  );

  /** Falls back to the first free source, so a list with one choice needs no click. */
  const chosen =
    sources.find((source) => source.key === picked && source.schedule == null) ??
    sources.find((source) => source.schedule == null);

  const limitQuery = useTarsScheduleLimitQuery({
    knowledgeBaseId,
    datasetType: chosen?.type,
    datasetId: chosen?.datasetId,
    associationId: chosen?.associationId,
  });
  const minMinutes = limitQuery.data?.min_minutes;

  const knowledgeBaseName =
    (knowledgeBasesQuery.data ?? []).find((kb) => kb.id === knowledgeBaseId)?.name ??
    datasetsQuery.data?.knowledge_base?.name ??
    '';

  const createMutation = useCreateTarsScheduleMutation();
  const notification = useNewScheduleNotification(knowledgeBaseId);
  const refuseIncomplete = useRefuseIncomplete();

  /** Not offered until the limit is known, so a too-short interval cannot slip through. */
  const canCreate =
    chosen != null && minMinutes != null && !settingsInvalid(value, minMinutes) && !saving;

  /** The toast once the schedule exists: whether its notifications were saved too, and if not why. */
  const createdToast = async (
    schedule: TTarsSchedule | null,
  ): Promise<{ message: string; status: 'success' | 'warning' }> => {
    if (!notification.enabled) {
      return { message: localize('com_ui_tars_sched_created'), status: 'success' };
    }
    let reason: string | undefined;
    try {
      if (schedule != null) {
        await notification.commit(schedule.id);
        return { message: localize('com_ui_tars_sched_created'), status: 'success' };
      }
    } catch (error) {
      reason = errorMessage(error);
    }
    return {
      message:
        reason != null
          ? localize('com_ui_tars_sched_created_notif_failed_reason', { 0: reason })
          : localize('com_ui_tars_sched_created_notif_failed'),
      status: 'warning',
    };
  };

  /** Notifications that cannot go out yet are asked about once; creating stays allowed. */
  const create = async (confirmed = false) => {
    setSubmitted(true);
    if (chosen == null || refuseIncomplete(notification.problems, document)) {
      return;
    }
    if (!confirmed && notification.blockers.length > 0) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setSaving(true);
    let schedule: TTarsSchedule | null;
    try {
      ({ schedule } = await createMutation.mutateAsync({
        datasetId: chosen.datasetId,
        datasetType: chosen.type,
        associationId: chosen.associationId,
        knowledgeBaseId,
        frequency: Number(value.frequency),
        frequencyUnit: value.frequencyUnit,
        startTime: value.startTime,
        endTime: value.endTime === '' ? undefined : value.endTime,
      }));
    } catch (error) {
      setSaving(false);
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_sched_create_failed'),
        status: 'error',
      });
      return;
    }
    showToast(await createdToast(schedule));
    onClose();
  };

  const sourcesBody = () => {
    if (knowledgeBaseId === '') {
      return (
        <p className="border-border-light text-text-secondary rounded-lg border border-dashed px-3 py-6 text-center text-sm">
          {localize('com_ui_tars_sched_source_pick_kb_first')}
        </p>
      );
    }
    if (datasetsQuery.isLoading || schedulesQuery.isLoading) {
      return (
        <div className="flex h-24 items-center justify-center">
          <Spinner />
        </div>
      );
    }
    if (datasetsQuery.isError || schedulesQuery.isError) {
      return (
        <Alert variant="error" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{localize('com_ui_tars_sched_sources_failed')}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void datasetsQuery.refetch();
                void schedulesQuery.refetch();
              }}
            >
              <RotateCw className="size-3.5" aria-hidden />
              {localize('com_ui_refresh')}
            </Button>
          </div>
        </Alert>
      );
    }
    if (sources.length === 0) {
      return (
        <Alert variant="neutral" role="note">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{localize('com_ui_tars_sched_source_none')}</span>
            {!lockKnowledgeBase && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/knowledge-bases/${knowledgeBaseId}`)}
              >
                {localize('com_ui_tars_sched_open_kb')}
                <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
        </Alert>
      );
    }
    return (
      <div className="space-y-2">
        <SourcePicker
          sources={sources}
          value={chosen?.key ?? ''}
          onChange={setPicked}
          aria-labelledby={`${ids}-source`}
        />
        {chosen == null ? (
          <Alert variant="neutral" role="note">
            {localize('com_ui_tars_sched_no_candidates')}
          </Alert>
        ) : (
          sources.some((source) => source.schedule != null) && (
            <p className="text-text-secondary text-xs">
              {localize('com_ui_tars_sched_source_scheduled_note')}
            </p>
          )
        )}
      </div>
    );
  };

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !saving && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sched_new')}
        description={localize('com_ui_tars_sched_new_desc')}
        /* The body scrolls between a fixed header and button row: turned on, the
           notification step makes the dialog taller than most screens. */
        className="flex max-h-[90dvh] w-11/12 flex-col overflow-hidden md:max-w-2xl"
        showCloseButton={true}
        mainClassName="min-h-0 min-w-0 flex-1 overflow-y-auto"
        main={
          <div className="min-w-0 space-y-5 pr-1 pb-2">
            <section className="space-y-2">
              <Step
                index={1}
                id={`${ids}-kb`}
                label={localize('com_ui_tars_sched_knowledge_base')}
              />
              {lockKnowledgeBase ? (
                <p className="border-border-light bg-surface-secondary text-text-primary rounded-lg border px-3 py-2 text-sm">
                  {knowledgeBaseName}
                </p>
              ) : (
                <Dropdown
                  {...dropdownSearch}
                  value={knowledgeBaseId}
                  onChange={(next) => {
                    setKnowledgeBaseId(next);
                    setPicked('');
                  }}
                  options={knowledgeBasePickerOptions(knowledgeBasesQuery.data ?? [])}
                  placeholder={localize('com_ui_tars_sched_pick_kb')}
                  aria-labelledby={`${ids}-kb`}
                  variant="field"
                  className="w-full"
                />
              )}
            </section>

            <section className="space-y-2">
              <Step index={2} id={`${ids}-source`} label={localize('com_ui_tars_sched_source')} />
              {sourcesBody()}
            </section>

            <section className="space-y-2">
              <Step
                index={3}
                id={`${ids}-settings`}
                label={localize('com_ui_tars_sched_settings')}
                required={false}
              />
              {limitQuery.isError && (
                <Alert variant="error" role="alert">
                  {localize('com_ui_tars_sched_limit_failed')}
                </Alert>
              )}
              <ScheduleSettings
                value={value}
                onChange={setValue}
                minMinutes={minMinutes}
                fileCount={limitQuery.data?.file_count}
              />
            </section>

            <section className="space-y-2">
              <Step
                index={4}
                id={`${ids}-notification`}
                label={localize('com_ui_tars_sched_notif')}
                required={false}
              />
              {knowledgeBaseId === '' ? (
                <p className="border-border-light text-text-secondary rounded-lg border border-dashed px-3 py-6 text-center text-sm">
                  {localize('com_ui_tars_sched_notif_pick_kb_first')}
                </p>
              ) : (
                <NotificationPanel notification={notification} submitted={submitted} />
              )}
            </section>
          </div>
        }
        buttons={
          <Button variant="submit" disabled={!canCreate} onClick={() => void create()}>
            {saving ? <Spinner className="size-4" /> : localize('com_ui_create')}
          </Button>
        }
      />
      {confirming && (
        <DeliveryConfirm
          blockers={notification.blockers}
          teamsUnaffected={notification.teamsUnaffected}
          confirmLabel={localize('com_ui_tars_sched_notif_confirm_create')}
          onConfirm={() => void create(true)}
          onCancel={() => setConfirming(false)}
        />
      )}
    </OGDialog>
  );
}
