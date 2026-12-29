import { useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { useTranslation } from 'react-i18next';
import {
  Chip,
  Alert,
  Button,
  Switch,
  Spinner,
  OGDialog,
  DropdownPopup,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import {
  Plus,
  Users,
  Server,
  Pencil,
  Trash2,
  Unlink,
  Network,
  ShieldCheck,
  CalendarClock,
  ChevronRight,
  DownloadCloud,
  MoreHorizontal,
} from 'lucide-react';
import type { TTarsSsoConfig } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { MenuItemProps } from '~/common';
import {
  useTarsSsoConfigsQuery,
  useTarsLdapTreeMutation,
  useImportTarsAdDataMutation,
  useDeleteTarsAdDataMutation,
  useDeleteTarsSsoConfigMutation,
} from '~/data-provider';
import { isSsoConfigEnabled, whitelistToUsernames } from '../helpers';
import { formatDateTime } from '../../Users/helpers';
import ImportPreviewModal from './ImportPreview';
import useGroupSourceLabel from './source';
import SyncScheduleModal from './Schedule';
import WhitelistPanel from './Whitelist';
import { useLocalize } from '~/hooks';
import SsoConfigModal from './Modal';
import { cn } from '~/utils';
import Card from '../Card';

const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

type DetailRow = { label: string; value: ReactNode; mono?: boolean };

/** One titled group of a connection's settings, label above value. */
function DetailSection({
  icon: Icon,
  title,
  rows,
}: {
  icon: LucideIcon;
  title: string;
  rows: DetailRow[];
}) {
  return (
    <section className="border-border-light space-y-3 rounded-lg border p-3">
      <h4 className="text-text-primary flex items-center gap-2 text-sm font-medium">
        <Icon className="text-accent-primary size-4" aria-hidden />
        {title}
      </h4>
      <dl className="divide-border-light divide-y">
        {rows.map((row) => {
          const empty = row.value === '' || row.value == null;
          return (
            <div
              key={row.label}
              className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center sm:gap-3"
            >
              <dt className="text-text-secondary text-xs">{row.label}</dt>
              <dd className="min-w-0 text-sm">
                {empty && <span className="text-text-tertiary">—</span>}
                {!empty && row.mono === true && (
                  <code className="bg-surface-secondary text-text-primary rounded px-1.5 py-0.5 font-mono text-xs break-all">
                    {row.value}
                  </code>
                )}
                {!empty && row.mono !== true && (
                  <span className="text-text-primary font-medium break-all">{row.value}</span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** The quiet actions of a connection: removing what it synced, and deleting it. */
function MoreActions({
  menuId,
  onUnlink,
  onDelete,
}: {
  menuId: string;
  onUnlink: () => void;
  onDelete: () => void;
}) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const more = localize('com_ui_more_options');
  const items: MenuItemProps[] = [
    {
      id: 'unlink',
      label: localize('com_ui_tars_sso_unlink'),
      icon: <Unlink aria-hidden />,
      onClick: onUnlink,
    },
    { separate: true },
    {
      id: 'delete',
      label: localize('com_ui_delete'),
      icon: <Trash2 aria-hidden />,
      onClick: onDelete,
      className: 'text-text-destructive',
    },
  ];
  return (
    <DropdownPopup
      menuId={menuId}
      portal
      focusLoop
      unmountOnHide
      isOpen={open}
      setIsOpen={setOpen}
      items={items}
      trigger={
        <Button variant="ghost" size="icon-xs" asChild aria-label={more} title={more}>
          <MenuButton>
            <MoreHorizontal className="size-4" aria-hidden />
          </MenuButton>
        </Button>
      }
    />
  );
}

/**
 * LDAP administration. pwc_tars supports several configurations, so all of them
 * are listed as expandable panels rather than hidden behind a picker.
 */
export default function SsoCard() {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const groupSourceLabel = useGroupSourceLabel();
  const { data: configs = [], isLoading } = useTarsSsoConfigsQuery();

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TTarsSsoConfig | null>(null);
  const [deleting, setDeleting] = useState<TTarsSsoConfig | null>(null);
  const [unlinking, setUnlinking] = useState<TTarsSsoConfig | null>(null);
  const [scheduling, setScheduling] = useState<TTarsSsoConfig | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [importEnableUsers, setImportEnableUsers] = useState(true);
  const [importing, setImporting] = useState<TTarsSsoConfig | null>(null);
  const [previewingImport, setPreviewingImport] = useState<TTarsSsoConfig | null>(null);

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const deleteMutation = useDeleteTarsSsoConfigMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_sso_deleted'), status: 'success' });
      setDeleting(null);
    },
    onError,
  });

  const importTreeMutation = useTarsLdapTreeMutation({ onError });
  const importTotal = importTreeMutation.data?.summary?.total_users;

  const importMutation = useImportTarsAdDataMutation({
    onSuccess: (result) => {
      showToast({
        message: result.message || localize('com_ui_tars_sso_import_done'),
        status: 'success',
      });
      setImporting(null);
    },
    onError,
  });

  const unlinkMutation = useDeleteTarsAdDataMutation({
    onSuccess: (result) => {
      showToast({
        message: result.message || localize('com_ui_tars_sso_unlink_done'),
        status: 'success',
      });
      setUnlinking(null);
    },
    onError,
  });

  return (
    <Card
      title={localize('com_ui_tars_sso')}
      description={localize('com_ui_tars_sso_hint')}
      actions={
        <Button variant="submit" onClick={() => setCreating(true)}>
          <Plus className="icon-sm mr-1" />
          {localize('com_ui_tars_sso_add')}
        </Button>
      }
    >
      {isLoading && (
        <div className="flex h-32 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!isLoading && configs.length === 0 && (
        <p className="text-text-secondary py-10 text-center text-sm">
          {localize('com_ui_tars_sso_empty')}
        </p>
      )}

      {!isLoading &&
        configs.map((config) => {
          const expanded = expandedId === config.id;
          const enabled = isSsoConfigEnabled(config);
          const whitelistCount = whitelistToUsernames(config.ldap_whitelist_users).length;
          const lastSync = formatDateTime(config.last_execute_at, i18n.language);
          const startImport = () => {
            setPreviewingImport(config);
            importTreeMutation.mutate({
              config_id: config.id,
              no_group_label: localize('com_ui_tars_sso_no_group_value_label'),
            });
          };
          return (
            <div
              key={config.id}
              className={cn(
                'border-border-light overflow-hidden rounded-xl border transition-shadow',
                expanded && 'shadow-sm',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : config.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <ChevronRight
                    className={cn(
                      'icon-sm text-text-secondary shrink-0 transition-transform',
                      expanded && 'rotate-90',
                    )}
                    aria-hidden
                  />
                  <span className="bg-surface-secondary flex size-9 shrink-0 items-center justify-center rounded-lg">
                    <Network className="text-accent-primary size-5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-text-primary truncate font-medium">
                        {config.ldap_name || config.ldap_server_address || config.id}
                      </span>
                      <Chip tone={enabled ? 'success' : 'neutral'}>
                        {enabled
                          ? localize('com_ui_tars_users_enabled')
                          : localize('com_ui_tars_users_disabled')}
                      </Chip>
                    </span>
                    <span className="text-text-secondary mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs">
                      <span className="font-mono">
                        {config.ldap_server_address}:{config.ldap_server_port}
                      </span>
                      <span>
                        {localize('com_ui_tars_sso_last_sync')} {lastSync || '—'}
                      </span>
                    </span>
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  {config.ldap_enable_whitelist && (
                    <Chip
                      tone="info"
                      className="mr-2"
                      leading={<ShieldCheck className="size-3.5 shrink-0" aria-hidden />}
                    >
                      {localize('com_ui_tars_sso_whitelist_badge', { count: whitelistCount })}
                    </Chip>
                  )}
                  <Button variant="outline" size="sm" onClick={startImport}>
                    <DownloadCloud className="text-accent-primary size-4" aria-hidden />
                    {localize('com_ui_tars_sso_import')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setScheduling(config)}
                    aria-label={localize('com_ui_tars_sso_schedule')}
                    title={localize('com_ui_tars_sso_schedule')}
                  >
                    <CalendarClock
                      className="size-4 text-[rgb(var(--pwc-info-cyan))]"
                      aria-hidden
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setEditing(config)}
                    aria-label={localize('com_ui_edit')}
                    title={localize('com_ui_edit')}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <MoreActions
                    menuId={`tars-sso-actions-${config.id}`}
                    onUnlink={() => setUnlinking(config)}
                    onDelete={() => setDeleting(config)}
                  />
                </div>
              </div>

              {expanded && (
                <div className="border-border-light space-y-4 border-t p-4">
                  <div className="grid gap-3 lg:grid-cols-2">
                    <DetailSection
                      icon={Server}
                      title={localize('com_ui_tars_sso_section_connection')}
                      rows={[
                        {
                          label: localize('com_ui_tars_sso_base_dn'),
                          value: config.ldap_base_dn ?? '',
                          mono: true,
                        },
                        {
                          label: localize('com_ui_tars_sso_admin_dn'),
                          value: config.ldap_admin_dn ?? '',
                          mono: true,
                        },
                        {
                          label: localize('com_ui_tars_sso_search_attribute'),
                          value: config.ldap_search_attribute ?? '',
                          mono: true,
                        },
                      ]}
                    />
                    <DetailSection
                      icon={Users}
                      title={localize('com_ui_tars_sso_section_accounts')}
                      rows={[
                        {
                          label: localize('com_ui_tars_sso_group_source'),
                          value: groupSourceLabel(config.ldap_group_attribute),
                        },
                        {
                          label: localize('com_ui_tars_sso_whitelist_enable'),
                          value: (
                            <Chip tone={config.ldap_enable_whitelist ? 'info' : 'neutral'}>
                              {config.ldap_enable_whitelist
                                ? localize('com_ui_yes')
                                : localize('com_ui_no')}
                            </Chip>
                          ),
                        },
                        {
                          label: localize('com_ui_tars_sso_whitelist_count_label'),
                          value: String(whitelistCount),
                        },
                        { label: localize('com_ui_tars_sso_last_sync'), value: lastSync },
                      ]}
                    />
                  </div>
                  <WhitelistPanel config={config} />
                </div>
              )}
            </div>
          );
        })}

      {(creating || editing != null) && (
        <SsoConfigModal
          key={editing?.id ?? 'create'}
          config={editing ?? undefined}
          onOpenChange={(open) => {
            if (!open) {
              setCreating(false);
              setEditing(null);
            }
          }}
        />
      )}

      {scheduling != null && (
        <SyncScheduleModal
          config={scheduling}
          onOpenChange={(open) => !open && setScheduling(null)}
        />
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_sso_delete')}
            showCloseButton={true}
            className="w-11/12 max-w-md"
            main={
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_sso_delete_confirm', {
                  name: deleting.ldap_name || deleting.ldap_server_address || deleting.id,
                })}
              </p>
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

      {previewingImport != null && (
        <ImportPreviewModal
          config={previewingImport}
          nodes={importTreeMutation.data?.nodes ?? []}
          summary={importTreeMutation.data?.summary}
          isLoading={importTreeMutation.isLoading}
          onNext={() => {
            setImportEnableUsers(true);
            setImporting(previewingImport);
            setPreviewingImport(null);
          }}
          onOpenChange={(open) => !open && setPreviewingImport(null)}
        />
      )}

      {importing != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setImporting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_sso_import')}
            showCloseButton={true}
            className="w-11/12 max-w-md"
            main={
              <div className="space-y-3">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_sso_import_confirm')}
                </p>
                <Alert variant="warning">
                  {importTotal != null
                    ? localize('com_ui_tars_sso_import_whole_count', { count: importTotal })
                    : localize('com_ui_tars_sso_import_whole')}
                </Alert>
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_sso_import_group_source', {
                    source: groupSourceLabel(importing.ldap_group_attribute),
                  })}
                </p>
                <div className="flex items-center gap-2">
                  <Switch
                    id="tars-sso-import-enable"
                    aria-label={localize('com_ui_tars_sso_import_enable')}
                    checked={importEnableUsers}
                    onCheckedChange={setImportEnableUsers}
                  />
                  <label htmlFor="tars-sso-import-enable" className="text-text-primary text-sm">
                    {localize('com_ui_tars_sso_import_enable')}
                  </label>
                </div>
              </div>
            }
            buttons={
              <Button
                variant="submit"
                onClick={() =>
                  importMutation.mutate({
                    id: importing.id,
                    enableUsers: importEnableUsers,
                  })
                }
                disabled={importMutation.isLoading}
              >
                {importMutation.isLoading ? <Spinner /> : localize('com_ui_tars_sso_import_run')}
              </Button>
            }
          />
        </OGDialog>
      )}

      {unlinking != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setUnlinking(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_sso_unlink')}
            showCloseButton={true}
            className="w-11/12 max-w-md"
            main={
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_sso_unlink_confirm')}
              </p>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() => unlinkMutation.mutate(unlinking.id)}
                disabled={unlinkMutation.isLoading}
              >
                {unlinkMutation.isLoading ? <Spinner /> : localize('com_ui_tars_sso_unlink_run')}
              </Button>
            }
          />
        </OGDialog>
      )}
    </Card>
  );
}
