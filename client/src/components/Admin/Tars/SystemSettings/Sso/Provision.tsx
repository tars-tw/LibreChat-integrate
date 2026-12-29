import { useMemo, useState } from 'react';
import { Ban, Users, UserPlus, UserCheck, TriangleAlert } from 'lucide-react';
import {
  Alert,
  Label,
  Button,
  Switch,
  Spinner,
  Checkbox,
  OGDialog,
  ChoiceCards,
  useToastContext,
  OGDialogTemplate,
} from '@librechat/client';
import type {
  TTarsSsoConfig,
  TTarsWhitelistGroup,
  TTarsProvisionResponse,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { GroupChange, ProvisionPlan, WhitelistRow } from './rows';
import type { GroupChanges } from './GroupList';
import type { TranslationKeys } from '~/hooks';
import { useProvisionTarsAdAccountsMutation } from '~/data-provider';
import { relayedError } from '../../Knowledge/helpers';
import { groupChoices, provisionPlan } from './rows';
import ProvisionResult from './Result';
import { useLocalize } from '~/hooks';
import GroupList from './GroupList';
import { cn } from '~/utils';

/**
 * `saved`: offered right after the whitelist gained people, who can be handled alone or
 * together with everyone already on it. `create`: accounts for the given rows. `groups`:
 * also takes them out of groups.
 */
export type ProvisionMode = 'saved' | 'create' | 'groups';

type Target = 'given' | 'all';

function PlanLine({
  icon: Icon,
  className,
  children,
}: {
  icon: LucideIcon;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <li className="text-text-primary flex items-start gap-3">
      <Icon className={cn('mt-0.5 size-4 shrink-0', className)} aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

/** What pressing the button will do, by headcount, so nobody is created or skipped by surprise. */
function PlanSummary({
  plan,
  createLabel,
}: {
  plan: ProvisionPlan;
  /** What happens to those without an account, which depends on the groups picked. */
  createLabel: TranslationKeys;
}) {
  const localize = useLocalize();

  return (
    <ul
      className="bg-surface-secondary space-y-2.5 rounded-xl px-4 py-3 text-sm"
      aria-live="polite"
    >
      {plan.create > 0 && (
        <PlanLine icon={UserPlus} className="text-status-warning">
          {localize(createLabel, { count: plan.create })}
        </PlanLine>
      )}
      {plan.existing > 0 && (
        <PlanLine icon={UserCheck} className="text-status-success">
          {localize('com_ui_tars_sso_provision_plan_existing', { count: plan.existing })}
        </PlanLine>
      )}
      {plan.inactive > 0 && (
        <PlanLine icon={Ban} className="text-status-neutral">
          {localize('com_ui_tars_sso_provision_plan_inactive', { count: plan.inactive })}
        </PlanLine>
      )}
      {plan.skip > 0 && (
        <PlanLine icon={TriangleAlert} className="text-accent-primary">
          {localize('com_ui_tars_sso_provision_plan_skip', { count: plan.skip })}
        </PlanLine>
      )}
    </ul>
  );
}

/** Creates the TARS accounts of whitelisted people and puts them in, or takes them out of, groups. */
export default function ProvisionModal({
  config,
  mode,
  rows,
  allRows,
  groups,
  onDone,
  onOpenChange,
}: {
  config: TTarsSsoConfig;
  mode: ProvisionMode;
  rows: WhitelistRow[];
  /** The whole whitelist, which `saved` offers as the wider choice. */
  allRows: WhitelistRow[];
  /** The groups people can be put in by hand. */
  groups: TTarsWhitelistGroup[];
  /** Called with the usernames handled, once pwc_tars has answered. */
  onDone: (usernames: string[]) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [target, setTarget] = useState<Target>('given');
  const [changes, setChanges] = useState<GroupChanges>({});
  const [createMissing, setCreateMissing] = useState(true);
  const [adminConfirmed, setAdminConfirmed] = useState(false);
  const [result, setResult] = useState<TTarsProvisionResponse | null>(null);

  const mutation = useProvisionTarsAdAccountsMutation({
    onSuccess: (response, { data }) => {
      setResult(response);
      onDone(data.usernames);
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const targetRows = target === 'all' ? allRows : rows;
  const plan = useMemo(() => provisionPlan(targetRows), [targetRows]);
  const managing = mode === 'groups';
  const idsOf = (change: GroupChange) =>
    Object.keys(changes).filter((id) => changes[id] === change);
  const addIds = idsOf('add');
  const removeIds = idsOf('remove');
  /** Taking people out of groups is no reason to create their accounts. */
  const creates = !managing || (createMissing && addIds.length > 0);

  /** Creating accounts only ever adds to groups, so who is in them already does not matter. */
  const choices = useMemo(
    () => groupChoices(groups, managing ? targetRows : []),
    [groups, managing, targetRows],
  );
  const total = managing
    ? plan.existing + plan.unknown + (createMissing ? plan.create : 0)
    : targetRows.length;
  const adminNames = choices
    .filter((group) => group.admin && addIds.includes(group.id))
    .map((group) => group.name);

  const createLabel = (): TranslationKeys => {
    if (creates) {
      return 'com_ui_tars_sso_provision_plan_create';
    }
    return createMissing
      ? 'com_ui_tars_sso_provision_plan_create_on_add'
      : 'com_ui_tars_sso_provision_plan_not_created';
  };
  /** The title and the button already say it all when everyone is handled the same way. */
  const planIsPlain =
    plan.skip + plan.inactive === 0 && (managing ? plan.create === 0 : plan.existing === 0);
  const showsPlan = plan.unknown === 0 && !planIsPlain;

  const creatable = creates ? plan.create + plan.unknown : 0;
  const changesGroups = addIds.length > 0 || removeIds.length > 0;
  const hasWork = creatable > 0 || (changesGroups && plan.existing + plan.unknown > 0);
  const canSubmit = hasWork && (adminNames.length === 0 || adminConfirmed) && !mutation.isLoading;

  const close = (open: boolean) => {
    if (!mutation.isLoading) {
      onOpenChange(open);
    }
  };

  const submit = () =>
    mutation.mutate({
      id: config.id,
      data: {
        usernames: targetRows.map((row) => row.username),
        add_group_ids: addIds,
        remove_group_ids: removeIds,
        create_missing: creates,
      },
    });

  if (result) {
    return <ProvisionResult result={result} onOpenChange={onOpenChange} />;
  }

  const submitLabel = () => {
    if (managing) {
      return localize('com_ui_tars_sso_provision_submit_apply');
    }
    if (plan.unknown > 0) {
      return localize('com_ui_tars_sso_provision_create');
    }
    if (plan.create === 0) {
      return localize('com_ui_tars_sso_provision_submit_join');
    }
    return localize(
      addIds.length > 0
        ? 'com_ui_tars_sso_provision_submit_create_join'
        : 'com_ui_tars_sso_provision_submit_create',
      { count: plan.create },
    );
  };

  const who =
    rows.length === 1
      ? rows[0].displayName || rows[0].username
      : localize('com_ui_tars_sso_tree_group_members', { count: rows.length });
  const title = {
    saved: localize('com_ui_tars_sso_provision_saved_title'),
    create: `${localize('com_ui_tars_sso_provision_create_title')} — ${who}`,
    groups: `${localize('com_ui_tars_sso_provision_manage')} — ${who}`,
  }[mode];

  return (
    <OGDialog open={true} onOpenChange={close}>
      <OGDialogTemplate
        title={title}
        showCloseButton={true}
        showCancelButton={mode !== 'saved'}
        cancelDisabled={mutation.isLoading}
        size="roomy"
        onOpenAutoFocus={(event) => {
          /* The first control is the help button, which opens over the groups when focused. */
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="space-y-6">
            {mode === 'saved' && allRows.length > rows.length && (
              <ChoiceCards
                aria-label={localize('com_ui_tars_sso_provision_target')}
                value={target}
                onChange={(value) => setTarget(value as Target)}
                disabled={mutation.isLoading}
                options={[
                  {
                    value: 'given',
                    icon: <UserPlus className="size-4" />,
                    label: localize('com_ui_tars_sso_provision_target_added', {
                      count: rows.length,
                    }),
                  },
                  {
                    value: 'all',
                    icon: <Users className="size-4" />,
                    label: localize('com_ui_tars_sso_provision_target_all', {
                      count: allRows.length,
                    }),
                  },
                ]}
              />
            )}

            {showsPlan && <PlanSummary plan={plan} createLabel={createLabel()} />}

            <GroupList
              title={localize(
                managing ? 'com_ui_tars_users_group' : 'com_ui_tars_sso_provision_add_optional',
              )}
              hint={localize(
                managing
                  ? 'com_ui_tars_sso_provision_hint_manage'
                  : 'com_ui_tars_sso_provision_hint_add',
              )}
              choices={choices}
              total={total}
              changes={changes}
              disabled={mutation.isLoading}
              onChange={(id, change) => {
                setChanges((prev) => ({ ...prev, [id]: change }));
                setAdminConfirmed(false);
              }}
            />

            {managing && addIds.length > 0 && plan.create > 0 && plan.existing > 0 && (
              <div className="flex items-center gap-3">
                <Switch
                  id="tars-provision-create"
                  aria-labelledby="tars-provision-create-label"
                  checked={createMissing}
                  onCheckedChange={setCreateMissing}
                  disabled={mutation.isLoading}
                />
                <Label id="tars-provision-create-label" htmlFor="tars-provision-create">
                  {localize('com_ui_tars_sso_provision_create_missing', { count: plan.create })}
                </Label>
              </div>
            )}

            {adminNames.length > 0 && (
              <Alert variant="error">
                <p>
                  {localize('com_ui_tars_sso_provision_admin_warning', {
                    names: adminNames.join(', '),
                  })}
                </p>
                <label className="text-text-primary mt-2 flex cursor-pointer items-center gap-2 font-medium">
                  <Checkbox
                    checked={adminConfirmed}
                    onCheckedChange={(checked) => setAdminConfirmed(checked === true)}
                    disabled={mutation.isLoading}
                    aria-label={localize('com_ui_tars_sso_provision_admin_confirm')}
                  />
                  {localize('com_ui_tars_sso_provision_admin_confirm')}
                </label>
              </Alert>
            )}
          </div>
        }
        buttons={
          <>
            {mode === 'saved' && (
              <Button variant="outline" onClick={() => close(false)} disabled={mutation.isLoading}>
                {localize('com_ui_tars_sso_provision_later')}
              </Button>
            )}
            <Button variant="submit" onClick={submit} disabled={!canSubmit}>
              {mutation.isLoading && <Spinner className="icon-sm mr-1" />}
              {submitLabel()}
            </Button>
          </>
        }
      />
    </OGDialog>
  );
}
