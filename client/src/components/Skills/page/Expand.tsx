import { useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogClose,
  OGDialogContent,
  OGDialogTitle,
  TooltipAnchor,
} from '@librechat/client';
import type { ReactNode } from 'react';
import { Required } from '~/components/Workspace/Page/Field';
import { useLocalize } from '~/hooks';

/** The id of the line under an expanded field, for the field to name in `aria-describedby`. */
export const expandedNoteId = (fieldId: string): string => `${fieldId}-note`;

/** A button that opens a skill's field in a window of its own, with room for long text. The
 *  window edits the same form value as the field it came from, so closing it keeps every
 *  edit and saves nothing. */
export default function Expand({
  fieldId,
  labelId,
  label,
  required = false,
  readOnly = false,
  error,
  hint,
  tip,
  actions,
  footer,
  children,
}: {
  /** The expanded field's own id, where focus starts. */
  fieldId: string;
  /** The label of the field on the page, which tells one expand button from another. */
  labelId: string;
  label: string;
  required?: boolean;
  readOnly?: boolean;
  error?: string;
  /** Shown under the field while there is no error. */
  hint?: string;
  /** What the button says, when the field is not an editor. */
  tip?: string;
  /** Controls beside the title. */
  actions?: ReactNode;
  /** Buttons in place of the one that closes the window. */
  footer?: ReactNode;
  /** The expanded field. */
  children: ReactNode;
}) {
  const localize = useLocalize();
  const name = tip ?? localize('com_ui_expand_editor');
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <TooltipAnchor
        description={name}
        render={
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => setOpen(true)}
            aria-label={name}
            aria-describedby={labelId}
            className="shrink-0"
          >
            <Maximize2
              className="text-surface-submit h-4 w-4"
              strokeWidth={1.75}
              aria-hidden={true}
            />
          </Button>
        }
      />
      <OGDialog open={open} onOpenChange={setOpen} triggerRef={triggerRef}>
        <OGDialogContent
          className="flex h-[85vh] max-h-[85vh] w-11/12 max-w-6xl flex-col gap-4"
          showCloseButton={false}
          /* Start in the field, not in the controls beside the title. */
          onOpenAutoFocus={(event) => {
            const field = document.getElementById(fieldId);
            if (field != null) {
              event.preventDefault();
              field.focus();
            }
          }}
        >
          <div className="flex min-h-9 items-center justify-between gap-3">
            <OGDialogTitle className="min-w-0 truncate text-start text-2xl font-semibold">
              {label}
              {required && <Required />}
            </OGDialogTitle>
            {actions}
          </div>
          {children}
          <div className="flex items-center justify-between gap-3">
            <p
              id={expandedNoteId(fieldId)}
              role={error != null ? 'alert' : undefined}
              className={
                error != null
                  ? 'text-status-error min-w-0 text-xs'
                  : 'text-text-secondary min-w-0 text-xs'
              }
            >
              {error ?? hint}
            </p>
            {footer ?? (
              <OGDialogClose asChild>
                <Button type="button" className="shrink-0">
                  {localize(readOnly ? 'com_ui_close' : 'com_ui_done')}
                </Button>
              </OGDialogClose>
            )}
          </div>
        </OGDialogContent>
      </OGDialog>
    </>
  );
}
