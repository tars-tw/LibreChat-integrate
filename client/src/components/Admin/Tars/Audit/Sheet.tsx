import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button, OGDialog, OGDialogTitle, OGDialogContent } from '@librechat/client';
import type { ReactNode } from 'react';
import { useLocalize } from '~/hooks';

/**
 * A panel that slides in from the right over the report, the audit pages' way
 * of opening one item without losing the list: full width on a phone, a
 * reading width beside the list on a wide screen. The body scrolls on its own
 * and starts at the top again whenever `scrollKey` changes. Dialogs opened from
 * inside it stack on it.
 */
export default function Sheet({
  title,
  onClose,
  actions,
  meta,
  footer,
  scrollKey,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  /** Buttons beside the close button, e.g. back or previous and next. */
  actions?: ReactNode;
  /** A line under the title. */
  meta?: ReactNode;
  footer?: ReactNode;
  scrollKey?: unknown;
  children: ReactNode;
}) {
  const localize = useLocalize();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current != null) {
      scrollRef.current.scrollTop = 0;
    }
  }, [scrollKey]);

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogContent
        bare
        showCloseButton={false}
        aria-describedby={undefined}
        className="inset-y-0 right-0 flex w-full sm:max-w-2xl lg:max-w-4xl"
      >
        <div className="bg-surface-dialog border-border-light motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:fade-in-0 flex h-full w-full flex-col border-l shadow-lg duration-200">
          <header className="border-border-light shrink-0 space-y-3 border-b px-4 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <OGDialogTitle className="min-w-0 flex-1 truncate text-lg font-semibold">
                {title}
              </OGDialogTitle>
              <div className="flex shrink-0 items-center gap-1">
                {actions}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={localize('com_ui_close')}
                  title={localize('com_ui_close')}
                  onClick={onClose}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
            {meta}
          </header>
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {children}
          </div>
          {footer != null && (
            <footer className="border-border-light text-text-secondary flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs sm:px-6">
              {footer}
            </footer>
          )}
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
