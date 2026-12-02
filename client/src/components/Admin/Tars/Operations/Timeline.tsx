import { Fragment, useMemo, useState } from 'react';
import { Inbox, ArrowLeft, ChevronRight } from 'lucide-react';
import { Radio, Button, Spinner, Chip } from '@librechat/client';
import type { TTarsActionLog, TTarsActionLogModule } from 'librechat-data-provider';
import { ACTION_ORDER, actionConfig, moduleLabel } from './helpers';
import { useTarsUserOperationLogsQuery } from '~/data-provider';
import { clockTime, dayLabel } from '../Audit/helpers';
import { formatDateTime } from '../Users/helpers';
import ActionBadge from './ActionBadge';
import { useLocalize } from '~/hooks';
import Sheet from '../Audit/Sheet';
import LogDetail from './Detail';

/** Who the timeline is for. */
export interface TimelineTarget {
  userId: string;
  username: string | null;
  email: string | null;
}

/**
 * One operator's whole activity in the current window, in the side panel:
 * grouped by day, narrowed by verb, each entry opening its full record in the
 * same panel with a way back. pwc_tars returns it unpaged and newest-first,
 * which is what a timeline wants: "what did this person do", not "give me the
 * first twenty things".
 */
export default function Timeline({
  target,
  window: activeWindow,
  modules,
  locale,
  onClose,
}: {
  target: TimelineTarget;
  window: { start_date?: string; end_date?: string };
  modules: TTarsActionLogModule[];
  locale: string;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const query = useTarsUserOperationLogsQuery(target.userId, activeWindow);
  const logs = useMemo(() => query.data ?? [], [query.data]);
  const [verb, setVerb] = useState('all');
  const [open, setOpen] = useState<TTarsActionLog | null>(null);

  /** The verbs this person used, with how often, in the summary row's order. */
  const verbs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of logs) {
      const key =
        actionConfig(log.action_type) != null ? String(log.action_type).toUpperCase() : 'OTHER';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return ACTION_ORDER.filter((action) => counts.has(action)).map((action) => ({
      action,
      count: counts.get(action) ?? 0,
    }));
  }, [logs]);

  const shown = useMemo(
    () =>
      verb === 'all'
        ? logs
        : logs.filter((log) => {
            const key =
              actionConfig(log.action_type) != null
                ? String(log.action_type).toUpperCase()
                : 'OTHER';
            return key === verb;
          }),
    [logs, verb],
  );

  const name = target.username ?? localize('com_ui_tars_ops_timeline_title');
  const period = `${(activeWindow.start_date ?? '').replace('T', ' ')} ~ ${(activeWindow.end_date ?? '').replace('T', ' ')}`;

  if (open != null) {
    return (
      <Sheet
        title={localize('com_ui_tars_ops_detail_title')}
        onClose={onClose}
        scrollKey={open.id}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(null)}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {localize('com_ui_tars_ops_back_to_timeline')}
          </Button>
        }
        meta={<p className="text-text-secondary text-sm">{name}</p>}
      >
        <LogDetail log={open} modules={modules} locale={locale} />
      </Sheet>
    );
  }

  return (
    <Sheet
      title={name}
      onClose={onClose}
      scrollKey={`${target.userId}-${verb}`}
      meta={
        <div className="space-y-3">
          <p className="text-text-secondary text-sm">
            {[target.email, period].filter(Boolean).join(' · ')}
          </p>
          <div className="text-text-secondary flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>
              {localize('com_ui_tars_ops_timeline_total')}
              <span className="text-text-primary ml-2 font-semibold tabular-nums">
                {logs.length}
              </span>
            </span>
            <span>
              {localize('com_ui_tars_ops_timeline_latest')}
              <span className="text-text-primary ml-2 font-semibold tabular-nums">
                {logs.length > 0 ? formatDateTime(logs[0].created_at, locale) : '—'}
              </span>
            </span>
          </div>
          {verbs.length > 1 && (
            <Radio
              tone="accent"
              size="sm"
              wrap
              value={verb}
              onChange={setVerb}
              options={[
                {
                  value: 'all',
                  label: `${localize('com_ui_tars_audit_feedback_all')} ${logs.length}`,
                },
                ...verbs.map(({ action, count }) => {
                  const config = actionConfig(action);
                  return {
                    value: action,
                    label: `${config != null ? localize(config.labelKey) : action} ${count}`,
                  };
                }),
              ]}
            />
          )}
        </div>
      }
    >
      {query.isFetching && logs.length === 0 && (
        <div className="text-text-secondary flex items-center justify-center gap-2 py-10 text-sm">
          <Spinner className="size-4" />
          {localize('com_ui_loading')}
        </div>
      )}

      {!query.isFetching && shown.length === 0 && (
        <div className="text-text-secondary flex flex-col items-center gap-2 py-10 text-sm">
          <Inbox className="size-6" aria-hidden />
          {localize('com_ui_tars_ops_timeline_empty')}
        </div>
      )}

      <ol className="space-y-2">
        {shown.map((log, index) => {
          const day = dayLabel(log.created_at, locale);
          const startsDay = index === 0 || day !== dayLabel(shown[index - 1].created_at, locale);
          return (
            <Fragment key={log.id}>
              {startsDay && day !== '' && (
                <li
                  role="separator"
                  className="text-text-secondary flex items-center gap-3 pt-2 text-xs first:pt-0"
                >
                  <span className="bg-border-light h-px flex-1" aria-hidden="true" />
                  {day}
                  <span className="bg-border-light h-px flex-1" aria-hidden="true" />
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => setOpen(log)}
                  className="border-border-light hover:bg-surface-secondary focus-visible:ring-ring-primary flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="text-text-secondary w-11 shrink-0 pt-0.5 text-xs tabular-nums">
                    {clockTime(log.created_at, locale)}
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <ActionBadge action={log.action_type} />
                      {log.module ? (
                        <Chip tone="neutral">{moduleLabel(log.module, modules)}</Chip>
                      ) : null}
                    </span>
                    <span className="text-text-primary block text-sm break-words">
                      {log.description ?? '—'}
                    </span>
                  </span>
                  <ChevronRight
                    className="text-text-tertiary mt-1 size-4 shrink-0"
                    aria-hidden="true"
                  />
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </Sheet>
  );
}
