import { useState } from 'react';
import {
  Input,
  Label,
  Button,
  Switch,
  Spinner,
  Textarea,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TTarsNotificationSettings } from 'librechat-data-provider';
import { useUpdateTarsNotificationSettingsMutation } from '~/data-provider';
import { errorMessage } from './helpers';
import { useLocalize } from '~/hooks';

const MIN_RETENTION_DAYS = 7;
const MAX_RETENTION_DAYS = 3650;
/** pwc_tars `FOOTER_LIMIT`. */
const MAX_FOOTER_LENGTH = 500;

/**
 * The module-wide switches: whether anything is sent at all, the address links in a
 * notification start from, how long delivery records are kept, and the line every
 * notification ends with. pwc_tars checks each again; the checks here only save a round trip.
 */
export default function NotificationSettingsDialog({
  settings,
  onClose,
}: {
  settings: TTarsNotificationSettings;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [siteUrl, setSiteUrl] = useState(settings.site_url);
  const [retention, setRetention] = useState(String(settings.retention_days));
  const [footer, setFooter] = useState(settings.footer ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const update = useUpdateTarsNotificationSettingsMutation();

  const trimmedUrl = siteUrl.trim();
  const urlInvalid = trimmedUrl !== '' && !/^https?:\/\//i.test(trimmedUrl);
  const days = Number(retention);
  const daysInvalid =
    !Number.isInteger(days) || days < MIN_RETENTION_DAYS || days > MAX_RETENTION_DAYS;

  const save = () => {
    if (urlInvalid || daysInvalid) {
      setShowErrors(true);
      return;
    }
    update.mutate(
      { enabled, site_url: trimmedUrl, retention_days: days, footer: footer.trim() },
      {
        onSuccess: (reply) => {
          showToast({ message: reply.message ?? localize('com_ui_saved'), status: 'success' });
          onClose();
        },
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_notif_settings_title')}
        showCloseButton
        className="w-11/12 md:max-w-lg"
        main={
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="tars-notif-enabled">
                  {localize('com_ui_tars_notif_settings_enabled')}
                </Label>
                <p className="text-text-secondary mt-0.5 text-xs">
                  {localize('com_ui_tars_notif_settings_enabled_hint')}
                </p>
              </div>
              <Switch
                id="tars-notif-enabled"
                aria-label={localize('com_ui_tars_notif_settings_enabled')}
                checked={enabled}
                onCheckedChange={setEnabled}
              />
            </div>

            <div>
              <Label htmlFor="tars-notif-site-url">
                {localize('com_ui_tars_notif_settings_site_url')}
              </Label>
              <Input
                id="tars-notif-site-url"
                className="mt-1"
                placeholder="https://tars.example.com"
                value={siteUrl}
                aria-invalid={showErrors && urlInvalid}
                onChange={(event) => setSiteUrl(event.target.value)}
              />
              <p className="text-text-secondary mt-1 text-xs">
                {localize('com_ui_tars_notif_settings_site_url_hint')}
              </p>
              {showErrors && urlInvalid && (
                <p className="text-status-error-strong mt-1 text-xs">
                  {localize('com_ui_tars_notif_settings_site_url_invalid')}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="tars-notif-retention">
                {localize('com_ui_tars_notif_settings_retention')}
              </Label>
              <Input
                id="tars-notif-retention"
                type="number"
                inputMode="numeric"
                min={MIN_RETENTION_DAYS}
                max={MAX_RETENTION_DAYS}
                className="mt-1 w-32"
                value={retention}
                aria-invalid={showErrors && daysInvalid}
                onChange={(event) => setRetention(event.target.value)}
              />
              <p className="text-text-secondary mt-1 text-xs">
                {localize('com_ui_tars_notif_settings_retention_hint', {
                  0: String(MIN_RETENTION_DAYS),
                  1: String(MAX_RETENTION_DAYS),
                })}
              </p>
              {showErrors && daysInvalid && (
                <p className="text-status-error-strong mt-1 text-xs">
                  {localize('com_ui_tars_notif_settings_retention_invalid', {
                    0: String(MIN_RETENTION_DAYS),
                    1: String(MAX_RETENTION_DAYS),
                  })}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="tars-notif-footer">
                {localize('com_ui_tars_notif_settings_footer')}
              </Label>
              <Textarea
                id="tars-notif-footer"
                rows={2}
                maxLength={MAX_FOOTER_LENGTH}
                className="mt-1"
                placeholder={settings.default_footer}
                value={footer}
                onChange={(event) => setFooter(event.target.value)}
              />
              <p className="text-text-secondary mt-1 text-xs">
                {localize('com_ui_tars_notif_settings_footer_hint')}
              </p>
            </div>
          </div>
        }
        buttons={
          <Button variant="submit" onClick={save} disabled={update.isLoading}>
            {update.isLoading ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
