import { useMemo, useState } from 'react';
import { Database, Plus, Search } from 'lucide-react';
import { TARS_DATABASE_TYPES } from 'librechat-data-provider';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsDatasetDatabase } from 'librechat-data-provider';
import {
  useTarsDatabasesQuery,
  useDeleteTarsDatabaseMutation,
  useTarsKnowledgeBaseOverviewQuery,
} from '~/data-provider';
import { errorMessage, grantableKnowledgeBases } from '../Sources/helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import SourceLoadFailed from '../Sources/LoadFailed';
import { filterDatabases } from './helpers';
import DatabaseDetails from './Details';
import { useLocalize } from '~/hooks';
import DatabaseTable from './Table';
import DatabaseModal from './Modal';

/**
 * The shared Dropdown treats an empty value as "nothing selected" and renders
 * a blank trigger, so the catch-all option needs a value of its own.
 */
const ALL_TYPES = '__all__';

/**
 * Application-database administration (資料源管理 → 應用資料庫): the master list
 * of the connections a knowledge base can query, and which bases may use each.
 */
export default function DatabaseManager() {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();

  const databasesQuery = useTarsDatabasesQuery();
  const overviewQuery = useTarsKnowledgeBaseOverviewQuery();

  const databases = useMemo(() => databasesQuery.data?.databases ?? [], [databasesQuery.data]);
  const knowledgeBases = useMemo(
    () => overviewQuery.data?.knowledgeBases ?? [],
    [overviewQuery.data],
  );
  const knowledgeBaseNamesById = useMemo(
    () => new Map(knowledgeBases.map((kb) => [kb.id, kb.name])),
    [knowledgeBases],
  );
  const grantable = useMemo(
    () => grantableKnowledgeBases(knowledgeBases, databasesQuery.data?.knowledgeBaseScope),
    [knowledgeBases, databasesQuery.data],
  );

  const [search, setSearch] = useState('');
  const [dbType, setDbType] = useState<string>(ALL_TYPES);
  /** `undefined` = closed, `null` = create, a row = edit. */
  const [editing, setEditing] = useState<TTarsDatasetDatabase | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<TTarsDatasetDatabase | null>(null);
  const [details, setDetails] = useState<TTarsDatasetDatabase | null>(null);

  const filtered = useMemo(
    () => filterDatabases(databases, search, dbType === ALL_TYPES ? '' : dbType),
    [databases, search, dbType],
  );

  const deleteMutation = useDeleteTarsDatabaseMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_db_deleted'), status: 'success' });
      setDeleting(null);
    },
    onError: (error) =>
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_db_delete_failed'),
        status: 'error',
      }),
  });

  const typeOptions = [
    { value: ALL_TYPES, label: localize('com_ui_tars_db_all_types') },
    ...TARS_DATABASE_TYPES.map((type) => ({ value: type, label: type })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-sm">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localize('com_ui_tars_db_search')}
            aria-label={localize('com_ui_tars_db_search')}
            className="pl-9"
          />
        </div>

        <Dropdown
          {...dropdownSearch}
          value={dbType}
          onChange={setDbType}
          options={typeOptions}
          aria-label={localize('com_ui_tars_db_type')}
          sizeClasses="min-w-[9rem]"
        />

        <Button variant="submit" onClick={() => setEditing(null)} className="gap-1.5">
          <Plus className="size-4" aria-hidden />
          {localize('com_ui_tars_db_new')}
        </Button>
      </div>

      {databasesQuery.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!databasesQuery.isLoading && databasesQuery.isError && (
        <SourceLoadFailed
          error={databasesQuery.error}
          onRetry={() => void databasesQuery.refetch()}
        />
      )}

      {!databasesQuery.isLoading && !databasesQuery.isError && filtered.length === 0 && (
        <div className="text-text-secondary flex flex-col items-center gap-3 py-16 text-sm">
          <Database className="text-text-tertiary size-10" aria-hidden />
          {localize(
            databases.length === 0 ? 'com_ui_tars_db_empty' : 'com_ui_tars_db_no_search_results',
          )}
        </div>
      )}

      {!databasesQuery.isLoading && !databasesQuery.isError && filtered.length > 0 && (
        <DatabaseTable
          databases={filtered}
          knowledgeBaseNamesById={knowledgeBaseNamesById}
          onEdit={setEditing}
          onDelete={setDeleting}
          onDetails={setDetails}
        />
      )}

      {editing !== undefined && (
        <DatabaseModal
          database={editing}
          knowledgeBases={grantable}
          onClose={() => setEditing(undefined)}
        />
      )}

      {details != null && (
        <DatabaseDetails
          database={details}
          knowledgeBaseNamesById={knowledgeBaseNamesById}
          onClose={() => setDetails(null)}
        />
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_db_delete')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <div className="space-y-2">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_db_delete_confirm_named', { 0: deleting.name })}
                </p>
                {/* Knowledge bases bound to the connection lose their tables with it. */}
                <Alert variant="warning" role="note">
                  {localize('com_ui_tars_db_delete_warning')}
                </Alert>
              </div>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() => deleteMutation.mutate(deleting.id)}
                disabled={deleteMutation.isLoading}
              >
                {deleteMutation.isLoading ? <Spinner /> : localize('com_ui_delete')}
              </Button>
            }
          />
        </OGDialog>
      )}
    </div>
  );
}
