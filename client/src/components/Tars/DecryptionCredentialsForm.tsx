import { useEffect, useId, useState } from 'react';
import { Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import {
  useClearTarsFileDecryptionUserSettingsMutation,
  useSaveTarsFileDecryptionUserSettingsMutation,
  useTarsFileDecryptionUserSettingsQuery,
  useGetStartupConfig,
} from '~/data-provider';
import { useLocalize } from '~/hooks';

const extractErrorMessage = (error: unknown): string | undefined => {
  const err = error as {
    response?: { data?: { message?: string; error?: string } };
    message?: string;
  };
  return err?.response?.data?.message ?? err?.response?.data?.error ?? err?.message;
};

/**
 * Per-user file decryption override form (mirrors `McpCredentialsForm`).
 * Renders only when the admin enabled personal User ID or personal Token overrides.
 */
export default function DecryptionCredentialsForm() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const userIdFieldId = useId();
  const tokenFieldId = useId();
  const { data: startupConfig } = useGetStartupConfig();
  const { data: setting, isLoading } = useTarsFileDecryptionUserSettingsQuery({
    enabled: startupConfig?.tarsAuth === true,
  });
  const [customUserId, setCustomUserId] = useState('');
  const [token, setToken] = useState('');

  useEffect(() => {
    if (setting) {
      setCustomUserId(setting.custom_user_id ?? '');
    }
  }, [setting]);

  const saveMutation = useSaveTarsFileDecryptionUserSettingsMutation({
    onSuccess: () => {
      setToken('');
      showToast({ message: localize('com_ui_tars_decrypt_user_saved'), status: 'success' });
    },
    onError: (error) =>
      showToast({
        message: extractErrorMessage(error) ?? localize('com_ui_tars_decrypt_save_failed'),
        status: 'error',
      }),
  });

  const clearMutation = useClearTarsFileDecryptionUserSettingsMutation({
    onSuccess: () => {
      setCustomUserId('');
      setToken('');
      showToast({ message: localize('com_ui_tars_decrypt_user_cleared'), status: 'success' });
    },
    onError: (error) =>
      showToast({
        message: extractErrorMessage(error) ?? localize('com_ui_tars_decrypt_clear_failed'),
        status: 'error',
      }),
  });

  if (isLoading || !setting?.can_configure) {
    return null;
  }

  return (
    <div className="border-border-light bg-surface-secondary space-y-4 rounded-xl border p-4">
      <div className="space-y-0.5">
        <p className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_decrypt_user_title')}
        </p>
        <p className="text-text-secondary text-xs">{localize('com_ui_tars_decrypt_user_hint')}</p>
      </div>

      {setting.allows_user_id && (
        <div className="space-y-1.5">
          <Label htmlFor={userIdFieldId} className="text-xs">
            {localize('com_ui_tars_decrypt_user_id_label')}
            {setting.requires_user_id ? ' *' : ''}
          </Label>
          <div className="font-mono">
            <Input
              id={userIdFieldId}
              spellCheck={false}
              value={customUserId}
              onChange={(e) => setCustomUserId(e.target.value)}
              placeholder="user.name"
            />
          </div>
        </div>
      )}

      {setting.allows_token && (
        <div className="space-y-1.5">
          <Label htmlFor={tokenFieldId} className="text-xs">
            {localize('com_ui_tars_decrypt_user_token_label')}
            {setting.requires_token ? ' *' : ''}
          </Label>
          <div className="font-mono">
            <Input
              id={tokenFieldId}
              type="password"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={(() => {
                if (!setting.has_secret) {
                  return localize('com_ui_tars_decrypt_token_placeholder_new');
                }
                const hint = localize('com_ui_tars_decrypt_token_placeholder_set');
                return setting.secret_preview ? `${setting.secret_preview} — ${hint}` : hint;
              })()}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        {(setting.has_secret || setting.custom_user_id) && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => clearMutation.mutate()}
            disabled={clearMutation.isLoading}
          >
            {clearMutation.isLoading ? <Spinner className="icon-xs" /> : localize('com_ui_clear')}
          </Button>
        )}
        <Button
          size="sm"
          variant="submit"
          onClick={() =>
            saveMutation.mutate({
              ...(setting.allows_user_id ? { custom_user_id: customUserId } : {}),
              ...(setting.allows_token && token.trim() ? { auth_secret: token.trim() } : {}),
            })
          }
          disabled={saveMutation.isLoading}
        >
          {saveMutation.isLoading ? <Spinner className="icon-xs" /> : localize('com_ui_save')}
        </Button>
      </div>
    </div>
  );
}
