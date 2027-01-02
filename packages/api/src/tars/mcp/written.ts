/** The arguments the model wrote, by the copy of them a tool call sends its files in. */
const written = new WeakMap<object, Record<string, unknown>>();

export function noteTarsMcpWrittenArguments(
  sent: Record<string, unknown>,
  args: Record<string, unknown>,
): void {
  written.set(sent, args);
}

/**
 * The arguments the model wrote for a call whose sent arguments carry files; undefined for any
 * other call. An MCP App's view is saved with the chat along with its call's arguments, where a
 * file's content would be kept for good, or be too large and cost the call its view.
 */
export const writtenTarsMcpArguments = (
  sent: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined => (sent ? written.get(sent) : undefined);
