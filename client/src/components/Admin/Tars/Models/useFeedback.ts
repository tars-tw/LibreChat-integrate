import { useCallback } from 'react';
import { useToastContext } from '@librechat/client';
import { errorMessage } from './helpers';
import { useLocalize } from '~/hooks';

/** Toasts for the model page's writes (who may use a model). */
export default function useFeedback() {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const notifySuccess = useCallback(
    (message: string) => showToast({ message, status: 'success' }),
    [showToast],
  );

  const notifyError = useCallback(
    (error: unknown) =>
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
    [localize, showToast],
  );

  return { notifySuccess, notifyError };
}
