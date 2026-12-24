import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { Checkbox, useToastContext } from '@librechat/client';
import type {
  TTarsDatasetFileSystemLink,
  TTarsDatasetLimits,
  TTarsDataSecurityLevel,
  TTarsDocument,
} from 'librechat-data-provider';
import type { EditValue } from './FileSystemEditDialog';
import type { DownloadSettings } from './Download';
import {
  useCancelTarsFileSystemImportMutation,
  useImportTarsFileSystemMutation,
  useRebuildTarsFileSystemMutation,
  useRefreshTarsFileSystemMutation,
  useTarsFileSystemSourcesQuery,
  useReprocessTarsFileSystemMutation,
  useUnlinkTarsFileSystemMutation,
} from '~/data-provider';
import {
  DOC_STATUS,
  formatDate,
  isCanceling,
  matchesName,
  recordedChunk,
  fileSystemLabel,
  boundFolderLabel,
  fileSystemStatusMeta,
  syncResultToast,
  recordedChunkLabel,
} from './helpers';
import { hasDates, rangeLabel, recordedRange } from './dates';
import FileSystemImportDialog from './FileSystemImportDialog';
import FileSystemEditDialog from './FileSystemEditDialog';
import GroupDocumentsDialog from './GroupDocumentsDialog';
import Pagination, { usePagination } from '../Pagination';
import DownloadDialog, { DownloadChip } from './Download';
import { relayedError, relayedStatus } from '../helpers';
import { formatDateTime } from '../../Users/helpers';
import LevelDialog, { LevelChip } from './Level';
import ConfirmDialog from './ConfirmDialog';
import GroupActions from './GroupActions';
import StatusBadge from './StatusBadge';
import SyncDialog from './SyncDialog';
import { useLocalize } from '~/hooks';
import Toolbar from './Toolbar';
import { cn } from '~/utils';

/**
 * The tick box and name stay at the start and the actions at the end while a narrow
 * screen scrolls the columns between them. Sticky cells need a background of their own.
 */
const STICKY_START = 'sticky left-0 z-10';
const STICKY_NAME = 'sticky left-10 z-10';
const STICKY_END = 'sticky right-0 z-10';
const ROW_BG = 'bg-surface-primary group-hover:bg-surface-hover';

/** A sync toast that says more than the counts stays up long enough to read. */
const SYNC_LONG_TOAST_MS = 12000;

/**
 * The document groups a knowledge base pulls from file servers.
 *
 * A group is removed as a whole by unlinking it, one at a time or several at
 * once through pwc_tars' batch delete. Rows are selected by
 * `dataset_file_system_id`, which is what both unlink paths take.
 */
export default function FileSystemsTab({
  knowledgeBaseId,
  links,
  documents,
  levels,
  downloads,
  limits,
  locale,
  onRefresh,
  isRefreshing,
  onBatchUnlink,
  isBatchUnlinking,
  onViewChunks,
}: {
  knowledgeBaseId: string;
  links: TTarsDatasetFileSystemLink[];
  documents: TTarsDocument[];
  levels: TTarsDataSecurityLevel[];
  downloads: DownloadSettings;
  limits: TTarsDatasetLimits;
  locale: string;
  onRefresh: () => void;
  isRefreshing: boolean;
  onBatchUnlink: (associationIds: string[]) => void;
  isBatchUnlinking: boolean;
  onViewChunks: (document: TTarsDocument) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmingBatch, setConfirmingBatch] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [unlinking, setUnlinking] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [canceling, setCanceling] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [syncing, setSyncing] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [reprocessingGroup, setReprocessingGroup] = useState<TTarsDatasetFileSystemLink | null>(
    null,
  );
  const [rebuilding, setRebuilding] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [viewingLink, setViewing] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [editing, setEditing] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [leveling, setLeveling] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [levelingSelected, setLevelingSelected] = useState(false);
  const [downloading, setDownloading] = useState<TTarsDatasetFileSystemLink | null>(null);
  const [downloadingSelected, setDownloadingSelected] = useState(false);

  const visible = useMemo(
    () =>
      links.filter((link) =>
        matchesName(`${fileSystemLabel(link)} ${link.directory_path ?? ''}`, search),
      ),
    [links, search],
  );

  /**
   * The file servers behind the bindings, for the whole-source path and the
   * connection shown alongside each group. Listed only while this knowledge
   * base is still allowed to use them, so a binding may find none.
   */
  const sourcesQuery = useTarsFileSystemSourcesQuery(knowledgeBaseId);
  const sourcesById = useMemo(
    () => new Map((sourcesQuery.data ?? []).map((source) => [source.id, source])),
    [sourcesQuery.data],
  );

  /** The listed copy carries the group's current state; the opened one only says which group. */
  const viewing = links.find((link) => link.id === viewingLink?.id) ?? viewingLink;

  /** A group pwc_tars saved without a name goes by its file server, then its folder. */
  const titleOf = (link: TTarsDatasetFileSystemLink): string => {
    const source = sourcesById.get(link.dataset_file_system_id);
    return (
      fileSystemLabel(link).trim() || source?.name || boundFolderLabel(link, source?.path, localize)
    );
  };

  /** The filtered list is what gets paged, so a search resets to page one
   *  by way of the clamp rather than by a separate effect. */
  const paged = usePagination(visible);

  /** A refetch can drop a group a background unlink finished, so stale ticks never count. */
  const selectedIds = useMemo(() => {
    const linked = new Set(links.map((link) => link.id));
    return selected.filter((id) => linked.has(id));
  }, [links, selected]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));

  const allSelected =
    paged.rows.length > 0 && paged.rows.every((link) => selectedIds.includes(link.id));

  /**
   * How many of the group's documents finished. pwc_tars ingests on a
   * background thread, so a freshly imported group sits well short of its total
   * for a while — showing both numbers is what makes that legible.
   */
  const progress = useMemo(() => {
    const counts = new Map<string, { done: number; total: number }>();
    documents.forEach((doc) => {
      const groupId = doc.dataset_file_system_to_knowledge_base_id;
      if (groupId == null || groupId === '') {
        return;
      }
      const entry = counts.get(groupId) ?? { done: 0, total: 0 };
      entry.total += 1;
      if (doc.status === DOC_STATUS.completed) {
        entry.done += 1;
      }
      counts.set(groupId, entry);
    });
    return counts;
  }, [documents]);

  const onError = () =>
    showToast({ message: localize('com_ui_tars_admin_error'), status: 'error' });

  /**
   * pwc_tars answers once every file is downloaded, so the toast can say what
   * the sync did. A timeout leaves it running there: the dialog closes and the
   * toast says to refresh later rather than reporting a failure.
   */
  const refreshMutation = useRefreshTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: (result, requested) => {
      const { message, status } = syncResultToast(result, requested, localize);
      const isLong = status === 'warning' || message.includes('\n');
      showToast({ message, status, ...(isLong ? { duration: SYNC_LONG_TOAST_MS } : {}) });
      setSyncing(null);
    },
    onError: (error) => {
      if (relayedStatus(error) === 504) {
        showToast({ message: localize('com_ui_tars_kb_ds_sync_timeout'), status: 'warning' });
        setSyncing(null);
        return;
      }
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      });
    },
  });

  const reprocessMutation = useReprocessTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_reprocess_started'), status: 'success' });
      setReprocessingGroup(null);
    },
    onError,
  });

  const unlinkMutation = useUnlinkTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: () =>
      showToast({ message: localize('com_ui_tars_kb_ds_unlinked'), status: 'success' }),
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  /** pwc_tars answers once everything has stopped; the row shows the removal until it is gone. */
  const cancelMutation = useCancelTarsFileSystemImportMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_ds_cancel_started'), status: 'success' });
      setCanceling(null);
      setViewing(null);
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const rebuildMutation = useRebuildTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_ds_rebuild_started'), status: 'success' });
      setRebuilding(null);
    },
    onError,
  });

  /**
   * Editing re-imports through the same endpoint as an import, with the
   * association's id. The dialogs close at once and the request carries on, so
   * this stays up here where it is not unmounted with them.
   */
  const editMutation = useImportTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: ({ background }) =>
      showToast({
        message: localize(
          background ? 'com_ui_tars_kb_ds_import_background' : 'com_ui_tars_kb_ds_edit_done',
        ),
        status: 'success',
      }),
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_kb_ds_edit_failed'),
        status: 'error',
      }),
  });

  const confirmEdit = (
    link: TTarsDatasetFileSystemLink,
    { folder, dates, syncAll, files }: EditValue,
  ) => {
    /** The association keeps the chunking it was imported with; each file carries its own. */
    const { chunkSize, overlap } = recordedChunk(link);
    showToast({ message: localize('com_ui_tars_kb_ds_edit_started'), status: 'info' });
    setEditing(null);
    setViewing(null);
    editMutation.mutate({
      fileSystemId: link.dataset_file_system_id,
      data: {
        name: fileSystemLabel(link),
        existingAssociationId: link.id,
        syncAll,
        uploadOnly: link.is_upload_only === true,
        chunkSize,
        overlap,
        ...dates,
        selectedFolder: folder,
        files,
      },
    });
  };

  /** A rebuild reads the source again, so files outside the group's dates do not come back. */
  const rebuildNote = (link: TTarsDatasetFileSystemLink): string => {
    const note = localize('com_ui_tars_kb_ds_rebuild_note');
    const range = recordedRange(link);
    return hasDates(range)
      ? `${note}\n${localize('com_ui_tars_kb_ds_rebuild_dated', { 0: rangeLabel(range, localize) })}`
      : note;
  };

  const isBusy =
    refreshMutation.isLoading ||
    reprocessMutation.isLoading ||
    rebuildMutation.isLoading ||
    editMutation.isLoading ||
    unlinkMutation.isLoading;

  return (
    <div className="space-y-3">
      <Toolbar
        search={search}
        onSearchChange={setSearch}
        onRefresh={onRefresh}
        isRefreshing={isRefreshing}
        selectedCount={selectedIds.length}
        onBatchLevel={() => setLevelingSelected(true)}
        onBatchDownload={downloads.loaded ? () => setDownloadingSelected(true) : undefined}
        onBatchDelete={() => setConfirmingBatch(true)}
        batchDeleteLabel={localize('com_ui_tars_kb_ds_batch_unlink')}
        addLabel={localize('com_ui_tars_kb_ds_import_group')}
        onAdd={() => setShowImport(true)}
      />

      {visible.length === 0 ? (
        <p className="text-text-secondary py-12 text-center text-sm">
          {localize(
            links.length === 0 ? 'com_ui_tars_kb_ds_no_groups' : 'com_ui_tars_kb_ds_no_match',
          )}
        </p>
      ) : (
        <div className="border-border-light overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[52rem] border-collapse text-sm">
            <thead className="bg-surface-secondary">
              <tr className="text-text-secondary text-left whitespace-nowrap">
                <th className={cn(STICKY_START, 'bg-surface-secondary w-10 px-3 py-2')}>
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(checked) =>
                      setSelected(checked === true ? paged.rows.map((link) => link.id) : [])
                    }
                    aria-label={localize('com_ui_tars_kb_ds_select_all')}
                  />
                </th>
                <th
                  className={cn(
                    STICKY_NAME,
                    'bg-surface-secondary w-[26%] min-w-[11rem] px-3 py-2 font-medium',
                  )}
                >
                  {localize('com_ui_tars_kb_ds_name')}
                </th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_status')}</th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_level')}</th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_download_tab')}</th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_ds_progress')}</th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_kb_ds_sync_mode')}</th>
                <th className="px-3 py-2 font-medium">
                  {localize('com_ui_tars_kb_ds_created_at')}
                </th>
                <th
                  className={cn(
                    STICKY_END,
                    'bg-surface-secondary px-3 py-2 text-right font-medium',
                  )}
                >
                  {localize('com_ui_actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((link) => {
                const counts = progress.get(link.id) ?? { done: 0, total: 0 };
                const source = sourcesById.get(link.dataset_file_system_id);
                const folder = boundFolderLabel(link, source?.path, localize);
                const label = fileSystemLabel(link).trim();
                const title = titleOf(link);
                let where = '';
                if (label) {
                  where = [source?.name, folder].filter(Boolean).join(' · ');
                } else if (source?.name) {
                  where = folder;
                }
                return (
                  <tr key={link.id} className="group border-border-light border-t">
                    <td className={cn(STICKY_START, ROW_BG, 'px-3 py-1.5')}>
                      <Checkbox
                        checked={selectedIds.includes(link.id)}
                        onCheckedChange={() => toggle(link.id)}
                        aria-label={localize('com_ui_tars_kb_ds_select_item', {
                          0: title,
                        })}
                      />
                    </td>
                    <td className={cn(STICKY_NAME, ROW_BG, 'max-w-0 px-3 py-1.5')}>
                      <button
                        type="button"
                        onClick={() => setViewing(link)}
                        className="text-text-primary block w-full truncate text-left font-medium hover:underline"
                        title={localize('com_ui_tars_kb_ds_view')}
                      >
                        {title}
                      </button>
                      {where !== '' && (
                        <span className="text-text-secondary block truncate text-xs" title={where}>
                          {where}
                        </span>
                      )}
                    </td>
                    <td className={cn(ROW_BG, 'px-3 py-1.5')}>
                      <StatusBadge meta={fileSystemStatusMeta(link)} />
                    </td>
                    <td className={cn(ROW_BG, 'px-3 py-1.5')}>
                      <LevelChip levels={levels} levelId={link.data_security_level_id} />
                    </td>
                    <td className={cn(ROW_BG, 'px-3 py-1.5')}>
                      <DownloadChip settings={downloads} own={downloads.groups.get(link.id)} />
                    </td>
                    <td
                      className={cn(
                        ROW_BG,
                        'text-text-secondary px-3 py-1.5 whitespace-nowrap tabular-nums',
                      )}
                    >
                      {counts.done} / {counts.total}
                    </td>
                    <td className={cn(ROW_BG, 'text-text-secondary px-3 py-1.5 whitespace-nowrap')}>
                      {link.is_sync_all === true ? (
                        <span className="block">{localize('com_ui_tars_kb_ds_sync_all')}</span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1"
                          title={localize('com_ui_tars_kb_ds_sync_selected_hint')}
                        >
                          {localize('com_ui_tars_kb_ds_sync_selected')}
                          <Info className="size-3.5" aria-hidden />
                          <span className="sr-only">
                            {localize('com_ui_tars_kb_ds_sync_selected_hint')}
                          </span>
                        </span>
                      )}
                      <span className="text-text-tertiary block text-xs tabular-nums">
                        {recordedChunkLabel(link, localize)}
                      </span>
                    </td>
                    <td
                      className={cn(ROW_BG, 'text-text-secondary px-3 py-1.5 whitespace-nowrap')}
                      title={formatDateTime(link.created_at, locale)}
                    >
                      {formatDate(link.created_at, locale)}
                    </td>
                    <td className={cn(STICKY_END, ROW_BG, 'px-3 py-1.5')}>
                      <GroupActions
                        menuId={`tars-group-actions-${link.id}`}
                        isBusy={isBusy}
                        isCanceling={isCanceling(link)}
                        downloadsReady={downloads.loaded}
                        onView={() => setViewing(link)}
                        onSync={() => setSyncing(link)}
                        onSetLevel={() => setLeveling(link)}
                        onSetDownload={() => setDownloading(link)}
                        onReprocess={() => setReprocessingGroup(link)}
                        onRebuild={() => setRebuilding(link)}
                        onCancelImport={() => setCanceling(link)}
                        onUnlink={() => setUnlinking(link)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {visible.length > 0 && <Pagination state={paged} />}

      {showImport && (
        <FileSystemImportDialog
          knowledgeBaseId={knowledgeBaseId}
          documents={documents}
          levels={levels}
          limits={limits}
          onClose={() => setShowImport(false)}
        />
      )}

      {leveling != null && (
        <LevelDialog
          knowledgeBaseId={knowledgeBaseId}
          levels={levels}
          name={titleOf(leveling)}
          targets={{ fileSystemAssociationIds: [leveling.id] }}
          currentLevelId={leveling.data_security_level_id ?? null}
          note={localize('com_ui_tars_kb_level_group_note')}
          onClose={() => setLeveling(null)}
        />
      )}

      {levelingSelected && (
        <LevelDialog
          knowledgeBaseId={knowledgeBaseId}
          levels={levels}
          name={localize('com_ui_tars_kb_level_selected', { 0: String(selectedIds.length) })}
          targets={{ fileSystemAssociationIds: selectedIds }}
          note={localize('com_ui_tars_kb_level_group_note')}
          onSaved={() => setSelected([])}
          onClose={() => setLevelingSelected(false)}
        />
      )}

      {downloading != null && (
        <DownloadDialog
          knowledgeBaseId={knowledgeBaseId}
          targetType="file_system_association"
          targetIds={[downloading.id]}
          name={titleOf(downloading)}
          current={downloads.groups.get(downloading.id) ?? null}
          note={localize('com_ui_tars_kb_dl_group_note')}
          onClose={() => setDownloading(null)}
        />
      )}

      {downloadingSelected && (
        <DownloadDialog
          knowledgeBaseId={knowledgeBaseId}
          targetType="file_system_association"
          targetIds={selectedIds}
          name={localize('com_ui_tars_kb_level_selected', { 0: String(selectedIds.length) })}
          note={localize('com_ui_tars_kb_dl_group_note')}
          onSaved={() => setSelected([])}
          onClose={() => setDownloadingSelected(false)}
        />
      )}

      {confirmingBatch && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_batch_unlink')}
          message={localize('com_ui_tars_kb_ds_batch_unlink_confirm', {
            0: String(selectedIds.length),
          })}
          note={localize('com_ui_tars_kb_ds_unlink_note')}
          confirmLabel={localize('com_ui_tars_kb_ds_unlink')}
          destructive
          isBusy={isBatchUnlinking}
          onConfirm={() => {
            onBatchUnlink(selectedIds);
            setSelected([]);
            setConfirmingBatch(false);
          }}
          onClose={() => setConfirmingBatch(false)}
        />
      )}

      {canceling != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_cancel_import')}
          message={localize('com_ui_tars_kb_ds_cancel_confirm', {
            0: titleOf(canceling),
            1: String(progress.get(canceling.id)?.done ?? 0),
            2: String(progress.get(canceling.id)?.total ?? 0),
          })}
          note={localize('com_ui_tars_kb_ds_cancel_note')}
          confirmLabel={localize('com_ui_tars_kb_ds_cancel_action')}
          destructive
          isBusy={cancelMutation.isLoading}
          onConfirm={() =>
            cancelMutation.mutate({
              fileSystemId: canceling.dataset_file_system_id,
              associationId: canceling.id,
            })
          }
          onClose={() => setCanceling(null)}
        />
      )}

      {unlinking != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_unlink')}
          message={localize('com_ui_tars_kb_ds_unlink_confirm', { 0: titleOf(unlinking) })}
          note={localize('com_ui_tars_kb_ds_unlink_note')}
          confirmLabel={localize('com_ui_tars_kb_ds_unlink')}
          destructive
          isBusy={unlinkMutation.isLoading}
          onConfirm={() => {
            showToast({ message: localize('com_ui_tars_kb_ds_unlink_started'), status: 'info' });
            unlinkMutation.mutate({
              fileSystemId: unlinking.dataset_file_system_id,
              associationId: unlinking.id,
            });
            setUnlinking(null);
            setViewing(null);
          }}
          onClose={() => setUnlinking(null)}
        />
      )}

      {syncing != null && (
        <SyncDialog
          link={syncing}
          limits={limits}
          isBusy={refreshMutation.isLoading}
          onConfirm={(params) =>
            refreshMutation.mutate({
              fileSystemId: syncing.dataset_file_system_id,
              associationId: syncing.id,
              ...params,
            })
          }
          onClose={() => setSyncing(null)}
        />
      )}

      {reprocessingGroup != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_reprocess_group')}
          message={localize('com_ui_tars_kb_ds_reprocess_group_confirm', {
            0: titleOf(reprocessingGroup),
          })}
          confirmLabel={localize('com_ui_tars_kb_ds_reprocess_group')}
          isBusy={reprocessMutation.isLoading}
          onConfirm={() =>
            reprocessMutation.mutate({
              fileSystemId: reprocessingGroup.dataset_file_system_id,
              associationId: reprocessingGroup.id,
            })
          }
          onClose={() => setReprocessingGroup(null)}
        />
      )}

      {rebuilding != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_rebuild')}
          message={localize('com_ui_tars_kb_ds_rebuild_confirm', {
            0: titleOf(rebuilding),
          })}
          note={rebuildNote(rebuilding)}
          confirmLabel={localize('com_ui_tars_kb_ds_rebuild')}
          destructive
          isBusy={rebuildMutation.isLoading}
          onConfirm={() => {
            const { chunkSize, overlap } = recordedChunk(rebuilding);
            rebuildMutation.mutate({
              fileSystemId: rebuilding.dataset_file_system_id,
              associationId: rebuilding.id,
              chunkSize,
              overlap,
            });
          }}
          onClose={() => setRebuilding(null)}
        />
      )}

      {editing != null && (
        <FileSystemEditDialog
          knowledgeBaseId={knowledgeBaseId}
          documents={documents}
          link={editing}
          limits={limits}
          onConfirm={(value) => confirmEdit(editing, value)}
          onClose={() => setEditing(null)}
        />
      )}

      {viewing != null && (
        <GroupDocumentsDialog
          knowledgeBaseId={knowledgeBaseId}
          link={viewing}
          source={sourcesById.get(viewing.dataset_file_system_id) ?? null}
          documents={documents}
          levels={levels}
          downloads={downloads}
          locale={locale}
          isGroupBusy={isBusy}
          onSync={() => setSyncing(viewing)}
          onEdit={() => setEditing(viewing)}
          onReprocessGroup={() => setReprocessingGroup(viewing)}
          onRebuild={() => setRebuilding(viewing)}
          onCancelImport={() => setCanceling(viewing)}
          onUnlink={() => setUnlinking(viewing)}
          onViewChunks={onViewChunks}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
