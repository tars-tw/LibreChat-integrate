import { Alert, Button, OGDialog, OGDialogTemplate, Spinner } from '@librechat/client';

/**
 * One confirmation prompt, shared by every destructive dataset action.
 *
 * The dataset tabs have a dozen of these between them; keeping the markup in
 * one place is what stops them drifting apart.
 */
export default function ConfirmDialog({
  title,
  message,
  note,
  confirmLabel,
  destructive,
  isBusy,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  /** An extra consequence worth spelling out, shown in a bordered block; a line break starts another. */
  note?: string;
  confirmLabel: string;
  destructive?: boolean;
  isBusy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !isBusy && onClose()}>
      <OGDialogTemplate
        title={title}
        className="w-11/12 max-w-md"
        showCloseButton={true}
        main={
          <div className="space-y-2">
            <p className="text-text-secondary text-sm break-words">{message}</p>
            {note != null && (
              <Alert
                variant={destructive === true ? 'warning' : 'neutral'}
                role="note"
                className="whitespace-pre-line"
              >
                {note}
              </Alert>
            )}
          </div>
        }
        buttons={
          <Button
            variant={destructive === true ? 'destructive' : 'submit'}
            onClick={onConfirm}
            disabled={isBusy}
          >
            {isBusy ? <Spinner className="size-4" /> : confirmLabel}
          </Button>
        }
      />
    </OGDialog>
  );
}
