import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  Pencil,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import {
  Button,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Switch,
  useToastContext,
} from '@librechat/client';
import type { TTarsDatabaseType, TTarsDatasetDatabase } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ConnectionField, DatabaseForm } from './helpers';
import type { TestResult, TestState } from './TestPanel';
import type { TranslationKeys } from '~/hooks';
import {
  useCreateTarsDatabaseMutation,
  useUpdateTarsDatabaseMutation,
  useUploadTarsSqliteDatabaseMutation,
  useTestTarsDatabaseConnectionMutation,
} from '~/data-provider';
import {
  NAME_MAX,
  NAME_MIN,
  nameInvalid,
  defaultPort,
  databaseIcon,
  toDatabaseForm,
  emptyDatabaseForm,
  missingConnectionFields,
} from './helpers';
import { errorMessage, hiddenGrantCount } from '../Sources/helpers';
import ConnectionForm from './ConnectionForm';
import KnowledgeBaseAccess from './Access';
import { useLocalize } from '~/hooks';
import Steps from '../Sources/Steps';
import TestPanel from './TestPanel';
import { cn } from '~/utils';

type FormStep = 'connection' | 'details';

const FIELD_LABELS: Record<Exclude<ConnectionField, 'databaseName'>, TranslationKeys> = {
  file: 'com_ui_tars_db_sqlite_file',
  host: 'com_ui_tars_db_host',
  port: 'com_ui_tars_db_port',
  username: 'com_ui_tars_db_username',
  password: 'com_ui_tars_db_password',
};

/** The fields a test reads, so a result can tell when it no longer describes the form. */
const connectionKeyOf = (form: DatabaseForm): string =>
  JSON.stringify([
    form.dbType,
    form.host.trim(),
    form.port.trim(),
    form.databaseName.trim(),
    form.oracleConnectionType,
    form.username.trim(),
    form.password,
  ]);

const databaseNameKey = (form: DatabaseForm): TranslationKeys => {
  if (form.dbType !== 'Oracle') {
    return 'com_ui_tars_db_database';
  }
  return form.oracleConnectionType === 'sid' ? 'com_ui_tars_db_sid' : 'com_ui_tars_db_service_name';
};

/** Where the connection points, in one line: the file for SQLite, host:port · database otherwise. */
const connectionTarget = (form: DatabaseForm, fileName: string | undefined): string => {
  if (form.dbType === 'SQLite') {
    return fileName ?? (form.databaseName || '—');
  }
  const host = [form.host.trim(), form.port.trim()].filter(Boolean).join(':');
  return [host, form.databaseName.trim()].filter(Boolean).join(' · ') || '—';
};

/** What the step-2 summary says about the test, with the icon and tone that go with it. */
const testSummaryOf = (
  state: TestState,
  stale: boolean,
): { key: TranslationKeys; icon: LucideIcon; tone: string } => {
  if (state === 'testing') {
    return { key: 'com_ui_tars_db_testing', icon: CheckCircle2, tone: 'text-text-secondary' };
  }
  if (stale && (state === 'success' || state === 'failed')) {
    return { key: 'com_ui_tars_db_test_stale', icon: TriangleAlert, tone: 'text-status-warning' };
  }
  if (state === 'success') {
    return { key: 'com_ui_tars_db_test_success', icon: CheckCircle2, tone: 'text-status-success' };
  }
  if (state === 'failed') {
    return { key: 'com_ui_tars_db_test_failed_summary', icon: XCircle, tone: 'text-status-error' };
  }
  if (state === 'unavailable') {
    return {
      key: 'com_ui_tars_db_test_sqlite_later',
      icon: FileCode2,
      tone: 'text-text-secondary',
    };
  }
  return { key: 'com_ui_tars_db_test_not_run', icon: TriangleAlert, tone: 'text-status-warning' };
};

function ConnectionSummary({
  form,
  fileName,
  testState,
  stale,
  result,
  onEdit,
}: {
  form: DatabaseForm;
  fileName: string | undefined;
  testState: TestState;
  stale: boolean;
  result: TestResult | undefined;
  onEdit: () => void;
}) {
  const localize = useLocalize();
  const Icon = databaseIcon(form.dbType);
  const target = connectionTarget(form, fileName);
  const summary = testSummaryOf(testState, stale);
  const StatusIcon = summary.icon;

  return (
    <section className="bg-surface-secondary space-y-2.5 rounded-lg p-3">
      <div className="flex items-center gap-3">
        <span
          className="bg-surface-tertiary text-text-primary flex size-9 shrink-0 items-center justify-center rounded-md"
          aria-hidden
        >
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-text-primary block text-sm font-medium">{form.dbType}</span>
          <span className="text-text-secondary block truncate text-xs" title={target}>
            {target}
          </span>
        </span>
        <Button variant="ghost" size="sm" onClick={onEdit}>
          <Pencil className="size-3.5" aria-hidden />
          {localize('com_ui_tars_db_edit_connection')}
        </Button>
      </div>
      <p className={cn('flex items-start gap-2 text-xs', summary.tone)}>
        {testState === 'testing' ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <StatusIcon className="size-4 shrink-0" aria-hidden />
        )}
        <span className="min-w-0">
          {localize(summary.key, {
            0: String(result?.tables.length ?? 0),
            1: String(result?.views.length ?? 0),
          })}
        </span>
      </p>
    </section>
  );
}

/**
 * Create or edit an application-database connection, in two steps.
 *
 * 1. 連線設定 — the kind and how to reach it, with the connection test beside the fields, so a
 *    failure is read next to what caused it and a success lists the tables it found.
 * 2. 名稱與授權 — what to call it and which knowledge bases may use it. The grant is half of
 *    this step and always open, where it used to sit below the fold of one long form.
 *
 * Testing is recommended, not required: pwc_tars saves an untested connection, and a new SQLite
 * file only exists once it is uploaded. Once the connection fields are complete, either step
 * can be reached from the indicator, and an existing connection can be saved from both.
 */
export default function DatabaseModal({
  database,
  knowledgeBases,
  onClose,
}: {
  /** `null` opens the create form. */
  database: TTarsDatasetDatabase | null;
  knowledgeBases: { id: string; name: string }[];
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const isEdit = database != null;
  const panelRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<FormStep>('connection');
  const [form, setForm] = useState<DatabaseForm>(
    database != null ? toDatabaseForm(database) : emptyDatabaseForm,
  );
  const [file, setFile] = useState<File | null>(null);
  /** The connection fields the last test ran with. */
  const [testedKey, setTestedKey] = useState<string | null>(null);

  const onSaved = () => {
    showToast({ message: localize('com_ui_tars_db_saved'), status: 'success' });
    onClose();
  };
  const onSaveFailed = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_db_save_failed'),
      status: 'error',
    });

  const createMutation = useCreateTarsDatabaseMutation({
    onSuccess: onSaved,
    onError: onSaveFailed,
  });
  const uploadMutation = useUploadTarsSqliteDatabaseMutation({
    onSuccess: onSaved,
    onError: onSaveFailed,
  });
  const updateMutation = useUpdateTarsDatabaseMutation({
    onSuccess: onSaved,
    onError: onSaveFailed,
  });
  const testMutation = useTestTarsDatabaseConnectionMutation();

  const stepMounted = useRef(false);
  useEffect(() => {
    if (!stepMounted.current) {
      stepMounted.current = true;
      return;
    }
    if (step === 'details' && nameRef.current?.value === '') {
      nameRef.current.focus();
      return;
    }
    panelRef.current?.focus();
  }, [step]);

  const set = <K extends keyof DatabaseForm>(key: K, value: DatabaseForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** Switching kind re-applies that kind's default port, as pwc_tars' form does. */
  const selectType = (dbType: TTarsDatabaseType) => {
    testMutation.reset();
    setTestedKey(null);
    setForm((prev) => ({ ...prev, dbType, port: defaultPort(dbType) }));
  };

  const fileBacked = form.dbType === 'SQLite';
  const missing = missingConnectionFields(form, isEdit, file != null);
  const connectionReady = missing.length === 0;
  const invalidName = nameInvalid(form.name);
  const isSaving = createMutation.isLoading || uploadMutation.isLoading || updateMutation.isLoading;
  const canSave = connectionReady && !invalidName && !isSaving;
  const connectionKey = connectionKeyOf(form);
  const stale = testedKey != null && testedKey !== connectionKey;
  const result = testMutation.data;

  const testState = ((): TestState => {
    if (testMutation.isLoading) {
      return 'testing';
    }
    if (testMutation.isSuccess && result != null) {
      return 'success';
    }
    if (testMutation.isError) {
      return 'failed';
    }
    /** A new SQLite row has no file on the pwc_tars side yet, so nothing to open. */
    if (fileBacked && !isEdit) {
      return 'unavailable';
    }
    return connectionReady ? 'ready' : 'missing';
  })();

  const inputPayload = () => ({
    name: form.name.trim(),
    description: form.description,
    dbType: form.dbType,
    host: form.host.trim(),
    port: form.port.trim() === '' ? undefined : Number(form.port),
    databaseName: form.databaseName.trim(),
    ...(form.dbType === 'Oracle' ? { oracleConnectionType: form.oracleConnectionType } : {}),
    username: form.username.trim(),
    password: form.password,
    enabled: form.enabled,
    allowedKmIds: form.allowedKmIds,
  });

  const test = () => {
    if (!connectionReady || (fileBacked && !isEdit)) {
      return;
    }
    setTestedKey(connectionKey);
    testMutation.mutate({ ...inputPayload(), databaseId: database?.id });
  };

  const submit = () => {
    if (!canSave) {
      return;
    }
    if (isEdit) {
      updateMutation.mutate({ id: database.id, data: inputPayload() });
      return;
    }
    if (!fileBacked) {
      createMutation.mutate(inputPayload());
      return;
    }

    const data = new FormData();
    data.append('name', form.name.trim());
    data.append('description', form.description);
    data.append('allowedKmIds', JSON.stringify(form.allowedKmIds));
    if (file != null) {
      data.append('file', file);
    }
    uploadMutation.mutate(data);
  };

  const missingLabels = missing.map((field) =>
    localize(field === 'databaseName' ? databaseNameKey(form) : FIELD_LABELS[field]),
  );

  const onDetails = step === 'details';
  const steps = [
    { key: 'connection' as const, label: localize('com_ui_tars_db_section_connection') },
    { key: 'details' as const, label: localize('com_ui_tars_db_step_details') },
  ];

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <OGDialogTemplate
        title={localize(isEdit ? 'com_ui_tars_db_edit' : 'com_ui_tars_db_new')}
        showCloseButton={true}
        className="w-11/12 md:max-w-5xl"
        mainClassName="min-w-0"
        main={
          /* One height that fits the dialog's 90vh, so only the columns scroll and the footer,
             with its 下一步 / 儲存, never leaves the screen. */
          <div className="flex min-w-0 flex-col gap-4 p-1 md:h-[min(38rem,calc(90vh-13rem))] md:min-h-96">
            <Steps
              steps={steps}
              current={step}
              onSelect={setStep}
              canSelect={(key) => key === 'connection' || connectionReady}
            />
            <div
              ref={panelRef}
              tabIndex={-1}
              aria-label={steps.find((item) => item.key === step)?.label}
              className={cn(
                'grid min-h-0 flex-1 gap-4 outline-hidden',
                onDetails ? 'md:grid-cols-2' : 'md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
              )}
            >
              {onDetails ? (
                <>
                  <div className="min-h-0 space-y-4 md:-m-1 md:overflow-y-auto md:p-1">
                    <div className="space-y-1.5">
                      <Label htmlFor="tars-db-name">
                        {localize('com_ui_tars_db_name')}
                        <span className="text-status-error ms-0.5" aria-hidden>
                          *
                        </span>
                      </Label>
                      <Input
                        ref={nameRef}
                        id="tars-db-name"
                        value={form.name}
                        onChange={(event) => set('name', event.target.value)}
                        placeholder={localize('com_ui_tars_db_name_placeholder')}
                        aria-invalid={form.name !== '' && invalidName}
                      />
                      {form.name !== '' && invalidName && (
                        <p className="text-status-error text-xs">
                          {localize('com_ui_tars_db_name_invalid', {
                            0: String(NAME_MIN),
                            1: String(NAME_MAX),
                          })}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tars-db-description">{localize('com_ui_description')}</Label>
                      <Input
                        id="tars-db-description"
                        value={form.description}
                        onChange={(event) => set('description', event.target.value)}
                      />
                    </div>
                    <div className="border-border-light flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                      <Label htmlFor="tars-db-enabled">{localize('com_ui_tars_db_enabled')}</Label>
                      <Switch
                        id="tars-db-enabled"
                        aria-label={localize('com_ui_tars_db_enabled')}
                        checked={form.enabled}
                        onCheckedChange={(checked) => set('enabled', checked)}
                      />
                    </div>
                    <ConnectionSummary
                      form={form}
                      fileName={file?.name}
                      testState={testState}
                      stale={stale}
                      result={result}
                      onEdit={() => setStep('connection')}
                    />
                  </div>
                  <KnowledgeBaseAccess
                    knowledgeBases={knowledgeBases}
                    selected={form.allowedKmIds}
                    onChange={(ids) => set('allowedKmIds', ids)}
                    hiddenCount={database != null ? hiddenGrantCount(database) : 0}
                  />
                </>
              ) : (
                <>
                  <div className="min-h-0 md:-m-1 md:overflow-y-auto md:p-1">
                    <ConnectionForm
                      form={form}
                      isEdit={isEdit}
                      onChange={set}
                      onTypeChange={selectType}
                      onFileChange={setFile}
                    />
                  </div>
                  <TestPanel
                    state={testState}
                    stale={stale}
                    result={result}
                    error={errorMessage(testMutation.error)}
                    missing={missingLabels}
                    target={connectionTarget(form, file?.name)}
                    onTest={test}
                  />
                </>
              )}
            </div>
          </div>
        }
        leftButtons={
          onDetails ? (
            <Button variant="ghost" onClick={() => setStep('connection')} disabled={isSaving}>
              <ChevronLeft className="size-4" aria-hidden />
              {localize('com_ui_tars_kb_ds_bind_back')}
            </Button>
          ) : undefined
        }
        buttons={
          <>
            {!onDetails && (
              <Button
                variant={isEdit ? 'outline' : 'submit'}
                onClick={() => setStep('details')}
                disabled={!connectionReady}
              >
                {localize('com_ui_tars_kb_ds_bind_next')}
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            )}
            {(onDetails || isEdit) && (
              <Button variant="submit" onClick={submit} disabled={!canSave}>
                {isSaving ? (
                  <Spinner className="size-4" />
                ) : (
                  localize(isEdit ? 'com_ui_save' : 'com_ui_create')
                )}
              </Button>
            )}
          </>
        }
      />
    </OGDialog>
  );
}
