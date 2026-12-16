import { useId } from 'react';
import { Lock } from 'lucide-react';
import { Input, Label } from '@librechat/client';
import { TARS_DATABASE_TYPES, TARS_SQLITE_EXTENSIONS } from 'librechat-data-provider';
import type { TTarsDatabaseType, TTarsOracleConnectionType } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { DatabaseForm } from './helpers';
import { databaseIcon, defaultPort, portInvalid } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const ORACLE_CONNECTION_TYPES: TTarsOracleConnectionType[] = ['service_name', 'sid'];

const oracleLabelKey = (type: TTarsOracleConnectionType) =>
  type === 'sid' ? 'com_ui_tars_db_sid' : 'com_ui_tars_db_service_name';

function Required() {
  return (
    <span className="text-status-error ms-0.5" aria-hidden>
      *
    </span>
  );
}

function Field({
  htmlFor,
  label,
  required = false,
  className,
  children,
}: {
  htmlFor?: string;
  label: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && <Required />}
      </Label>
      {children}
    </div>
  );
}

/** Two or more choices shown side by side, so every option is visible without opening a list. */
function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={className}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'focus-visible:ring-focus-control flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium outline-hidden transition-colors duration-150 focus-visible:ring-2 motion-reduce:transition-none',
              active
                ? 'border-accent-primary bg-accent-primary/10 text-accent-primary'
                : 'border-border-light text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Step 1 of the connection dialog: the kind, then everything needed to reach it. The kind is
 * fixed once created — pwc_tars decides which columns it writes from it — so editing shows it
 * as a fact rather than a choice.
 */
export default function ConnectionForm({
  form,
  isEdit,
  onChange,
  onTypeChange,
  onFileChange,
}: {
  form: DatabaseForm;
  isEdit: boolean;
  onChange: <K extends keyof DatabaseForm>(key: K, value: DatabaseForm[K]) => void;
  onTypeChange: (dbType: TTarsDatabaseType) => void;
  onFileChange: (file: File | null) => void;
}) {
  const localize = useLocalize();
  const id = useId();
  const fileBacked = form.dbType === 'SQLite';
  const oracle = form.dbType === 'Oracle';
  const TypeIcon = databaseIcon(form.dbType);

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_db_type')}
          {!isEdit && <Required />}
        </p>
        {isEdit ? (
          <p className="bg-surface-secondary flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
            <TypeIcon className="text-text-secondary size-4 shrink-0" aria-hidden />
            <span className="text-text-primary font-medium">{form.dbType}</span>
            <span className="text-text-tertiary ms-auto flex items-center gap-1 text-xs">
              <Lock className="size-3" aria-hidden />
              {localize('com_ui_tars_db_type_locked')}
            </span>
          </p>
        ) : (
          <Segmented
            label={localize('com_ui_tars_db_type')}
            value={form.dbType}
            onChange={onTypeChange}
            className="grid grid-cols-3 gap-2 sm:grid-cols-5"
            options={TARS_DATABASE_TYPES.map((type) => {
              const Icon = databaseIcon(type);
              return {
                value: type,
                label: type,
                icon: <Icon className="size-4 shrink-0" aria-hidden />,
              };
            })}
          />
        )}
      </div>

      {fileBacked ? (
        <Field
          htmlFor={`${id}-file`}
          label={localize('com_ui_tars_db_sqlite_file')}
          required={!isEdit}
        >
          {isEdit ? (
            <p className="border-border-light text-text-secondary flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <span className="text-text-primary min-w-0 truncate">{form.databaseName || '—'}</span>
              <span className="text-text-tertiary ms-auto shrink-0 text-xs">
                {localize('com_ui_tars_db_sqlite_locked')}
              </span>
            </p>
          ) : (
            <>
              <Input
                id={`${id}-file`}
                type="file"
                accept={TARS_SQLITE_EXTENSIONS.join(',')}
                onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
              />
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_db_sqlite_hint')}
              </p>
            </>
          )}
        </Field>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              htmlFor={`${id}-host`}
              label={localize('com_ui_tars_db_host')}
              required
              className="sm:col-span-2"
            >
              <Input
                id={`${id}-host`}
                value={form.host}
                onChange={(event) => onChange('host', event.target.value)}
                placeholder="10.0.0.1"
                autoComplete="off"
              />
            </Field>
            <Field htmlFor={`${id}-port`} label={localize('com_ui_tars_db_port')} required>
              <Input
                id={`${id}-port`}
                inputMode="numeric"
                value={form.port}
                onChange={(event) => onChange('port', event.target.value)}
                placeholder={defaultPort(form.dbType)}
                aria-invalid={form.port !== '' && portInvalid(form.port)}
              />
              {form.port !== '' && portInvalid(form.port) && (
                <p className="text-status-error text-xs">
                  {localize('com_ui_tars_db_port_invalid')}
                </p>
              )}
            </Field>
          </div>

          {oracle && (
            <div className="space-y-1.5">
              <p className="text-text-primary text-sm font-medium">
                {localize('com_ui_tars_db_oracle_connection_type')}
              </p>
              <Segmented
                label={localize('com_ui_tars_db_oracle_connection_type')}
                value={form.oracleConnectionType}
                onChange={(value) => onChange('oracleConnectionType', value)}
                className="grid grid-cols-2 gap-2 sm:max-w-xs"
                options={ORACLE_CONNECTION_TYPES.map((type) => ({
                  value: type,
                  label: localize(oracleLabelKey(type)),
                }))}
              />
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_db_oracle_hint')}
              </p>
            </div>
          )}

          <Field
            htmlFor={`${id}-database`}
            label={localize(
              oracle ? oracleLabelKey(form.oracleConnectionType) : 'com_ui_tars_db_database',
            )}
            required
          >
            <Input
              id={`${id}-database`}
              value={form.databaseName}
              onChange={(event) => onChange('databaseName', event.target.value)}
              autoComplete="off"
            />
          </Field>

          <div className="space-y-1.5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor={`${id}-username`}
                label={localize('com_ui_tars_db_username')}
                required={!isEdit}
              >
                <Input
                  id={`${id}-username`}
                  autoComplete="off"
                  value={form.username}
                  onChange={(event) => onChange('username', event.target.value)}
                  placeholder={isEdit ? localize('com_ui_tars_db_account_keep') : undefined}
                />
              </Field>
              <Field
                htmlFor={`${id}-password`}
                label={localize('com_ui_tars_db_password')}
                required={!isEdit}
              >
                <Input
                  id={`${id}-password`}
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => onChange('password', event.target.value)}
                  placeholder={isEdit ? localize('com_ui_tars_db_password_keep') : undefined}
                />
              </Field>
            </div>
            {isEdit && (
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_db_credentials_keep')}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
