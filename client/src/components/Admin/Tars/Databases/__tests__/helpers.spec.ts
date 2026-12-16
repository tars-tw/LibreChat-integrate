import type { TTarsDatasetDatabase } from 'librechat-data-provider';
import {
  toDatabaseForm,
  emptyDatabaseForm,
  oracleConnectionTypeOf,
  missingConnectionFields,
} from '../helpers';

const row: TTarsDatasetDatabase = {
  id: 'db-1',
  name: 'erp',
  description: null,
  db_type: 'Oracle',
  host: 'ora.internal',
  port: 1521,
  database_name: 'ORCL',
  schema: null,
  service_name: null,
  sid: null,
  status: 1,
  allowed_km_ids: [],
  created_at: null,
  updated_at: null,
};

describe('oracleConnectionTypeOf', () => {
  it('reads a row with only a SID as SID', () => {
    expect(oracleConnectionTypeOf({ ...row, sid: 'ORCL' })).toBe('sid');
  });

  it('treats a Service Name row as Service Name even when a stale SID remains', () => {
    expect(oracleConnectionTypeOf({ ...row, service_name: 'XEPDB1', sid: 'ORCL' })).toBe(
      'service_name',
    );
  });

  it('falls back to Service Name for rows saved before sid was persisted', () => {
    expect(oracleConnectionTypeOf(row)).toBe('service_name');
    expect(toDatabaseForm(row).oracleConnectionType).toBe('service_name');
  });
});

describe('missingConnectionFields', () => {
  it('lists every blank required field of a new connection in form order', () => {
    expect(missingConnectionFields({ ...emptyDatabaseForm, port: '' }, false, false)).toEqual([
      'host',
      'port',
      'databaseName',
      'username',
      'password',
    ]);
  });

  it('lets an existing connection keep its stored account and password', () => {
    const form = { ...toDatabaseForm(row), username: '', password: '' };
    expect(missingConnectionFields(form, true, false)).toEqual([]);
  });

  it('flags a port that is not a port', () => {
    const form = { ...toDatabaseForm(row), port: '70000' };
    expect(missingConnectionFields(form, true, false)).toEqual(['port']);
  });

  it('needs the upload for a new SQLite connection only', () => {
    const sqlite = { ...emptyDatabaseForm, dbType: 'SQLite' as const };
    expect(missingConnectionFields(sqlite, false, false)).toEqual(['file']);
    expect(missingConnectionFields(sqlite, false, true)).toEqual([]);
    expect(missingConnectionFields(sqlite, true, false)).toEqual([]);
  });
});
