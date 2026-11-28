import { useState } from 'react';
import {
  Label,
  Button,
  OGDialog,
  TrashIcon,
  TooltipAnchor,
  OGDialogTrigger,
  OGDialogTemplate,
} from '@librechat/client';
import { useLocalize } from '~/hooks';

/** A row's delete button, which asks once before it runs. */
export default function ConfirmDelete({
  label,
  message,
  disabled,
  onConfirm,
}: {
  /** What the button deletes, for the tooltip and the dialog title. */
  label: string;
  message: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);

  return (
    <OGDialog open={open} onOpenChange={setOpen}>
      <OGDialogTrigger asChild>
        <TooltipAnchor
          description={label}
          side="top"
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={disabled}
              aria-label={label}
              onClick={() => setOpen(true)}
            >
              <TrashIcon className="size-4" aria-hidden="true" />
            </Button>
          }
        />
      </OGDialogTrigger>
      <OGDialogTemplate
        showCloseButton={false}
        title={label}
        className="w-11/12 max-w-lg"
        main={<Label className="block text-start text-sm font-medium">{message}</Label>}
        selection={{
          selectHandler: () => {
            onConfirm();
            setOpen(false);
          },
          selectClasses:
            'bg-surface-destructive text-text-on-status hover:bg-surface-destructive-hover',
          selectText: localize('com_ui_delete'),
        }}
      />
    </OGDialog>
  );
}
