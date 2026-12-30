import { useMemo, useState } from 'react';
import {
  Input,
  Button,
  Checkbox,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import {
  Search,
  Pencil,
  Unlink,
  RotateCw,
  Download,
  RotateCcw,
  RefreshCcw,
  CircleStop,
} from 'lucide-react';
import type {
  TTarsDocument,
  TTarsDataSecurityLevel,
  TTarsFileSystemSource,
  TTarsDatasetFileSystemLink,
} from 'librechat-data-provider';
import type { DownloadSettings } from './Download';
import type { TranslationKeys } from '~/hooks';
import {
  DOC_STATUS,
  formatCount,
  matchesName,
  isCanceling,
  docStatusMeta,
  fileSystemLabel,
  boundFolderLabel,
  recordedChunkLabel,
} from './helpers';
import {
  useDeleteTarsDocumentMutation,
  useReprocessTarsDocumentMutation,
  useRetryTarsStuckDocumentMutation,
} from '~/data-provider';
import DocumentDetailsDialog from './DocumentDetailsDialog';
import Pagination, { usePagination } from '../Pagination';
import GroupScheduleSection from './GroupScheduleSection';
import { useLocalize, useTarsAdminAccess } from '~/hooks';
import DownloadDialog, { DownloadChip } from './Download';
import DocumentRowActions from './DocumentRowActions';
import { formatDateTime } from '../../Users/helpers';
import { rangeLabel, recordedRange } from './dates';
import LevelDialog, { LevelChip } from './Level';
import ConfirmDialog from './ConfirmDialog';
import RenameDialog from './RenameDialog';
import DocStatus from './DocStatus';

/** Every filterable status, worst-first so the files most worth a look sort to the top. */
const STATUS_FILTERS = [
  DOC_STATUS.failed,
  DOC_STATUS.processing,
  DOC_STATUS.uploaded,
  DOC_STATUS.completed,
] as const;
const STATUS_PRIORITY: Record<number, number> = Object.fromEntries(
  STATUS_FILTERS.map((status, index) => [status, index]),
);

/**
 * Every document one document group brought in, with the group-level actions
 * pwc_tars keeps on this same screen rather than the outer table: sync from
 * source, reprocess what has not finished, cancel the import and unlink. They share
 * pwc_tars' own confirmation flow with the outer table's icons — this dialog
 * only asks for it, the caller owns the mutation and the confirm dialog.
 */
export default function GroupDocumentsDialog({
  knowledgeBaseId,
  link,
  source,
  documents,
  levels,
  downloads,
  locale,
  isGroupBusy,
  onSync,
  onReprocessGroup,
  onRebuild,
  onEdit,
  onCancelImport,
  onUnlink,
  onViewChunks,
  onClose,
}: {
  knowledgeBaseId: string;
  link: TTarsDatasetFileSystemLink;
  /** The file server behind the group; `null` once this knowledge base may no longer use it. */
  source: TTarsFileSystemSource | null;
  documents: TTarsDocument[];
  levels: TTarsDataSecurityLevel[];
  downloads: DownloadSettings;
  locale: string;
  isGroupBusy: boolean;
  onSync: () => void;
  onReprocessGroup: () => void;
  onRebuild: () => void;
  onEdit: () => void;
  onCancelImport: () => void;
  onUnlink: () => void;
  onViewChunks: (document: TTarsDocument) => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { isTarsAdmin } = useTarsAdminAccess();
  const { showToast } = useToastContext();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<TTarsDocument | null>(null);
  const [deleting, setDeleting] = useState<TTarsDocument | null>(null);
  const [reprocessing, setReprocessing] = useState<TTarsDocument | null>(null);
  const [details, setDetails] = useState<TTarsDocument | null>(null);
  const [leveling, setLeveling] = useState<TTarsDocument | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [downloading, setDownloading] = useState<TTarsDocument | null>(null);
  const [downloadingSelected, setDownloadingSelected] = useState(false);

  const canceling = isCanceling(link);

  const groupDocuments = useMemo(
    () => documents.filter((doc) => doc.dataset_file_system_to_knowledge_base_id === link.id),
    [documents, link.id],
  );

  const counts = useMemo(() => {
    const byStatus = new Map<number, number>();
    groupDocuments.forEach((doc) => byStatus.set(doc.status, (byStatus.get(doc.status) ?? 0) + 1));
    return byStatus;
  }, [groupDocuments]);

  /** Once everything is in, unlinking says better what removing the group does. */
  const isUnfinished =
    canceling ||
    link.is_importing === true ||
    counts.has(DOC_STATUS.uploaded) ||
    counts.has(DOC_STATUS.processing);

  const visible = useMemo(() => {
    const sorted = [...groupDocuments].sort(
      (a, b) => (STATUS_PRIORITY[a.status] ?? 99) - (STATUS_PRIORITY[b.status] ?? 99),
    );
    const scoped =
      statusFilter === null ? sorted : sorted.filter((doc) => doc.status === statusFilter);
    return scoped.filter((doc) => matchesName(doc.filename, search));
  }, [groupDocuments, statusFilter, search]);

  const paged = usePagination(visible);

  /** A refetch can drop a file a sync removed, so stale ticks never count. */
  const selectedIds = useMemo(() => {
    const inGroup = new Set(groupDocuments.map((doc) => doc.id));
    return selected.filter((id) => inGroup.has(id));
  }, [groupDocuments, selected]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));

  const allSelected =
    paged.rows.length > 0 && paged.rows.every((doc) => selectedIds.includes(doc.id));

  const onError = () =>
    showToast({ message: localize('com_ui_tars_admin_error'), status: 'error' });

  const deleteMutation = useDeleteTarsDocumentMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_ds_deleted'), status: 'success' });
      setDeleting(null);
    },
    onError,
  });

  const reprocessMutation = useReprocessTarsDocumentMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_reprocess_started'), status: 'success' });
      setReprocessing(null);
    },
    onError,
  });

  const retryStuckOneMutation = useRetryTarsStuckDocumentMutation(knowledgeBaseId, {
    onSuccess: (data) =>
      showToast({
        message: data.message || localize('com_ui_tars_kb_retry_stuck_success'),
        status: 'success',
      }),
    onError,
  });

  /** What pwc_tars' detail view shows for a group: where it reads from and how it imports. */
  const binding: { labelKey: TranslationKeys; value: string }[] = [
    {
      labelKey: 'com_ui_tars_kb_ds_file_server',
      value: source?.name ?? '—',
    },
    { labelKey: 'com_ui_tars_fs_protocol', value: source?.mount_type ?? '—' },
    { labelKey: 'com_ui_tars_fs_host', value: source?.host ?? '—' },
    { labelKey: 'com_ui_tars_fs_port', value: source?.port != null ? String(source.port) : '—' },
    {
      labelKey: 'com_ui_tars_kb_ds_bind_folder',
      value: boundFolderLabel(link, source?.path, localize),
    },
    {
      labelKey: 'com_ui_tars_kb_ds_sync_mode',
      value: [
        localize(
          link.is_sync_all === true
            ? 'com_ui_tars_kb_ds_sync_all'
            : 'com_ui_tars_kb_ds_sync_selected',
        ),
        link.is_upload_only === true ? localize('com_ui_tars_kb_ds_upload_only') : null,
      ]
        .filter(Boolean)
        .join(' · '),
    },
    {
      labelKey: 'com_ui_tars_kb_ds_modified',
      value: rangeLabel(recordedRange(link), localize),
    },
    {
      labelKey: 'com_ui_tars_kb_ds_chunk_settings',
      value: recordedChunkLabel(link, localize),
    },
  ];

  const statusBadge = (status: number | null, label: string, count: number) => {
    const active = statusFilter === status;
    const className =
      status === null ? 'bg-surface-tertiary text-text-secondary' : docStatusMeta(status).className;
    return (
      <button
        type="button"
        onClick={() => setStatusFilter((prev) => (prev === status ? null : status))}
        className={`rounded-full px-2.5 py-1 text-xs whitespace-nowrap transition-shadow ${className} ${
          active ? 'ring-text-primary/40 ring-2 ring-inset' : ''
        }`}
      >
        {label}: {count}
      </button>
    );
  };

  return (
    <>
      <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
        <OGDialogTemplate
          title={localize('com_ui_tars_kb_ds_group_documents', {
            0: `${fileSystemLabel(link).trim() || source?.name || ''} · ${boundFolderLabel(link, source?.path, localize)}`,
          })}
          className="w-11/12 md:max-w-6xl"
          showCloseButton={true}
          showCancelButton={false}
          mainClassName="min-w-0"
          main={
            <div className="max-h-[75vh] min-w-0 space-y-4 overflow-y-auto pr-1">
              <section
                aria-label={localize('com_ui_tars_kb_ds_binding')}
                className="border-border-light rounded-lg border p-3"
              >
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  {binding.map(({ labelKey, value }) => (
                    <div key={labelKey} className="min-w-0">
                      <dt className="text-text-secondary text-xs">{localize(labelKey)}</dt>
                      <dd className="text-text-primary truncate" title={value}>
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:max-w-xs">
                  <Search
                    className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                    aria-hidden
                  />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={localize('com_ui_tars_kb_ds_search')}
                    aria-label={localize('com_ui_tars_kb_ds_search')}
                    className="pl-9"
                  />
                </div>
                {downloads.loaded && selectedIds.length > 0 && (
                  <Button variant="outline" onClick={() => setDownloadingSelected(true)}>
                    <Download className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_dl_set')}
                    <span className="bg-surface-tertiary rounded-full px-1.5 text-xs tabular-nums">
                      {selectedIds.length}
                    </span>
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {statusBadge(null, localize('com_ui_tars_kb_ds_total'), groupDocuments.length)}
                  {statusBadge(
                    DOC_STATUS.completed,
                    localize('com_ui_tars_kb_status_completed'),
                    counts.get(DOC_STATUS.completed) ?? 0,
                  )}
                  {statusBadge(
                    DOC_STATUS.uploaded,
                    localize('com_ui_tars_kb_status_uploaded'),
                    counts.get(DOC_STATUS.uploaded) ?? 0,
                  )}
                  {statusBadge(
                    DOC_STATUS.processing,
                    localize('com_ui_tars_kb_status_processing'),
                    counts.get(DOC_STATUS.processing) ?? 0,
                  )}
                  {statusBadge(
                    DOC_STATUS.failed,
                    localize('com_ui_tars_kb_status_failed'),
                    counts.get(DOC_STATUS.failed) ?? 0,
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isGroupBusy || canceling}
                    onClick={onEdit}
                    className="gap-1.5"
                  >
                    <Pencil className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_ds_edit')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isGroupBusy || canceling}
                    onClick={onSync}
                    className="gap-1.5"
                  >
                    <RefreshCcw className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_ds_sync')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isGroupBusy || canceling}
                    onClick={onReprocessGroup}
                    className="gap-1.5"
                  >
                    <RotateCw className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_ds_reprocess_group')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isGroupBusy || canceling}
                    onClick={onRebuild}
                    className="text-pwc-danger hover:text-pwc-danger gap-1.5"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_ds_rebuild')}
                  </Button>
                </div>
              </div>

              {visible.length === 0 ? (
                <p className="text-text-secondary py-12 text-center text-sm">
                  {localize(
                    groupDocuments.length === 0
                      ? 'com_ui_tars_kb_no_documents'
                      : 'com_ui_tars_kb_ds_no_match',
                  )}
                </p>
              ) : (
                <div className="border-border-light overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[62rem] border-collapse text-sm">
                    <thead className="bg-surface-secondary">
                      <tr className="text-text-secondary text-left whitespace-nowrap">
                        <th className="w-10 px-3 py-2">
                          <Checkbox
                            checked={allSelected}
                            onCheckedChange={(checked) =>
                              setSelected(checked === true ? paged.rows.map((doc) => doc.id) : [])
                            }
                            aria-label={localize('com_ui_tars_kb_ds_select_all')}
                          />
                        </th>
                        <th className="w-[36%] px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_ds_name')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_status')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_level')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_download_tab')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_ds_words')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_tokens')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {localize('com_ui_tars_kb_ds_created_at')}
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          {localize('com_ui_actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.rows.map((doc) => (
                        <tr
                          key={doc.id}
                          className="border-border-light hover:bg-surface-hover border-t"
                        >
                          <td className="px-3 py-1.5">
                            <Checkbox
                              checked={selectedIds.includes(doc.id)}
                              onCheckedChange={() => toggle(doc.id)}
                              aria-label={localize('com_ui_tars_kb_ds_select_item', {
                                0: doc.filename,
                              })}
                            />
                          </td>
                          <td className="max-w-0 px-3 py-1.5">
                            <span className="text-text-primary block truncate" title={doc.filename}>
                              {doc.filename}
                            </span>
                          </td>
                          <td className="px-3 py-1.5">
                            <DocStatus doc={doc} />
                          </td>
                          <td className="px-3 py-1.5">
                            <LevelChip levels={levels} levelId={doc.data_security_level_id} />
                          </td>
                          <td className="px-3 py-1.5">
                            <DownloadChip
                              settings={downloads}
                              own={downloads.documents.get(doc.id)}
                              groupId={link.id}
                            />
                          </td>
                          <td className="text-text-secondary px-3 py-1.5 tabular-nums">
                            {formatCount(doc.word_count)}
                          </td>
                          <td className="text-text-secondary px-3 py-1.5 tabular-nums">
                            {formatCount(doc.tokens)}
                          </td>
                          <td className="text-text-secondary px-3 py-1.5 whitespace-nowrap">
                            {formatDateTime(doc.created_at, locale)}
                          </td>
                          <td className="px-3 py-1.5">
                            <DocumentRowActions
                              doc={doc}
                              isRetryingStuck={retryStuckOneMutation.isLoading}
                              onDetails={() => setDetails(doc)}
                              onViewChunks={() => onViewChunks(doc)}
                              onRename={() => setRenaming(doc)}
                              onSetLevel={() => setLeveling(doc)}
                              onSetDownload={
                                downloads.loaded ? () => setDownloading(doc) : undefined
                              }
                              onReprocess={() => setReprocessing(doc)}
                              onRetryStuck={
                                isTarsAdmin ? () => retryStuckOneMutation.mutate(doc.id) : undefined
                              }
                              onDelete={() => setDeleting(doc)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {visible.length > 0 && <Pagination state={paged} />}

              <GroupScheduleSection knowledgeBaseId={knowledgeBaseId} link={link} />
            </div>
          }
          buttons={
            <div className="flex w-full items-center justify-between">
              <div className="flex flex-wrap gap-2">
                {isUnfinished && (
                  <Button variant="destructive-soft" disabled={canceling} onClick={onCancelImport}>
                    <CircleStop className="size-4" aria-hidden />
                    {localize('com_ui_tars_kb_ds_cancel_import')}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={canceling}
                  onClick={onUnlink}
                  className="text-pwc-danger hover:text-pwc-danger gap-1.5"
                >
                  <Unlink className="size-4" aria-hidden />
                  {localize('com_ui_tars_kb_ds_unlink')}
                </Button>
              </div>

              <Button variant="secondary" onClick={onClose}>
                {localize('com_ui_close')}
              </Button>
            </div>
          }
        />
      </OGDialog>

      {renaming != null && (
        <RenameDialog
          knowledgeBaseId={knowledgeBaseId}
          document={renaming}
          onClose={() => setRenaming(null)}
        />
      )}

      {deleting != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_ds_delete_document')}
          message={localize('com_ui_tars_kb_ds_delete_confirm', { 0: deleting.filename })}
          note={localize('com_ui_tars_kb_ds_delete_warning')}
          confirmLabel={localize('com_ui_delete')}
          destructive
          isBusy={deleteMutation.isLoading}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}

      {reprocessing != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_kb_reprocess')}
          message={localize('com_ui_tars_kb_reprocess_confirm')}
          confirmLabel={localize('com_ui_tars_kb_reprocess')}
          isBusy={reprocessMutation.isLoading}
          onConfirm={() =>
            reprocessMutation.mutate({
              docId: reprocessing.id,
              data: {
                chunkSize: reprocessing.chunk_size ?? undefined,
                overlap: reprocessing.overlap_size ?? undefined,
              },
            })
          }
          onClose={() => setReprocessing(null)}
        />
      )}

      {leveling != null && (
        <LevelDialog
          knowledgeBaseId={knowledgeBaseId}
          levels={levels}
          name={leveling.filename}
          targets={{ documentIds: [leveling.id] }}
          currentLevelId={leveling.data_security_level_id ?? null}
          onClose={() => setLeveling(null)}
        />
      )}

      {downloading != null && (
        <DownloadDialog
          knowledgeBaseId={knowledgeBaseId}
          targetType="document"
          targetIds={[downloading.id]}
          name={downloading.filename}
          current={downloads.documents.get(downloading.id) ?? null}
          onClose={() => setDownloading(null)}
        />
      )}

      {downloadingSelected && (
        <DownloadDialog
          knowledgeBaseId={knowledgeBaseId}
          targetType="document"
          targetIds={selectedIds}
          name={localize('com_ui_tars_kb_level_selected', { 0: String(selectedIds.length) })}
          onSaved={() => setSelected([])}
          onClose={() => setDownloadingSelected(false)}
        />
      )}

      {details != null && (
        <DocumentDetailsDialog
          document={details}
          locale={locale}
          onClose={() => setDetails(null)}
        />
      )}
    </>
  );
}
