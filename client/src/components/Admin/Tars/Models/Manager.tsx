import { useMemo, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Star,
  User,
  Users,
  Search,
  Pencil,
  Trash2,
  UserPlus,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import {
  Alert,
  Input,
  Button,
  Switch,
  Spinner,
  Dropdown,
  OGDialog,
  OGDialogTemplate,
  disabledInkClasses,
} from '@librechat/client';
import type {
  TTarsModelProfile,
  TTarsPrincipalInfo,
  TTarsPrincipalType,
  TTarsModelPermission,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useTarsModelsQuery,
  useTarsModelProfilesQuery,
  useTarsModelPermissionsQuery,
  useDeleteTarsModelProfileMutation,
  useUpdateTarsModelProfileMutation,
} from '~/data-provider';
import {
  isUnavailable,
  isProfileEnabled,
  collectModelTypes,
  displayModelType,
  displayDescription,
  modelTypeBadgeClass,
} from './helpers';
import { TYPE_ICON_COLOR } from '~/components/McpSettings/McpPermissionPrincipals';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import AssigneesCell from '~/components/Tars/Assignees';
import { formatDateTime } from '../Users/helpers';
import ModelAssignModal from './Assign';
import ModelProfileModal from './Modal';
import useFeedback from './useFeedback';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const PAGE_SIZES = [10, 25, 50, 100];
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(String);

/** Filter sentinel: `Dropdown` needs a real option value for "no filter". */
const ALL = 'all';
const ENABLED = 'enabled';
const DISABLED = 'disabled';

type SortField = 'name' | 'type' | 'status' | 'is_default' | 'updated_at';

const compareText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').localeCompare(b ?? '', undefined, { sensitivity: 'base' });

const timeOf = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : 0;
};

const compareBy = (field: SortField, a: TTarsModelProfile, b: TTarsModelProfile): number => {
  switch (field) {
    case 'type':
      return compareText(a.type, b.type) || compareText(a.name, b.name);
    case 'status':
      return Number(b.status) - Number(a.status) || compareText(a.name, b.name);
    case 'is_default':
      return (
        Number(b.is_default === true) - Number(a.is_default === true) || compareText(a.name, b.name)
      );
    case 'updated_at':
      return timeOf(a.updated_at ?? a.created_at) - timeOf(b.updated_at ?? b.created_at);
    default:
      return compareText(a.name, b.name);
  }
};

/** A cell that keeps one line and shows the full value on hover. */
function Truncated({ value, className = '' }: { value: string; className?: string }) {
  if (!value) {
    return <span className="text-text-secondary">—</span>;
  }
  return (
    <span title={value} className={`block truncate ${className}`}>
      {value}
    </span>
  );
}

/** A secondary detail under a cell's main value, e.g. the version under the name; none when blank. */
function SubLine({ label, value }: { label: string; value: string | null }) {
  if (!value) {
    return null;
  }
  const text = `${label} ${value}`;
  return (
    <span title={text} className="text-text-secondary block truncate text-xs">
      {text}
    </span>
  );
}

type ModelAssignees = Record<TTarsPrincipalType, TTarsPrincipalInfo[]>;

const PRINCIPAL_TYPES: TTarsPrincipalType[] = ['user', 'group'];

const INFINITY = '\u221E';

/** A model nobody is assigned to: the same icon as a count, with ∞ for "everyone". */
function OpenToAllCell({ type, label }: { type: TTarsPrincipalType; label: string }) {
  const Icon = type === 'group' ? Users : User;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="text-text-primary inline-flex items-center gap-1.5 px-1.5 py-1"
    >
      <Icon className={cn('icon-sm', TYPE_ICON_COLOR[type])} aria-hidden="true" />
      <span aria-hidden="true">{INFINITY}</span>
    </span>
  );
}

/** model id → its direct assignees split by type; a model missing from the map is open to everyone. */
const assigneesByModel = (permissions: TTarsModelPermission[]) => {
  const byModel = new Map<string, ModelAssignees>();
  for (const { model_profile_id, principals } of permissions) {
    const entry: ModelAssignees = { user: [], group: [] };
    for (const principal of principals) {
      entry[principal.principal_type].push(principal);
    }
    byModel.set(model_profile_id, entry);
  }
  return byModel;
};

export default function ModelProfileManager() {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { i18n } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();

  const { data: profiles = [], isLoading, isError } = useTarsModelProfilesQuery();
  const {
    data: permissions,
    isLoading: permissionsLoading,
    isError: permissionsError,
  } = useTarsModelPermissionsQuery();
  const assignees = useMemo(() => assigneesByModel(permissions ?? []), [permissions]);

  /** Read anew on every visit, since a model server can fail or recover at any time. */
  const {
    data: chatModels,
    isFetching: checkingModels,
    refetch: checkModels,
  } = useTarsModelsQuery();
  useEffect(() => {
    void checkModels();
  }, [checkModels]);
  const offered = checkingModels ? undefined : chatModels?.models;
  const defaultProfile = profiles.find((profile) => profile.is_default === true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState(ALL);
  const [statusFilter, setStatusFilter] = useState(ALL);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TTarsModelProfile | null>(null);
  const [deleting, setDeleting] = useState<TTarsModelProfile | null>(null);
  const [disabling, setDisabling] = useState<TTarsModelProfile | null>(null);
  const [assigning, setAssigning] = useState<TTarsModelProfile | null>(null);

  const types = useMemo(() => collectModelTypes(profiles), [profiles]);
  const typeOptions = useMemo(
    () => [
      { value: ALL, label: localize('com_ui_tars_models_filter_type_all') },
      ...types.map((type) => ({ value: type, label: displayModelType(type) })),
    ],
    [types, localize],
  );
  const statusOptions = useMemo(
    () => [
      { value: ALL, label: localize('com_ui_tars_models_filter_status_all') },
      { value: ENABLED, label: localize('com_ui_tars_users_enabled') },
      { value: DISABLED, label: localize('com_ui_tars_users_disabled') },
    ],
    [localize],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matched = profiles.filter((profile) => {
      if (typeFilter !== ALL && profile.type !== typeFilter) {
        return false;
      }
      if (statusFilter !== ALL && isProfileEnabled(profile) !== (statusFilter === ENABLED)) {
        return false;
      }
      if (!query) {
        return true;
      }
      return [
        profile.name,
        profile.display_name,
        profile.type && displayModelType(profile.type),
        profile.version,
        profile.endpoint,
        displayDescription(profile.description, i18n.language),
      ].some((field) => field?.toLowerCase().includes(query));
    });
    return matched.sort((a, b) => {
      const compared = compareBy(sortField, a, b);
      return sortAsc ? compared : -compared;
    });
  }, [profiles, search, typeFilter, statusFilter, sortField, sortAsc, i18n.language]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const rows = useMemo(
    () => filtered.slice(currentPage * pageSize, currentPage * pageSize + pageSize),
    [filtered, currentPage, pageSize],
  );

  const toggleMutation = useUpdateTarsModelProfileMutation({
    onSuccess: ({ profile, sync }) => {
      notifySuccess(
        localize(
          isProfileEnabled(profile)
            ? 'com_ui_tars_models_enabled_toast'
            : 'com_ui_tars_models_disabled_toast',
          { name: profile.name },
        ),
        sync,
      );
      setDisabling(null);
    },
    onError: notifyError,
  });
  const togglingId = toggleMutation.isLoading ? toggleMutation.variables?.id : undefined;

  const deleteMutation = useDeleteTarsModelProfileMutation({
    onSuccess: ({ sync }) => {
      notifySuccess(localize('com_ui_tars_models_deleted'), sync);
      setDeleting(null);
    },
    onError: notifyError,
  });

  /** Enabling is harmless; disabling moves other settings off the model, so it asks first. */
  const handleToggle = (profile: TTarsModelProfile, enabled: boolean) => {
    if (enabled) {
      toggleMutation.mutate({ id: profile.id, data: { enabled: true } });
      return;
    }
    setDisabling(profile);
  };

  /** Dates read best newest-first, so that column starts descending. */
  const toggleSort = (field: SortField) => {
    if (field === sortField) {
      setSortAsc((prev) => !prev);
      return;
    }
    setSortField(field);
    setSortAsc(field !== 'updated_at');
  };

  const sortableHeader = (field: SortField, labelKey: TranslationKeys, className = '') => (
    <th className={`px-3 py-2 font-medium ${className}`}>
      <button
        type="button"
        onClick={() => toggleSort(field)}
        className="hover:text-text-primary flex items-center gap-1 text-left"
      >
        {localize(labelKey)}
        {field === sortField &&
          (sortAsc ? <ChevronUp className="icon-xs" /> : <ChevronDown className="icon-xs" />)}
      </button>
    </th>
  );

  const resetPage =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(0);
    };

  /** The users and groups columns; one merged cell when nobody is assigned (everyone may use it). */
  const assigneeCells = (profile: TTarsModelProfile) => {
    if (permissionsLoading || permissionsError) {
      return (
        <td colSpan={2} className="text-text-secondary px-3 py-2">
          {permissionsLoading ? <Spinner className="icon-sm" /> : '—'}
        </td>
      );
    }
    const entry = assignees.get(profile.id);
    if (entry == null) {
      return PRINCIPAL_TYPES.map((type) => (
        <td key={type} className="px-1.5 py-1">
          <OpenToAllCell type={type} label={localize('com_ui_tars_models_open_to_all')} />
        </td>
      ));
    }
    return PRINCIPAL_TYPES.map((type) => (
      <td key={type} className="px-1.5 py-1">
        <AssigneesCell
          type={type}
          assignees={entry[type]}
          title={localize(
            type === 'group' ? 'com_ui_tars_models_groups_title' : 'com_ui_tars_models_users_title',
            { name: profile.name, count: entry[type].length },
          )}
        />
      </td>
    ));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-96 max-w-full">
            <Search className="icon-sm text-text-secondary pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => resetPage(setSearch)(e.target.value)}
              placeholder={localize('com_ui_tars_models_search')}
              aria-label={localize('com_ui_tars_models_search')}
              className="pl-9"
            />
          </div>
          <Button variant="submit" onClick={() => setCreating(true)}>
            <Plus className="icon-sm mr-1" />
            {localize('com_ui_tars_models_add')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            {...dropdownSearch}
            value={typeFilter}
            onChange={resetPage(setTypeFilter)}
            options={typeOptions}
            ariaLabel={localize('com_ui_tars_models_filter_type')}
            sizeClasses="min-w-[9rem]"
          />
          <Dropdown
            {...dropdownSearch}
            value={statusFilter}
            onChange={resetPage(setStatusFilter)}
            options={statusOptions}
            ariaLabel={localize('com_ui_tars_models_filter_status')}
            sizeClasses="min-w-[8rem]"
          />
        </div>
      </div>

      {defaultProfile != null && isUnavailable(defaultProfile.name, offered) && (
        <Alert variant="warning" role="status">
          {localize('com_ui_tars_models_default_unavailable', { name: defaultProfile.name })}
        </Alert>
      )}

      {isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!isLoading && isError && (
        <p className="text-text-destructive py-12 text-center text-sm">
          {localize('com_ui_tars_models_load_failed')}
        </p>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <p className="text-text-secondary py-12 text-center text-sm">
          {localize('com_ui_tars_models_empty')}
        </p>
      )}

      {!isLoading && !isError && filtered.length > 0 && (
        <>
          <div className="border-border-light overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[60rem] table-fixed text-sm">
              <thead className="bg-surface-secondary text-text-secondary text-left">
                <tr>
                  {sortableHeader('name', 'com_ui_tars_models_name', 'w-[15%]')}
                  {sortableHeader('type', 'com_ui_tars_models_type', 'w-[9%]')}
                  <th className="w-[11%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_models_endpoint')}
                  </th>
                  <th className="w-[11%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_models_description')}
                  </th>
                  <th className="w-[7%] px-3 py-2 font-medium">{localize('com_ui_user')}</th>
                  <th className="w-[7%] px-3 py-2 font-medium">{localize('com_ui_group')}</th>
                  {sortableHeader('status', 'com_ui_tars_users_status', 'w-[11%]')}
                  {sortableHeader('is_default', 'com_ui_tars_models_default', 'w-[7%]')}
                  {sortableHeader('updated_at', 'com_ui_tars_models_updated_at', 'w-[10%]')}
                  <th className="w-[12%] px-3 py-2 text-right font-medium">
                    {localize('com_ui_actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((profile) => {
                  const enabled = isProfileEnabled(profile);
                  const isDefault = profile.is_default === true;
                  return (
                    <tr
                      key={profile.id}
                      className="border-border-light hover:bg-surface-hover border-t"
                    >
                      <td className="text-text-primary px-3 py-2 font-medium">
                        <Truncated value={profile.name} />
                        <SubLine
                          label={localize('com_ui_tars_models_display_name')}
                          value={profile.display_name ?? null}
                        />
                        <SubLine
                          label={localize('com_ui_tars_models_version')}
                          value={profile.version}
                        />
                      </td>
                      <td className="px-3 py-2">
                        {profile.type ? (
                          <span
                            title={displayModelType(profile.type)}
                            className={cn(
                              'inline-block max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium',
                              modelTypeBadgeClass(profile.type),
                            )}
                          >
                            {displayModelType(profile.type)}
                          </span>
                        ) : (
                          <span className="text-text-secondary">—</span>
                        )}
                      </td>
                      <td className="text-text-secondary px-3 py-2">
                        <Truncated value={profile.endpoint ?? ''} className="font-mono text-xs" />
                        <SubLine
                          label={localize('com_ui_tars_models_api_version')}
                          value={profile.api_version}
                        />
                      </td>
                      <td className="text-text-secondary px-3 py-2">
                        <Truncated value={displayDescription(profile.description, i18n.language)} />
                      </td>
                      {assigneeCells(profile)}
                      <td className="px-3 py-2">
                        <div
                          className="flex items-center gap-2"
                          title={
                            isDefault
                              ? localize('com_ui_tars_models_default_disable_blocked')
                              : undefined
                          }
                        >
                          <Switch
                            aria-label={localize('com_ui_tars_models_toggle', {
                              name: profile.name,
                            })}
                            checked={enabled}
                            disabled={togglingId === profile.id || (isDefault && enabled)}
                            onCheckedChange={(checked) => handleToggle(profile, checked)}
                          />
                          {togglingId === profile.id ? (
                            <Spinner className="icon-sm" />
                          ) : (
                            <span className="text-text-secondary text-xs">
                              {enabled
                                ? localize('com_ui_tars_users_enabled')
                                : localize('com_ui_tars_users_disabled')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {isDefault && (
                          <Star
                            role="img"
                            className="icon-sm text-status-warning fill-current"
                            aria-label={localize('com_ui_tars_models_default')}
                          />
                        )}
                      </td>
                      <td className="text-text-secondary px-3 py-2">
                        {formatDateTime(profile.updated_at ?? profile.created_at, i18n.language) ||
                          '—'}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end">
                          <button
                            type="button"
                            aria-label={localize('com_ui_tars_models_assign_title', {
                              name: profile.name,
                            })}
                            title={localize(
                              isDefault
                                ? 'com_ui_tars_models_default_assign_blocked'
                                : 'com_ui_tars_models_assign',
                            )}
                            disabled={isDefault}
                            onClick={() => setAssigning(profile)}
                            className={cn(
                              'text-text-secondary hover:text-text-primary disabled:hover:text-text-secondary rounded p-1.5 disabled:cursor-not-allowed disabled:opacity-40',
                              disabledInkClasses,
                            )}
                          >
                            <UserPlus className="icon-sm" />
                          </button>
                          <button
                            type="button"
                            aria-label={localize('com_ui_edit')}
                            title={localize('com_ui_edit')}
                            onClick={() => setEditing(profile)}
                            className="text-text-secondary hover:text-text-primary rounded p-1.5"
                          >
                            <Pencil className="icon-sm" />
                          </button>
                          <button
                            type="button"
                            aria-label={localize('com_ui_delete')}
                            title={localize(
                              isDefault
                                ? 'com_ui_tars_models_default_delete_blocked'
                                : 'com_ui_delete',
                            )}
                            disabled={isDefault}
                            onClick={() => setDeleting(profile)}
                            className={cn(
                              'text-text-destructive hover:text-text-destructive rounded p-1.5 disabled:cursor-not-allowed disabled:opacity-40',
                              disabledInkClasses,
                            )}
                          >
                            <Trash2 className="icon-sm" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="text-text-secondary flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2">
              <span id="tars-models-page-size-label">
                {localize('com_ui_tars_users_rows_per_page')}
              </span>
              <Dropdown
                value={String(pageSize)}
                onChange={(value) => {
                  setPageSize(Number(value));
                  setPage(0);
                }}
                options={PAGE_SIZE_OPTIONS}
                aria-labelledby="tars-models-page-size-label"
                sizeClasses="min-w-[5rem]"
              />
              <span>{localize('com_ui_tars_models_total', { count: filtered.length })}</span>
            </div>
            <div className="flex items-center gap-2">
              <span>
                {localize('com_ui_tars_users_page_of', {
                  current: currentPage + 1,
                  total: pageCount,
                })}
              </span>
              <Button
                variant="outline"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                {localize('com_ui_tars_users_prev_page')}
              </Button>
              <Button
                variant="outline"
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                {localize('com_ui_tars_users_next_page')}
              </Button>
            </div>
          </div>
        </>
      )}

      {(creating || editing != null) && (
        <ModelProfileModal
          key={editing?.id ?? 'create'}
          profile={editing ?? undefined}
          profiles={profiles}
          assigned={editing != null && assignees.has(editing.id)}
          unavailable={editing != null && isUnavailable(editing.name, offered)}
          onOpenChange={(open) => {
            if (!open) {
              setCreating(false);
              setEditing(null);
            }
          }}
        />
      )}

      {assigning != null && (
        <ModelAssignModal
          key={assigning.id}
          profile={assigning}
          onClose={() => setAssigning(null)}
        />
      )}

      {disabling != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDisabling(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_models_disable')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <div className="space-y-2">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_models_disable_confirm', { name: disabling.name })}
                </p>
                <Alert variant="warning" role="note">
                  {localize('com_ui_tars_models_cascade_warning')}
                </Alert>
              </div>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() =>
                  toggleMutation.mutate({ id: disabling.id, data: { enabled: false } })
                }
                disabled={toggleMutation.isLoading}
              >
                {toggleMutation.isLoading ? (
                  <Spinner />
                ) : (
                  localize('com_ui_tars_models_disable_action')
                )}
              </Button>
            }
          />
        </OGDialog>
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_models_delete')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <div className="space-y-2">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_models_delete_confirm', { name: deleting.name })}
                </p>
                {isProfileEnabled(deleting) && (
                  <Alert variant="warning" role="note">
                    {localize('com_ui_tars_models_cascade_warning')}
                  </Alert>
                )}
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
