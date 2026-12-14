import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';

export interface ToolCallTimeouts {
  timeout?: number;
  maxTotalTimeout?: number;
}

const ignoreProgress = (): void => undefined;

/**
 * Request options for `tools/call`. The SDK sends a `progressToken` only when `onprogress` is set,
 * and a server reports progress only against one, so without it `resetTimeoutOnProgress` never
 * fires and `timeout` caps the whole call. With it, `timeout` bounds the silence between progress
 * notifications and `maxTotalTimeout`, when set, bounds the whole call. A caller's own timeouts
 * win, but one passed as `undefined` keeps the server's rather than erasing it.
 */
export function toolCallRequestOptions(
  timeouts: ToolCallTimeouts,
  options?: RequestOptions,
): RequestOptions {
  return {
    ...options,
    timeout: options?.timeout ?? timeouts.timeout,
    maxTotalTimeout: options?.maxTotalTimeout ?? timeouts.maxTotalTimeout,
    resetTimeoutOnProgress: true,
    onprogress: options?.onprogress ?? ignoreProgress,
  };
}
