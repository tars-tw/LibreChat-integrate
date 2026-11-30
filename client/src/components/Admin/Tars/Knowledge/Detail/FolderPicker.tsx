import { Alert, Spinner } from '@librechat/client';
import { FolderChips, LocationBar } from '../../FileSystems/Browse';
import { useTarsFileSystemFolderQuery } from '~/data-provider';
import { fileListingError, folderTrail } from './helpers';
import { useLocalize } from '~/hooks';

const childOf = (parent: string, name: string): string =>
  parent === '' ? name : `${parent}/${name}`;

/**
 * Chooses the folder a binding reads, one level at a time from the group's own
 * path: the folder on screen is the one bound, `''` being the whole group.
 * `folder` is written the way pwc_tars writes import paths, so it goes to the
 * import unchanged. Each level is read on its own, so a share of any size
 * answers in seconds.
 */
export default function FolderPicker({
  knowledgeBaseId,
  fileSystemId,
  folder,
  onChange,
}: {
  knowledgeBaseId: string;
  fileSystemId: string;
  folder: string;
  onChange: (folder: string) => void;
}) {
  const localize = useLocalize();
  const query = useTarsFileSystemFolderQuery(knowledgeBaseId, fileSystemId, folder);
  const reading = query.data;
  const trail = folderTrail(reading?.rootFolder ?? '', folder);
  const label = trail.map((step) => step.name).join('/');
  const folders = reading?.folders ?? [];

  const levels = () => {
    if (query.isLoading) {
      return (
        <p role="status" className="text-text-secondary flex items-center gap-1.5 text-xs">
          <Spinner className="size-3.5" />
          {localize('com_ui_tars_fs_reading_folder', {
            0: label === '' ? localize('com_ui_tars_kb_ds_whole_source') : label,
          })}
        </p>
      );
    }
    if (query.isError || reading == null) {
      return <Alert variant="error">{fileListingError(query.error, localize)}</Alert>;
    }
    if (folders.length === 0) {
      return (
        <p className="text-text-tertiary text-xs">{localize('com_ui_tars_fs_no_subfolders')}</p>
      );
    }
    return (
      <>
        <FolderChips
          label={localize('com_ui_tars_fs_subfolders')}
          folders={folders.map((name) => ({ key: childOf(reading.folder, name), name }))}
          onOpen={onChange}
        />
        {reading.folderCount > folders.length && (
          <Alert variant="warning" role="note">
            {localize('com_ui_tars_fs_folders_truncated', {
              0: String(folders.length),
              1: String(reading.folderCount),
            })}
          </Alert>
        )}
      </>
    );
  };

  return (
    <div className="space-y-2">
      <LocationBar
        label={localize('com_ui_tars_fs_location')}
        steps={[{ name: localize('com_ui_tars_kb_ds_whole_source'), folder: '' }, ...trail].map(
          (step) => ({ key: step.folder, name: step.name, onOpen: () => onChange(step.folder) }),
        )}
      />
      {levels()}
      <Alert variant="info" role="note">
        {folder !== ''
          ? localize('com_ui_tars_kb_ds_folder_bound_hint', { 0: label })
          : localize('com_ui_tars_kb_ds_whole_source_hint')}
      </Alert>
    </div>
  );
}
