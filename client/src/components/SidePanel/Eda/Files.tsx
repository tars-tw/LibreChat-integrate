import { useContext, useRef, useState } from 'react';
import { dataService } from 'librechat-data-provider';
import { Download, FolderOpen, Paperclip, Upload } from 'lucide-react';
import { Button, EmptyState, Spinner, TooltipAnchor, useToastContext } from '@librechat/client';
import type { TTarsEdaFile } from 'librechat-data-provider';
import {
  useTarsEdaFilesQuery,
  useDeleteTarsEdaFileMutation,
  useUploadTarsEdaFilesMutation,
} from '~/data-provider';
import { failureMessage, formatDateTime, formatSize, saveBlob } from './shared';
import { ErrorCard, PanelContent } from '~/components/ui';
import { useFileHandling, useLocalize } from '~/hooks';
import ConfirmDelete from './ConfirmDelete';
import { ChatContext } from '~/Providers';
import ListSkeleton from './Skeleton';

/** The types a chat takes from the library as the file itself; anything else goes as plain bytes. */
const MIME_TYPES: Record<string, string> = { pdf: 'application/pdf' };

const mimeTypeOf = (filename: string): string =>
  MIME_TYPES[filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()] ??
  'application/octet-stream';

/** Puts a library file on the open chat's composer, as if it had just been picked from disk. */
function AttachToChat({ file }: { file: TTarsEdaFile }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { handleFiles } = useFileHandling();
  const [isAttaching, setIsAttaching] = useState(false);

  const attach = async () => {
    setIsAttaching(true);
    try {
      const blob = await dataService.downloadTarsEdaFile(file.id, file.agent_id);
      const picked = new File([blob], file.filename, { type: mimeTypeOf(file.filename) });
      if (await handleFiles([picked])) {
        showToast({
          message: localize('com_ui_tars_eda_file_attached', { name: file.filename }),
          status: 'success',
        });
      }
    } catch (failure) {
      showToast({
        message: failureMessage(failure, localize('com_ui_tars_eda_error_download')),
        status: 'error',
      });
    } finally {
      setIsAttaching(false);
    }
  };

  return (
    <TooltipAnchor
      description={localize('com_ui_tars_eda_file_attach')}
      side="top"
      render={
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={localize('com_ui_tars_eda_file_attach')}
          disabled={isAttaching}
          onClick={attach}
        >
          {isAttaching ? (
            <Spinner className="size-4" />
          ) : (
            <Paperclip className="size-4" aria-hidden="true" />
          )}
        </Button>
      }
    />
  );
}

function FileCard({ file }: { file: TTarsEdaFile }) {
  const localize = useLocalize();
  /** The panel also opens where no chat is on screen; there is nothing to attach to then. */
  const hasChat = useContext(ChatContext) != null;
  const { showToast } = useToastContext();
  const { mutate: deleteFile, isLoading: isDeleting } = useDeleteTarsEdaFileMutation();

  const download = async () => {
    try {
      saveBlob(await dataService.downloadTarsEdaFile(file.id, file.agent_id), file.filename);
    } catch (failure) {
      showToast({
        message: failureMessage(failure, localize('com_ui_tars_eda_error_download')),
        status: 'error',
      });
    }
  };

  const remove = () =>
    deleteFile(file, {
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
        <p className="text-text-primary min-w-0 text-sm font-medium break-words">{file.filename}</p>
        <div className="flex shrink-0 items-center gap-0.5">
          {hasChat && <AttachToChat file={file} />}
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
          {file.can_delete && (
            <ConfirmDelete
              label={localize('com_ui_tars_eda_file_delete')}
              message={localize('com_ui_tars_eda_file_delete_confirm', { name: file.filename })}
              disabled={isDeleting}
              onConfirm={remove}
            />
          )}
        </div>
      </div>
      <p className="text-text-tertiary mt-1 text-xs">
        {[formatSize(file.size), file.created_by_name, formatDateTime(file.created_at)]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

/** 電路圖檔案庫: the brain's shared schematic files, which the conversion and the rules screens read. */
export default function Files({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const { data = [], isLoading, isError, isFetching, refetch } = useTarsEdaFilesQuery(ownerId);
  const { mutate: upload, isLoading: isUploading } = useUploadTarsEdaFilesMutation(ownerId);

  const onPick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) {
      return;
    }
    upload(files, {
      onSuccess: (result) =>
        showToast({
          message: localize('com_ui_tars_eda_files_uploaded', {
            saved: result.saved.length,
            kept: result.already_kept.length,
          }),
          status: 'success',
        }),
      onError: (failure) =>
        showToast({
          message: failureMessage(failure, localize('com_ui_tars_eda_error_upload')),
          status: 'error',
        }),
    });
  };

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
    <>
      <div className="shrink-0 px-3 pb-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          aria-label={localize('com_ui_tars_eda_files_upload')}
          onChange={onPick}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full"
          disabled={isUploading}
          onClick={() => inputRef.current?.click()}
        >
          {isUploading ? (
            <Spinner className="size-4" />
          ) : (
            <Upload className="size-4" aria-hidden="true" />
          )}
          {localize('com_ui_tars_eda_files_upload')}
        </Button>
      </div>
      <PanelContent
        isLoading={isLoading}
        skeleton={<ListSkeleton />}
        isEmpty={data.length === 0}
        empty={
          <EmptyState
            icon={FolderOpen}
            title={localize('com_ui_tars_eda_files_empty_title')}
            description={localize('com_ui_tars_eda_files_empty')}
          />
        }
        className="px-3 pb-3"
      >
        <div className="space-y-2" role="list" aria-label={localize('com_ui_tars_eda_files')}>
          {data.map((file) => (
            <div key={file.id} role="listitem">
              <FileCard file={file} />
            </div>
          ))}
        </div>
      </PanelContent>
    </>
  );
}
