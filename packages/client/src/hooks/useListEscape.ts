import { useEffect, useRef } from 'react';

type Owner = Element | null | undefined;

/**
 * Lets Escape close an open list without closing the dialog around it.
 *
 * A Radix dialog listens for Escape on the document and marks the event handled so it can stay
 * open while a popup is up, and an Ariakit list skips an event already marked, so inside a dialog
 * neither one moved. Listening on the window runs ahead of both: the list closes, and the event
 * still reaches the dialog marked handled, so it stays open. `owners` are the elements whose focus
 * makes the Escape this list's (its trigger, its popover); focus on the page body counts too.
 */
export default function useListEscape(
  open: boolean,
  hide: () => void,
  owners: () => Owner[],
): void {
  const latest = useRef({ hide, owners });
  latest.current = { hide, owners };

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) {
        return;
      }
      const target = event.target instanceof Node ? event.target : null;
      const owned =
        target == null ||
        target === target.ownerDocument?.body ||
        latest.current.owners().some((owner) => owner?.contains(target) === true);
      if (!owned) {
        return;
      }
      event.preventDefault();
      latest.current.hide();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);
}
