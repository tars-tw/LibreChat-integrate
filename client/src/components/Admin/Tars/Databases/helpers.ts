import { Database, FileCode2, Layers, Server, Table2 } from 'lucide-react';
import { TARS_DATABASE_TYPES, TARS_DEFAULT_PORTS } from 'librechat-data-provider';
import type {
  TTarsDatabaseType,
  TTarsDatasetDatabase,
  TTarsOracleConnectionType,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import { portInvalid } from '../Sources/helpers';

export {
  NAME_MIN,
  NAME_MAX,
  nameInvalid,
  portInvalid,
  knowledgeBaseNames,
  knowledgeBasePickerOptions,
} from '../Sources/helpers';

/** Each kind gets its own mark so the type is readable at a glance in the list. */
export const DATABASE_ICONS: Record<TTarsDatabaseType, LucideIcon> = {
  PostgreSQL: Database,
  MySQL: Layers,
  MSSQL: Server,
  Oracle: Table2,
  SQLite: FileCode2,
};

export const databaseIcon = (dbType: string | null | undefined): LucideIcon =>
  DATABASE_ICONS[dbType as TTarsDatabaseType] ?? Database;

export const defaultPort = (dbType: TTarsDatabaseType): string =>
  TARS_DEFAULT_PORTS[dbType] != null ? String(TARS_DEFAULT_PORTS[dbType]) : '';

export interface DatabaseForm {
  name: string;
  description: string;
  dbType: TTarsDatabaseType;
  host: string;
  port: string;
  /** Database name; for Oracle, the Service Name or SID named by `oracleConnectionType`. */
  databaseName: string;
  oracleConnectionType: TTarsOracleConnectionType;
  /** Both start blank on edit — pwc_tars credentials never reach the browser. */
  username: string;
  password: string;
  enabled: boolean;
  allowedKmIds: string[];
}

export const emptyDatabaseForm: DatabaseForm = {
  name: '',
  description: '',
  dbType: TARS_DATABASE_TYPES[0],
  host: '',
  port: defaultPort(TARS_DATABASE_TYPES[0]),
  databaseName: '',
  oracleConnectionType: 'service_name',
  username: '',
  password: '',
  enabled: true,
  allowedKmIds: [],
};

/**
 * Rows saved before pwc_tars persisted `sid` carry neither value; they connect
 * by Service Name, so only a row with a SID and no Service Name reads as SID.
 */
export const oracleConnectionTypeOf = (
  database: Pick<TTarsDatasetDatabase, 'service_name' | 'sid'>,
): TTarsOracleConnectionType => (database.sid && !database.service_name ? 'sid' : 'service_name');

export const toDatabaseForm = (database: TTarsDatasetDatabase): DatabaseForm => ({
  ...emptyDatabaseForm,
  name: database.name,
  description: database.description ?? '',
  dbType: (database.db_type as TTarsDatabaseType) ?? TARS_DATABASE_TYPES[0],
  host: database.host ?? '',
  port: database.port != null ? String(database.port) : '',
  databaseName: database.database_name ?? '',
  oracleConnectionType: oracleConnectionTypeOf(database),
  enabled: database.status !== 0,
  allowedKmIds: database.allowed_km_ids ?? [],
});

/**
 * What a form needs before pwc_tars will accept it. A file-backed connection is
 * defined by its upload, so it only needs a name; every other kind needs a
 * reachable endpoint.
 *
 * The account and password are not part of this check on an existing row:
 * neither ever reaches the browser, so both start blank and a blank field means
 * "keep what is stored".
 */
export const connectionFieldsFilled = (form: DatabaseForm, isEdit: boolean): boolean => {
  if (form.host.trim() === '' || form.databaseName.trim() === '') {
    return false;
  }
  return isEdit || (form.username.trim() !== '' && form.password.trim() !== '');
};

/** A required field of the connection step, named so the dialog can list what is still blank. */
export type ConnectionField = 'file' | 'host' | 'port' | 'databaseName' | 'username' | 'password';

/**
 * The required connection fields still blank (the port: not a port), in the order the form shows
 * them. Empty means the connection can be tested and saved. A file-backed connection needs its
 * upload on create and nothing on edit, where the file cannot change; the account and password
 * follow `connectionFieldsFilled`.
 */
export const missingConnectionFields = (
  form: DatabaseForm,
  isEdit: boolean,
  hasFile: boolean,
): ConnectionField[] => {
  if (form.dbType === 'SQLite') {
    return isEdit || hasFile ? [] : ['file'];
  }
  const blank = (value: string) => value.trim() === '';
  const checks: [ConnectionField, boolean][] = [
    ['host', blank(form.host)],
    ['port', portInvalid(form.port)],
    ['databaseName', blank(form.databaseName)],
    ['username', !isEdit && blank(form.username)],
    ['password', !isEdit && blank(form.password)],
  ];
  return checks.filter(([, missing]) => missing).map(([field]) => field);
};

/** Matches the original page: case-insensitive, across the fields on screen. */
export const filterDatabases = (
  databases: TTarsDatasetDatabase[],
  search: string,
  dbType: string,
): TTarsDatasetDatabase[] => {
  const query = search.trim().toLowerCase();
  return databases.filter((database) => {
    if (dbType !== '' && database.db_type !== dbType) {
      return false;
    }
    if (query === '') {
      return true;
    }
    return [database.name, database.host, database.database_name].some(
      (field) => field != null && field.toLowerCase().includes(query),
    );
  });
};
