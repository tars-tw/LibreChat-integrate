import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { TTarsFileSystemSource } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { groupPathLabel, knowledgeBaseNames, usesHostName } from './helpers';
import { useGrantedNames } from '../Sources/HiddenGrants';
import { useLocalize } from '~/hooks';

/** Read-only view of a document group, including what the table has no room for. */
export default function FileSystemDetails({
  fileSystem,
  knowledgeBaseNamesById,
  onClose,
}: {
  fileSystem: TTarsFileSystemSource;
  knowledgeBaseNamesById: Map<string, string>;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const names = useGrantedNames(
    knowledgeBaseNames(fileSystem.allowed_km_ids ?? [], knowledgeBaseNamesById),
    fileSystem,
  );

  const row = (labelKey: TranslationKeys, value: string) => (
    <div className="grid grid-cols-3 gap-3 py-1.5">
      <dt className="text-text-secondary">{localize(labelKey)}</dt>
      <dd className="text-text-primary col-span-2 break-words">{value === '' ? '—' : value}</dd>
    </div>
  );

  const listRow = (labelKey: TranslationKeys, values: string[]) => (
    <div className="grid grid-cols-3 gap-3 py-1.5">
      <dt className="text-text-secondary">{localize(labelKey)}</dt>
      <dd className="text-text-primary col-span-2">
        {values.length === 0 ? (
          '—'
        ) : (
          <ul className="space-y-0.5">
            {values.map((value) => (
              <li key={value} className="break-words">
                {value}
              </li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={fileSystem.name}
        showCloseButton={true}
        showCancelButton={false}
        className="w-11/12 max-w-lg"
        main={
          <dl className="divide-border-light divide-y text-sm">
            {row('com_ui_description', fileSystem.description ?? '')}
            {row('com_ui_tars_fs_protocol', fileSystem.mount_type ?? '')}
            {row('com_ui_tars_fs_host', fileSystem.host ?? '')}
            {usesHostName(fileSystem.mount_type as never) &&
              row('com_ui_tars_fs_server_name', fileSystem.host_name ?? '')}
            {row('com_ui_tars_fs_port', String(fileSystem.port ?? ''))}
            {row('com_ui_tars_fs_path', groupPathLabel(fileSystem.path))}
            {listRow('com_ui_tars_db_allowed_kbs', names)}
            {row(
              'com_ui_tars_users_status',
              localize(
                fileSystem.status === 0
                  ? 'com_ui_tars_db_status_disabled'
                  : 'com_ui_tars_db_status_enabled',
              ),
            )}
            {row('com_ui_tars_db_created_at', fileSystem.created_at ?? '')}
            {row('com_ui_tars_db_updated_at', fileSystem.updated_at ?? '')}
          </dl>
        }
        buttons={
          <Button variant="outline" onClick={onClose}>
            {localize('com_ui_close')}
          </Button>
        }
      />
    </OGDialog>
  );
}
