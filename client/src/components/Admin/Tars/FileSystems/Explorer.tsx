import { useId, useMemo, useState } from 'react';
import { Button, FilterInput, Spinner } from '@librechat/client';
import { CheckCircle2, ChevronRight, Folder, FolderInput } from 'lucide-react';
import type { TTarsFileProtocol, TTarsFileSystemConnectionTest } from 'librechat-data-provider';
import { breadcrumbOf, groupPathLabel, groupPathBlocker } from './helpers';
import { useLocalize } from '~/hooks';

/** Where a folder named in `parent`'s listing lives, as a full path. */
const childPath = (parent: string, name: string): string =>
  parent === '/' ? `/${name}` : `${parent}/${name}`;

/**
 * Browses a file server one folder at a time.
 *
 * Every folder is read on its own when it is opened (`onNavigate` tests it),
 * so a share holding tens of thousands of files answers as fast as an empty
 * one. Moving around never changes the group: the folder on screen becomes
 * the group path only through "Use as group path", which stays offered when a
 * folder could not be read — a slow or locked folder can still be the path.
 */
export default function Explorer({
  protocol,
  location,
  listedExports,
  listing,
  reading,
  unreadable,
  groupPath,
  onNavigate,
  onSetGroupPath,
}: {
  protocol: TTarsFileProtocol;
  /** The folder on screen, as a full path. */
  location: string;
  /** The folder is NFS's export list rather than a folder. */
  listedExports: boolean;
  /** What reading the folder found; absent while it is read or when it could not be. */
  listing?: TTarsFileSystemConnectionTest;
  reading: boolean;
  /** The folder could not be read; the reason is shown with the test result. */
  unreadable: boolean;
  /** The folder the form would save. */
  groupPath: string;
  onNavigate: (path: string) => void;
  onSetGroupPath: (path: string) => void;
}) {
  const localize = useLocalize();
  const [filter, setFilter] = useState('');
  const filterId = useId();

  const folders = useMemo(() => {
    if (listing == null) {
      return [];
    }
    return listedExports
      ? (listing.exports ?? [])
      : (listing.folders ?? []).map((name) => childPath(location, name));
  }, [listing, listedExports, location]);

  const needle = filter.trim().toLowerCase();
  const files = useMemo(() => {
    const names = listedExports ? [] : (listing?.files ?? []);
    return needle === '' ? names : names.filter((name) => name.toLowerCase().includes(needle));
  }, [listing, listedExports, needle]);

  const blocker = groupPathBlocker(protocol, location, listedExports);
  /** A new SMB or NFS group starts with no path, which reads as `/` but is not a place it can live. */
  const isGroupPath = blocker == null && groupPathLabel(location) === groupPathLabel(groupPath);
  const crumbs = breadcrumbOf(location);
  const fileCount = listing?.fileCount ?? files.length;
  const folderCount = listing?.folderCount ?? folders.length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav
          aria-label={localize('com_ui_tars_fs_location')}
          className="flex min-w-0 flex-wrap items-center gap-0.5 text-sm"
        >
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <span key={crumb.path} className="flex min-w-0 items-center gap-0.5">
                {index > 0 && <ChevronRight className="text-text-tertiary size-3.5" aria-hidden />}
                {last ? (
                  <span className="text-text-primary font-medium break-all" aria-current="page">
                    {crumb.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={reading}
                    onClick={() => onNavigate(crumb.path)}
                    className="text-text-secondary hover:text-text-primary break-all hover:underline"
                  >
                    {crumb.name}
                  </button>
                )}
              </span>
            );
          })}
        </nav>
        {isGroupPath ? (
          <span className="text-text-secondary flex items-center gap-1.5 text-xs">
            <CheckCircle2 className="size-4" aria-hidden />
            {localize('com_ui_tars_fs_is_group_path')}
          </span>
        ) : (
          <Button
            variant="outline"
            size="compact"
            disabled={blocker != null}
            onClick={() => onSetGroupPath(location)}
          >
            <FolderInput className="size-4" aria-hidden />
            {localize('com_ui_tars_fs_set_group_path')}
          </Button>
        )}
      </div>

      {blocker != null && (
        <p className="text-text-secondary text-xs">
          {localize(
            blocker === 'smb_share'
              ? 'com_ui_tars_fs_blocked_smb_share'
              : 'com_ui_tars_fs_blocked_nfs_export',
          )}
        </p>
      )}

      {reading && (
        <p role="status" className="text-text-secondary flex items-center gap-1.5 text-xs">
          <Spinner className="size-3.5" />
          {localize('com_ui_tars_fs_reading_folder', { 0: location })}
        </p>
      )}

      {!reading && unreadable && (
        <p className="text-text-secondary text-xs">
          {localize(
            blocker == null
              ? 'com_ui_tars_fs_unreadable_can_set'
              : 'com_ui_tars_fs_unreadable_folder',
          )}
        </p>
      )}

      {!reading && listing != null && (
        <>
          {folders.length > 0 ? (
            <ul
              className="flex flex-wrap gap-1.5"
              aria-label={localize('com_ui_tars_fs_subfolders')}
            >
              {folders.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    onClick={() => onNavigate(path)}
                    className="border-border-light hover:bg-surface-hover text-text-primary flex max-w-[18rem] items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                    title={path}
                  >
                    <Folder className="text-text-secondary size-3.5 shrink-0" aria-hidden />
                    <span className="truncate">
                      {listedExports ? path : path.slice(path.lastIndexOf('/') + 1)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-tertiary text-xs">{localize('com_ui_tars_fs_no_subfolders')}</p>
          )}
          {folderCount > folders.length && (
            <p className="text-text-tertiary text-xs">
              {localize('com_ui_tars_fs_folders_truncated', {
                0: String(folders.length),
                1: String(folderCount),
              })}
            </p>
          )}

          {!listedExports && (
            <div className="space-y-2">
              <FilterInput
                inputId={filterId}
                label={localize('com_ui_tars_fs_search_file')}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                surface="dialog"
              />
              {files.length === 0 ? (
                <p className="text-text-tertiary text-xs">
                  {localize('com_ui_tars_fs_no_files_here')}
                </p>
              ) : (
                <ul
                  aria-label={localize('com_ui_tars_fs_file_name')}
                  className="border-border-light max-h-56 divide-y overflow-y-auto rounded-md border text-xs"
                >
                  {files.map((name) => (
                    <li key={name} className="text-text-primary truncate px-3 py-1" title={name}>
                      {name}
                    </li>
                  ))}
                </ul>
              )}
              {fileCount > (listing.files?.length ?? 0) && (
                <p className="text-text-tertiary text-xs">
                  {localize('com_ui_tars_fs_files_truncated', {
                    0: String(listing.files?.length ?? 0),
                    1: String(fileCount),
                  })}
                </p>
              )}
            </div>
          )}
        </>
      )}

      <p className="text-text-secondary text-xs">{localize('com_ui_tars_fs_browse_hint')}</p>
    </div>
  );
}
