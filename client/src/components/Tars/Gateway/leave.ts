/** Leaves this page, replacing it in the history so Back does not return to a spent code. */
export function leaveFor(url: string): void {
  window.location.replace(url);
}
