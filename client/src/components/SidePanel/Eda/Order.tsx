import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Lock } from 'lucide-react';
import { Button, useToastContext } from '@librechat/client';
import type {
  TTarsEdaJob,
  TTarsEdaRuleOrder,
  TTarsEdaGateReport,
  TTarsEdaOrderAdvice,
  TTarsEdaRuleCatalog,
} from 'librechat-data-provider';
import {
  sameOrder,
  FIXED_LAST,
  orderToSave,
  movableOrder,
  unplacedRules,
  nameOfOrderId,
} from './catalog';
import { useTarsEdaRuleMutation, useTarsEdaRuleQuery } from '~/data-provider';
import { ErrorCard, PanelContent } from '~/components/ui';
import { failureMessage, isJobFinished } from './shared';
import JobProgress from './JobProgress';
import { useLocalize } from '~/hooks';
import ListSkeleton from './Skeleton';
import useJob from './useJob';

interface JobStart {
  job: string | null;
  message?: string;
}

/** 辨識順序: the order the user's rules are tried in; the first that matches names the component. */
export default function Order({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [checkJob, setCheckJob] = useState<string | null>(null);
  const [adviceJob, setAdviceJob] = useState<string | null>(null);
  const {
    data: saved,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useTarsEdaRuleQuery<TTarsEdaRuleOrder>(ownerId, 'rule.order');
  const { data: catalog } = useTarsEdaRuleQuery<TTarsEdaRuleCatalog>(ownerId, 'rule.catalog');
  const { mutate, isLoading: busy } = useTarsEdaRuleMutation<JobStart>(ownerId);
  const check = useJob<TTarsEdaGateReport>(ownerId, 'gate.report', checkJob);
  const advice = useJob<TTarsEdaJob<TTarsEdaOrderAdvice>>(ownerId, 'job.result', adviceJob);

  const rules = useMemo(() => catalog?.items ?? [], [catalog]);
  const savedMovable = useMemo(() => movableOrder(saved?.order ?? []), [saved]);
  const order = draft ?? savedMovable;
  const dirty = !sameOrder(order, savedMovable);
  const unplaced = useMemo(() => unplacedRules(rules, order), [rules, order]);
  const suggestion = advice?.state === 'done' ? advice.result : null;

  const fail = (failure: unknown) =>
    showToast({
      message: failureMessage(failure, localize('com_ui_tars_eda_error_save')),
      status: 'error',
    });

  const move = (index: number, step: -1 | 1) => {
    const next = [...order];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    setDraft(next);
  };

  const save = (next: string[]) =>
    mutate(
      { command: 'rule.order_set', args: { order: orderToSave(next) } },
      {
        onSuccess: () => {
          setDraft(null);
          showToast({ message: localize('com_ui_tars_eda_order_saved'), status: 'success' });
        },
        onError: fail,
      },
    );

  const reset = () =>
    mutate(
      { command: 'rule.order_reset' },
      {
        onSuccess: () => {
          setDraft(null);
          setAdviceJob(null);
        },
        onError: fail,
      },
    );

  const start = (command: string, args: Record<string, unknown>, follow: (job: string) => void) =>
    mutate(
      { command, args },
      {
        onSuccess: (result) => {
          if (result?.job) {
            follow(result.job);
            return;
          }
          showToast({
            message: result?.message ?? localize('com_ui_tars_eda_job_not_started'),
            status: 'info',
          });
        },
        onError: fail,
      },
    );

  if (isError) {
    return (
      <div className="p-3">
        <ErrorCard
          message={
            <>
              <strong>{localize('com_ui_tars_eda_error_load_title')}</strong>
              <p>{localize('com_ui_tars_eda_error_load')}</p>
            </>
          }
          action={{
            label: localize('com_ui_retry'),
            disabled: isFetching,
            onClick: () => refetch(),
          }}
        />
      </div>
    );
  }

  return (
    <PanelContent isLoading={isLoading} skeleton={<ListSkeleton />} className="px-3 pb-3">
      <div className="space-y-3">
        <div>
          <p className="text-text-primary text-sm font-medium">
            {localize(
              saved?.is_default ? 'com_ui_tars_eda_order_default' : 'com_ui_tars_eda_order_custom',
            )}
            {dirty && (
              <span className="text-text-warning ml-2 text-xs">
                {localize('com_ui_tars_eda_order_unsaved')}
              </span>
            )}
          </p>
          {saved?.explain && <p className="text-text-secondary text-xs">{saved.explain}</p>}
        </div>

        <ol className="space-y-1" aria-label={localize('com_ui_tars_eda_order')}>
          {order.map((id, index) => (
            <li
              key={id}
              className="border-border-light bg-surface-secondary flex items-center gap-2 rounded-lg border px-2 py-1"
            >
              <span className="text-text-tertiary w-6 shrink-0 text-right text-xs">
                {index + 1}
              </span>
              <span className="text-text-primary min-w-0 flex-1 text-sm break-words">
                {nameOfOrderId(id, rules)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={index === 0 || busy}
                aria-label={localize('com_ui_tars_eda_order_move_up', {
                  name: nameOfOrderId(id, rules),
                })}
                onClick={() => move(index, -1)}
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={index === order.length - 1 || busy}
                aria-label={localize('com_ui_tars_eda_order_move_down', {
                  name: nameOfOrderId(id, rules),
                })}
                onClick={() => move(index, 1)}
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>

        {saved?.order.includes(FIXED_LAST) && (
          <p className="text-text-tertiary flex items-center gap-2 text-xs">
            <Lock className="size-3" aria-hidden="true" />
            {localize('com_ui_tars_eda_order_fixed_last', {
              name: nameOfOrderId(FIXED_LAST, rules),
            })}
          </p>
        )}

        {unplaced.length > 0 && (
          <div className="space-y-1">
            <p className="text-text-secondary text-xs">
              {localize('com_ui_tars_eda_order_unplaced')}
            </p>
            {unplaced.map((id) => (
              <div
                key={id}
                className="border-border-light flex items-center justify-between gap-2 rounded-lg border px-2 py-1"
              >
                <span className="text-text-primary min-w-0 text-sm break-words">
                  {nameOfOrderId(id, rules)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setDraft([id, ...order])}
                >
                  {localize('com_ui_tars_eda_order_place_first')}
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!dirty || busy} onClick={() => save(order)}>
            {localize('com_ui_save')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => setDraft(null)}
          >
            {localize('com_ui_tars_eda_order_discard')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              start('gate.run', { settings: { order: orderToSave(order) } }, setCheckJob)
            }
          >
            {localize('com_ui_tars_eda_order_check')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => start('rule.order_advice', {}, setAdviceJob)}
          >
            {localize('com_ui_tars_eda_order_advice')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy || saved?.is_default === true}
            onClick={reset}
          >
            {localize('com_ui_tars_eda_order_reset')}
          </Button>
        </div>

        <JobProgress job={check} />
        {check && isJobFinished(check.state) && (
          <section
            className="border-border-light rounded-lg border p-3"
            aria-label={localize('com_ui_tars_eda_order_check_result')}
          >
            <h3 className="text-text-primary text-sm font-medium">
              {localize('com_ui_tars_eda_order_check_result')}
            </h3>
            {check.verdict && <p className="text-text-primary mt-1 text-sm">{check.verdict}</p>}
            <p className="text-text-secondary mt-1 text-xs break-words whitespace-pre-wrap">
              {check.text ?? check.message ?? localize('com_ui_tars_eda_job_failed')}
            </p>
          </section>
        )}

        <JobProgress job={advice} />
        {advice && isJobFinished(advice.state) && (
          <section
            className="border-border-light rounded-lg border p-3"
            aria-label={localize('com_ui_tars_eda_order_advice_result')}
          >
            <h3 className="text-text-primary text-sm font-medium">
              {localize('com_ui_tars_eda_order_advice_result')}
            </h3>
            {!suggestion && (
              <p className="text-text-secondary mt-1 text-xs">
                {advice.message ?? localize('com_ui_tars_eda_job_failed')}
              </p>
            )}
            {suggestion?.same && (
              <p className="text-text-secondary mt-1 text-xs">
                {localize('com_ui_tars_eda_order_advice_same')}
              </p>
            )}
            {suggestion && !suggestion.same && (
              <>
                <ol className="text-text-primary mt-1 list-decimal space-y-1 pl-5 text-sm">
                  {movableOrder(suggestion.suggested_order).map((id) => (
                    <li key={id}>{nameOfOrderId(id, rules)}</li>
                  ))}
                </ol>
                <p className="text-text-secondary mt-1 text-xs">
                  {localize('com_ui_tars_eda_order_advice_changes', {
                    count: suggestion.would_change.length,
                    pages: suggestion.pages,
                  })}
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="mt-2"
                  disabled={busy}
                  onClick={() => save(movableOrder(suggestion.suggested_order))}
                >
                  {localize('com_ui_tars_eda_order_advice_apply')}
                </Button>
              </>
            )}
          </section>
        )}
      </div>
    </PanelContent>
  );
}
