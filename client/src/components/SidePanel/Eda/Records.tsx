import { FileArchive, Download } from 'lucide-react';
import { dataService } from 'librechat-data-provider';
import { Button, EmptyState, TooltipAnchor, useToastContext } from '@librechat/client';
import type { TTarsEdaRecord } from 'librechat-data-provider';
import { useDeleteTarsEdaRecordMutation, useTarsEdaRecordsQuery } from '~/data-provider';
import { baseName, failureMessage, formatDateTime, saveBlob } from './shared';
import { ErrorCard, PanelContent } from '~/components/ui';
import ConfirmDelete from './ConfirmDelete';
import { useLocalize } from '~/hooks';
import ListSkeleton from './Skeleton';

function RecordCard({ record }: { record: TTarsEdaRecord }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { mutate: deleteRecord, isLoading: isDeleting } = useDeleteTarsEdaRecordMutation();
  const name = baseName(record.source_pdf_path) || localize('com_ui_tars_eda_record_unnamed');
  const pages = record.page_indices?.length
    ? record.page_indices.map((index) => index + 1).join(', ')
    : localize('com_ui_tars_eda_record_all_pages');
  const stats = record.result_stats;

  const download = async () => {
    try {
      saveBlob(await dataService.downloadTarsEdaRecord(record.id, record.agent_id), `${name}.zip`);
    } catch (failure) {
      showToast({
        message: failureMessage(failure, localize('com_ui_tars_eda_error_download')),
        status: 'error',
      });
    }
  };

  const remove = () =>
    deleteRecord(record, {
      onSuccess: () => showToast({ message: localize('com_ui_deleted'), status: 'success' }),
      onError: (failure) =>
        showToast({
          message: failureMessage(failure, localize('com_ui_tars_eda_error_delete')),
          status: 'error',
        }),
    });

  return (
    <div className="border-border-light bg-surface-secondary rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-text-primary min-w-0 text-sm font-medium break-words">{name}</p>
        <div className="flex shrink-0 items-center gap-0.5">
          {record.result_zip_path && (
            <TooltipAnchor
              description={localize('com_ui_tars_eda_download')}
              side="top"
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={localize('com_ui_tars_eda_download')}
                  onClick={download}
                >
                  <Download className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          )}
          {record.can_delete === true && (
            <ConfirmDelete
              label={localize('com_ui_tars_eda_record_delete')}
              message={localize('com_ui_tars_eda_record_delete_confirm')}
              disabled={isDeleting}
              onConfirm={remove}
            />
          )}
        </div>
      </div>
      <p className="text-text-secondary mt-1 text-xs">
        {localize('com_ui_tars_eda_record_pages', { pages })}
      </p>
      {stats && (
        <p className="text-text-secondary text-xs">
          {localize('com_ui_tars_eda_record_stats', {
            instances: stats.instances ?? 0,
            resolved: stats.resolved ?? 0,
            unresolved: stats.unresolved ?? 0,
          })}
        </p>
      )}
      {stats?.recognition && (
        <p className="text-text-secondary text-xs break-words">{stats.recognition}</p>
      )}
      {record.error_summary && (
        <p className="text-text-destructive mt-1 text-xs break-words">{record.error_summary}</p>
      )}
      <p className="text-text-tertiary mt-1 text-xs">
        {[record.created_by_name, formatDateTime(record.created_at)].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}

/** 轉換紀錄: every schematic-to-netlist run of the brain the user may see. */
export default function Records({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { data = [], isLoading, isError, isFetching, refetch } = useTarsEdaRecordsQuery(ownerId);

  if (isError) {
    return (
      <div className="p-3">
        <ErrorCard
          message={
            <>
              <strong>{localize('com_ui_tars_eda_error_load_title')}</strong>
              <p>{localize('com_ui_tars_eda_error_load')}</p>
            </>
          }
          action={{
            label: localize('com_ui_retry'),
            disabled: isFetching,
            onClick: () => refetch(),
          }}
        />
      </div>
    );
  }

  return (
    <PanelContent
      isLoading={isLoading}
      skeleton={<ListSkeleton />}
      isEmpty={data.length === 0}
      empty={
        <EmptyState
          icon={FileArchive}
          title={localize('com_ui_tars_eda_records_empty_title')}
          description={localize('com_ui_tars_eda_records_empty')}
        />
      }
      className="px-3 pb-3"
    >
      <div className="space-y-2" role="list" aria-label={localize('com_ui_tars_eda_records')}>
        {data.map((record) => (
          <div key={record.id} role="listitem">
            <RecordCard record={record} />
          </div>
        ))}
      </div>
    </PanelContent>
  );
}
