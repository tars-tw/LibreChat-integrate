import { useId, useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Switch,
  Dropdown,
  EmptyState,
  FilterInput,
  useToastContext,
} from '@librechat/client';
import type { TTarsEdaRule, TTarsEdaRuleCatalog } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useTarsEdaRuleMutation, useTarsEdaRuleQuery } from '~/data-provider';
import { groupRules, matchesRule, ruleName } from './catalog';
import { ErrorCard, PanelContent } from '~/components/ui';
import { failureMessage } from './shared';
import { useLocalize } from '~/hooks';
import ListSkeleton from './Skeleton';

const SOURCE_KEYS: Record<TTarsEdaRule['source'], TranslationKeys> = {
  builtin: 'com_ui_tars_eda_rule_source_builtin',
  marker: 'com_ui_tars_eda_rule_source_marker',
  library: 'com_ui_tars_eda_rule_source_library',
};

function RuleRow({
  rule,
  busy,
  onCall,
}: {
  rule: TTarsEdaRule;
  busy: boolean;
  onCall: (command: string, args: Record<string, unknown>) => void;
}) {
  const localize = useLocalize();
  const labelId = useId();
  const versions = rule.versions ?? [];

  return (
    <div className="border-border-light bg-surface-secondary rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p id={labelId} className="text-text-primary text-sm font-medium break-words">
            {ruleName(rule)}
          </p>
          <p className="text-text-tertiary text-xs">
            {[localize(SOURCE_KEYS[rule.source]), rule.cellname, rule.created_by_name]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Switch
          aria-labelledby={labelId}
          checked={rule.enabled}
          disabled={busy}
          onCheckedChange={(checked) =>
            onCall(checked ? 'rule.enable' : 'rule.disable', { rule: rule.rule })
          }
        />
      </div>
      {rule.description && (
        <p className="text-text-secondary mt-1 text-xs break-words">{rule.description}</p>
      )}
      {rule.example_link && (
        <img
          src={rule.example_link}
          alt={localize('com_ui_tars_eda_rule_example', { name: ruleName(rule) })}
          loading="lazy"
          className="border-border-light mt-2 max-h-32 rounded border"
        />
      )}
      {rule.enabled && versions.length > 1 && (
        <Dropdown
          value={String(rule.enabled_version ?? rule.latest_version ?? '')}
          onChange={(version) =>
            onCall('rule.enable', { rule: rule.rule, version: Number(version) })
          }
          options={versions.map((entry) => ({
            value: String(entry.version),
            label: entry.note ? `v${entry.version} · ${entry.note}` : `v${entry.version}`,
          }))}
          disabled={busy}
          className="mt-2 w-full"
          triggerClassName="w-full"
          sameWidth
          ariaLabel={localize('com_ui_tars_eda_rule_version')}
        />
      )}
      {rule.update_available && (
        <p className="text-text-warning mt-1 text-xs">
          {localize('com_ui_tars_eda_rule_update_available')}
        </p>
      )}
    </div>
  );
}

/** 我的轉換規則: which recognition rules run for this user's conversions. */
export default function Rules({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [search, setSearch] = useState('');
  const {
    data: catalog,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useTarsEdaRuleQuery<TTarsEdaRuleCatalog>(ownerId, 'rule.catalog');
  const { mutate, isLoading: busy } = useTarsEdaRuleMutation<{ effect?: string }>(ownerId);

  const groups = useMemo(
    () =>
      groupRules(
        (catalog?.items ?? []).filter((rule) => matchesRule(rule, search)),
        catalog?.labels ?? {},
      ),
    [catalog, search],
  );

  const call = (command: string, args: Record<string, unknown> = {}) =>
    mutate(
      { command, args },
      {
        onSuccess: (result) => {
          if (result?.effect) {
            showToast({ message: result.effect, status: 'info' });
          }
        },
        onError: (failure) =>
          showToast({
            message: failureMessage(failure, localize('com_ui_tars_eda_error_save')),
            status: 'error',
          }),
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
    <>
      <div className="shrink-0 space-y-2 px-3 pb-2">
        <FilterInput
          inputId="tars-eda-rule-search"
          label={localize('com_ui_tars_eda_rule_search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full"
          disabled={busy}
          onClick={() => call('rule.enable_all')}
        >
          {localize('com_ui_tars_eda_rule_enable_all')}
        </Button>
      </div>
      <PanelContent
        isLoading={isLoading}
        skeleton={<ListSkeleton />}
        isEmpty={groups.length === 0}
        empty={
          <EmptyState icon={SlidersHorizontal} title={localize('com_ui_tars_eda_rule_none')} />
        }
        className="px-3 pb-3"
      >
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.style} aria-label={group.label}>
              <div className="flex items-center justify-between gap-2 pb-1">
                <h3 className="text-text-primary min-w-0 text-sm font-medium break-words">
                  {group.label || localize('com_ui_tars_eda_rule_uncategorised')}
                </h3>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-text-tertiary text-xs">
                    {localize('com_ui_tars_eda_rule_count', {
                      enabled: group.enabled,
                      total: group.total,
                    })}
                  </span>
                  {group.style && !search.trim() && (
                    <Switch
                      aria-label={localize('com_ui_tars_eda_rule_group_switch', {
                        name: group.label,
                      })}
                      checked={group.enabled === group.total}
                      disabled={busy}
                      onCheckedChange={(checked) =>
                        call(checked ? 'rule.enable_category' : 'rule.disable_category', {
                          style: group.style,
                        })
                      }
                    />
                  )}
                </span>
              </div>
              {group.kinds.map((kind) => (
                <div key={kind.kind} className="space-y-2 pb-2">
                  {kind.label && (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-text-secondary min-w-0 text-xs break-words">
                        {kind.label}
                      </p>
                      {group.style && kind.kind && !search.trim() && kind.rules.length > 1 && (
                        <Switch
                          aria-label={localize('com_ui_tars_eda_rule_group_switch', {
                            name: kind.label,
                          })}
                          checked={kind.rules.every((rule) => rule.enabled)}
                          disabled={busy}
                          onCheckedChange={(checked) =>
                            call(checked ? 'rule.enable_category' : 'rule.disable_category', {
                              style: group.style,
                              kind: kind.kind,
                            })
                          }
                        />
                      )}
                    </div>
                  )}
                  {kind.rules.map((rule) => (
                    <RuleRow key={rule.rule} rule={rule} busy={busy} onCall={call} />
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
      </PanelContent>
    </>
  );
}
