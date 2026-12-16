import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Alert,
  Button,
  FilterInput,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsDatasetDatabase } from 'librechat-data-provider';
import type { TableEntry } from './DatabaseTablePicker';
import { useBindTarsDatabaseMutation, useTarsDatabaseTablesQuery } from '~/data-provider';
import { databaseIcon, filterDatabases } from '../../Databases/helpers';
import DatabaseTablePicker from './DatabaseTablePicker';
import { databaseTarget } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Lists this long or shorter are read at a glance, so they get no search box. */
const SEARCH_THRESHOLD = 6;

type BindStep = 'connection' | 'tables';

const EMPTY_TABLES: string[] = [];

function BindSteps({ step }: { step: BindStep }) {
  const localize = useLocalize();
  const steps: { key: BindStep; label: string }[] = [
    { key: 'connection', label: localize('com_ui_tars_kb_ds_bind_step_connection') },
    { key: 'tables', label: localize('com_ui_tars_kb_ds_bind_step_tables') },
  ];
  const current = steps.findIndex((item) => item.key === step);

  return (
    <ol className="flex items-center gap-2 text-sm">
      {steps.map((item, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={item.key}
            aria-current={active ? 'step' : undefined}
            className="flex min-w-0 items-center gap-2"
          >
            {index > 0 && <span className="bg-border-medium h-px w-8 shrink-0" aria-hidden />}
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                active && 'bg-surface-submit text-text-on-status',
                done && 'bg-surface-tertiary text-text-primary',
                !active && !done && 'border-border-medium text-text-tertiary border',
              )}
              aria-hidden
            >
              {done ? <Check className="size-3.5" /> : index + 1}
            </span>
            <span
              className={cn(
                'truncate',
                active ? 'text-text-primary font-medium' : 'text-text-secondary',
              )}
            >
              {item.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ConnectionSummary({ database }: { database: TTarsDatasetDatabase }) {
  const Icon = databaseIcon(database.db_type);
  const target = databaseTarget(database);
  return (
    <div className="bg-surface-secondary flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5">
      <span
        className="bg-surface-tertiary text-text-primary flex size-8 shrink-0 items-center justify-center rounded-md"
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="text-text-primary block truncate text-sm font-medium"
          title={database.name}
        >
          {database.name}
        </span>
        <span className="text-text-secondary block truncate text-xs" title={target}>
          {target}
        </span>
      </span>
    </div>
  );
}

/** Every connection as a row with its type, host and database, so two with similar names can be told apart. */
function ConnectionList({
  databases,
  value,
  onChange,
}: {
  databases: TTarsDatasetDatabase[];
  value: string;
  onChange: (value: string) => void;
}) {
  const localize = useLocalize();
  const id = useId();
  const [search, setSearch] = useState('');
  const visible = useMemo(() => filterDatabases(databases, search, ''), [databases, search]);

  return (
    <div className="space-y-2">
      {databases.length > SEARCH_THRESHOLD && (
        <FilterInput
          inputId={`${id}-search`}
          label={localize('com_ui_tars_kb_ds_connection_search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          surface="dialog"
        />
      )}

      <div
        role="radiogroup"
        aria-label={localize('com_ui_tars_kb_ds_connection')}
        className="border-border-light divide-border-light max-h-80 divide-y overflow-y-auto rounded-lg border"
      >
        {visible.length === 0 && (
          <p className="text-text-secondary px-3 py-6 text-center text-sm">
            {localize('com_ui_tars_kb_ds_connection_no_match')}
          </p>
        )}
        {visible.map((database) => {
          const Icon = databaseIcon(database.db_type);
          const target = databaseTarget(database);
          const checked = database.id === value;
          return (
            <label
              key={database.id}
              className={cn(
                'hover:bg-surface-hover flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-150 motion-reduce:transition-none',
                'has-[:focus-visible]:ring-focus-control has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset',
                checked && 'bg-surface-secondary',
              )}
            >
              <input
                type="radio"
                name={id}
                value={database.id}
                checked={checked}
                onChange={() => onChange(database.id)}
                className="sr-only"
              />
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-md',
                  checked
                    ? 'bg-surface-tertiary text-text-primary'
                    : 'bg-surface-secondary text-text-secondary',
                )}
                aria-hidden
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className="text-text-primary block truncate text-sm font-medium"
                  title={database.name}
                >
                  {database.name}
                </span>
                <span className="text-text-secondary block truncate text-xs" title={target}>
                  {target}
                </span>
              </span>
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-full border',
                  checked ? 'border-text-primary' : 'border-border-heavy',
                )}
                aria-hidden
              >
                {checked && <span className="bg-text-primary size-2 rounded-full" />}
              </span>
            </label>
          );
        })}
      </div>

      <p className="text-text-secondary text-xs">{localize('com_ui_tars_kb_ds_connect_hint')}</p>
    </div>
  );
}

/**
 * Binds a database's tables to a knowledge base, in two steps: pick the connection, then its
 * tables.
 *
 * Listing the tables opens a real connection, so it waits for 下一步 rather than happening as
 * soon as a connection is picked. pwc_tars treats a re-bind with a different list as an
 * adjustment, so the same dialog serves both cases; adjusting starts on the tables.
 */
export default function DatabaseBindDialog({
  knowledgeBaseId,
  database,
  bindable,
  onClose,
}: {
  knowledgeBaseId: string;
  /** `null` opens the picker for a connection not yet bound. */
  database: TTarsDatasetDatabase | null;
  bindable: TTarsDatasetDatabase[];
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const isAdjusting = database != null;
  const panelRef = useRef<HTMLDivElement>(null);

  const [step, setStep] = useState<BindStep>(isAdjusting ? 'tables' : 'connection');
  /** A lone connection is the only possible answer, so it starts picked. */
  const [chosenId, setChosenId] = useState(
    database?.id ?? (bindable.length === 1 ? bindable[0].id : ''),
  );
  const [inspectId, setInspectId] = useState<string | null>(database?.id ?? null);
  const [selected, setSelected] = useState<string[]>([]);
  /** The connection whose bound tables seeded `selected`, so returning to it keeps the picks. */
  const [seededFor, setSeededFor] = useState<string | null>(null);

  const tablesQuery = useTarsDatabaseTablesQuery(knowledgeBaseId, inspectId);
  const isConnecting = tablesQuery.isFetching;

  useEffect(() => {
    if (tablesQuery.data == null || isConnecting || inspectId == null || seededFor === inspectId) {
      return;
    }
    setSelected(tablesQuery.data.bound);
    setSeededFor(inspectId);
  }, [tablesQuery.data, isConnecting, inspectId, seededFor]);

  const stepMounted = useRef(false);
  useEffect(() => {
    if (!stepMounted.current) {
      stepMounted.current = true;
      return;
    }
    panelRef.current?.focus();
  }, [step]);

  /** Already bound tables come first, so adjusting shows what is in use without scrolling. */
  const entries = useMemo<TableEntry[]>(() => {
    const data = tablesQuery.data;
    if (data == null) {
      return [];
    }
    const bound = new Set(data.bound);
    return [
      ...data.tables.map((name) => ({ name, isView: false })),
      ...data.views.map((name) => ({ name, isView: true })),
    ].sort((a, b) => Number(bound.has(b.name)) - Number(bound.has(a.name)));
  }, [tablesQuery.data]);

  const chosen = useMemo(
    () => database ?? bindable.find((row) => row.id === chosenId) ?? null,
    [database, bindable, chosenId],
  );

  const bindMutation = useBindTarsDatabaseMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_ds_bound'), status: 'success' });
      onClose();
    },
    onError: () =>
      showToast({ message: localize('com_ui_tars_kb_ds_bind_failed'), status: 'error' }),
  });

  const goToTables = () => {
    setInspectId(chosenId);
    setStep('tables');
  };

  const tablesPanel = () => {
    if (isConnecting) {
      return (
        <div className="border-border-light text-text-secondary flex min-h-48 flex-1 items-center justify-center gap-2 rounded-lg border text-sm">
          <Spinner className="size-4" />
          {localize('com_ui_tars_kb_ds_connecting')}
        </div>
      );
    }

    if (tablesQuery.isError) {
      return (
        <Alert variant="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0">{localize('com_ui_tars_kb_ds_connect_failed')}</span>
            <Button variant="outline" size="sm" onClick={() => tablesQuery.refetch()}>
              {localize('com_ui_retry')}
            </Button>
          </div>
        </Alert>
      );
    }

    return (
      <DatabaseTablePicker
        entries={entries}
        bound={tablesQuery.data?.bound ?? EMPTY_TABLES}
        selected={selected}
        onChange={setSelected}
      />
    );
  };

  const onTables = step === 'tables';
  const canBind =
    onTables && chosenId !== '' && selected.length > 0 && !isConnecting && !bindMutation.isLoading;

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !bindMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize(
          isAdjusting ? 'com_ui_tars_kb_ds_adjust_tables' : 'com_ui_tars_kb_ds_bind_database',
        )}
        className={cn('w-11/12', onTables ? 'md:max-w-5xl' : 'md:max-w-2xl')}
        showCloseButton={true}
        mainClassName="min-w-0"
        main={
          /* The tables step keeps one height that fits the dialog's 90vh, so only its two lists
             scroll and the dialog itself never adds a scrollbar around them. */
          <div
            className={cn(
              'min-w-0 p-1',
              onTables
                ? 'flex h-[min(40rem,calc(90vh-13rem))] min-h-80 flex-col gap-4'
                : 'max-h-[70vh] space-y-4 overflow-y-auto',
            )}
          >
            {!isAdjusting && <BindSteps step={step} />}
            <div
              ref={panelRef}
              tabIndex={-1}
              aria-label={localize(
                onTables
                  ? 'com_ui_tars_kb_ds_bind_step_tables'
                  : 'com_ui_tars_kb_ds_bind_step_connection',
              )}
              className={cn(
                'outline-hidden',
                onTables ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-3',
              )}
            >
              {onTables ? (
                <>
                  {chosen != null && <ConnectionSummary database={chosen} />}
                  {tablesPanel()}
                </>
              ) : (
                <ConnectionList databases={bindable} value={chosenId} onChange={setChosenId} />
              )}
            </div>
          </div>
        }
        leftButtons={
          onTables && !isAdjusting ? (
            <Button
              variant="ghost"
              onClick={() => setStep('connection')}
              disabled={bindMutation.isLoading}
            >
              <ChevronLeft className="size-4" aria-hidden />
              {localize('com_ui_tars_kb_ds_bind_back')}
            </Button>
          ) : undefined
        }
        buttons={
          onTables ? (
            <Button
              variant="submit"
              disabled={!canBind}
              onClick={() => bindMutation.mutate({ databaseId: chosenId, tables: selected })}
            >
              {bindMutation.isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
            </Button>
          ) : (
            <Button variant="submit" disabled={chosenId === ''} onClick={goToTables}>
              {localize('com_ui_tars_kb_ds_bind_next')}
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          )
        }
      />
    </OGDialog>
  );
}
