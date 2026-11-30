import { useId, useMemo, useState } from 'react';
import { CheckCircle2, FolderInput } from 'lucide-react';
import { Alert, Button, FilterInput, Spinner } from '@librechat/client';
import type { TTarsFileProtocol, TTarsFileSystemConnectionTest } from 'librechat-data-provider';
import { breadcrumbOf, groupPathLabel, groupPathBlocker } from './helpers';
import { FileNames, FolderChips, LocationBar } from './Browse';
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
        <div className="min-w-0 flex-1">
          <LocationBar
            label={localize('com_ui_tars_fs_location')}
            disabled={reading}
            steps={crumbs.map((crumb) => ({
              key: crumb.path,
              name: crumb.name,
              onOpen: () => onNavigate(crumb.path),
            }))}
          />
        </div>
        {isGroupPath ? (
          <span className="text-status-success flex items-center gap-1.5 text-xs font-medium">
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
            <FolderInput className="text-accent-primary size-4" aria-hidden />
            {localize('com_ui_tars_fs_set_group_path')}
          </Button>
        )}
      </div>

      {blocker != null && (
        <Alert variant="warning" role="note">
          {localize(
            blocker === 'smb_share'
              ? 'com_ui_tars_fs_blocked_smb_share'
              : 'com_ui_tars_fs_blocked_nfs_export',
          )}
        </Alert>
      )}

      {reading && (
        <p role="status" className="text-text-secondary flex items-center gap-1.5 text-xs">
          <Spinner className="size-3.5" />
          {localize('com_ui_tars_fs_reading_folder', { 0: location })}
        </p>
      )}

      {!reading && unreadable && (
        <Alert variant="warning" role="note">
          {localize(
            blocker == null
              ? 'com_ui_tars_fs_unreadable_can_set'
              : 'com_ui_tars_fs_unreadable_folder',
          )}
        </Alert>
      )}

      {!reading && listing != null && (
        <>
          {folders.length > 0 ? (
            <FolderChips
              label={localize('com_ui_tars_fs_subfolders')}
              folders={folders.map((path) => ({
                key: path,
                name: listedExports ? path : path.slice(path.lastIndexOf('/') + 1),
                title: path,
              }))}
              onOpen={onNavigate}
            />
          ) : (
            <p className="text-text-tertiary text-xs">{localize('com_ui_tars_fs_no_subfolders')}</p>
          )}
          {folderCount > folders.length && (
            <Alert variant="warning" role="note">
              {localize('com_ui_tars_fs_folders_truncated', {
                0: String(folders.length),
                1: String(folderCount),
              })}
            </Alert>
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
                <FileNames label={localize('com_ui_tars_fs_file_name')} names={files} />
              )}
              {fileCount > (listing.files?.length ?? 0) && (
                <Alert variant="warning" role="note">
                  {localize('com_ui_tars_fs_files_truncated', {
                    0: String(listing.files?.length ?? 0),
                    1: String(fileCount),
                  })}
                </Alert>
              )}
            </div>
          )}
        </>
      )}

      <Alert variant="info" role="note">
        {localize('com_ui_tars_fs_browse_hint')}
      </Alert>
    </div>
  );
}
