import { Spinner } from '@librechat/client';
import { ChevronRight, Folder } from 'lucide-react';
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
      return (
        <p className="text-text-destructive text-xs">{fileListingError(query.error, localize)}</p>
      );
    }
    if (folders.length === 0) {
      return (
        <p className="text-text-tertiary text-xs">{localize('com_ui_tars_fs_no_subfolders')}</p>
      );
    }
    return (
      <>
        <ul className="flex flex-wrap gap-1.5" aria-label={localize('com_ui_tars_fs_subfolders')}>
          {folders.map((name) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => onChange(childOf(reading.folder, name))}
                className="border-border-light hover:bg-surface-hover text-text-primary flex max-w-[18rem] items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                title={name}
              >
                <Folder className="text-text-secondary size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{name}</span>
              </button>
            </li>
          ))}
        </ul>
        {reading.folderCount > folders.length && (
          <p className="text-text-tertiary text-xs">
            {localize('com_ui_tars_fs_folders_truncated', {
              0: String(folders.length),
              1: String(reading.folderCount),
            })}
          </p>
        )}
      </>
    );
  };

  return (
    <div className="space-y-2">
      <nav
        aria-label={localize('com_ui_tars_fs_location')}
        className="flex min-w-0 flex-wrap items-center gap-0.5 text-sm"
      >
        {[{ name: localize('com_ui_tars_kb_ds_whole_source'), folder: '' }, ...trail].map(
          (step, index, steps) => (
            <span key={step.folder} className="flex min-w-0 items-center gap-0.5">
              {index > 0 && <ChevronRight className="text-text-tertiary size-3.5" aria-hidden />}
              {index === steps.length - 1 ? (
                <span className="text-text-primary font-medium break-all" aria-current="page">
                  {step.name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onChange(step.folder)}
                  className="text-text-secondary hover:text-text-primary break-all hover:underline"
                >
                  {step.name}
                </button>
              )}
            </span>
          ),
        )}
      </nav>
      {levels()}
      <p className={`text-xs ${folder !== '' ? 'text-accent-primary' : 'text-text-secondary'}`}>
        {folder !== ''
          ? localize('com_ui_tars_kb_ds_folder_bound_hint', { 0: label })
          : localize('com_ui_tars_kb_ds_whole_source_hint')}
      </p>
    </div>
  );
}
