import type { TranslationKeys } from '~/hooks';

const statusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

/** What to tell the user when no Workflow ticket could be had; only a transient failure offers a retry. */
export const workflowSignInFailure = (
  error: unknown,
): { message: TranslationKeys; canRetry: boolean } => {
  const status = statusOf(error);
  if (status === 403) {
    return { message: 'com_ui_langflow_no_access', canRetry: false };
  }
  if (status === 404) {
    return { message: 'com_ui_langflow_no_workspace', canRetry: false };
  }
  if (status === 503) {
    return { message: 'com_ui_langflow_not_configured', canRetry: false };
  }
  return { message: 'com_ui_langflow_signin_failed', canRetry: true };
};
