import { OGDialog, OGDialogTemplate, useToastContext } from '@librechat/client';
import { useDeleteSkillFileMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

/** Asks before one of the skill's files is deleted, which cannot be undone. */
export default function Remove({
  skillId,
  path,
  onClose,
  onRemoved,
}: {
  skillId: string;
  /** The file being asked about, or null while none is. */
  path: string | null;
  onClose: () => void;
  onRemoved: (path: string) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const remove = useDeleteSkillFileMutation({
    onSuccess: (_response, variables) => {
      showToast({ status: 'success', message: localize('com_ui_skill_file_deleted') });
      onRemoved(variables.relativePath);
    },
    onError: () => {
      showToast({ status: 'error', message: localize('com_ui_skill_file_delete_error') });
    },
  });
  return (
    <OGDialog open={path != null} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        showCloseButton={false}
        title={localize('com_ui_delete')}
        className="max-w-[28.125rem]"
        main={
          <p className="text-text-primary text-start text-sm wrap-anywhere">
            {localize('com_ui_skill_file_delete_confirm', { 0: path ?? '' })}
          </p>
        }
        selection={{
          selectHandler: () => {
            if (path != null) {
              remove.mutate({ skillId, relativePath: path });
            }
            onClose();
          },
          selectClasses:
            'bg-surface-destructive hover:bg-surface-destructive-hover transition-colors duration-200 text-text-on-status',
          selectText: localize('com_ui_delete'),
        }}
      />
    </OGDialog>
  );
}
