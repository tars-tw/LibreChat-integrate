import { useState } from 'react';
import { Send, PlugZap } from 'lucide-react';
import {
  Alert,
  Input,
  Label,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
} from '@librechat/client';
import type { TTarsSmtpConfig, TTarsEmailChannel } from 'librechat-data-provider';
import { useTestTarsEmailChannelMutation } from '~/data-provider';
import { errorMessage } from '../helpers';
import { useLocalize } from '~/hooks';
import TestSteps from '../Steps';

/**
 * Tests SMTP settings step by step: connect, encrypt, sign in, and — with an address —
 * send one test message. Without an address it stops after signing in, which proves the
 * account but not delivery, so only a delivered message marks the channel verified.
 * A blank password tests with the stored one.
 */
export function EmailProbe({
  config,
  password,
}: {
  config: Partial<TTarsSmtpConfig>;
  password?: string;
}) {
  const localize = useLocalize();
  const [to, setTo] = useState('');
  const test = useTestTarsEmailChannelMutation();
  const result = test.data?.data;

  const run = (withMessage: boolean) =>
    test.mutate({
      config,
      password: password ?? '',
      to_address: withMessage ? to.trim() : undefined,
    });

  const outcome = () => {
    if (test.isError) {
      return (
        <Alert variant="error">
          {errorMessage(test.error) ?? localize('com_ui_tars_admin_error')}
        </Alert>
      );
    }
    if (result == null) {
      return null;
    }
    const sent = result.ok && result.steps.some((step) => step.step === 'send');
    const summaryKey = sent
      ? 'com_ui_tars_notif_smtp_test_sent'
      : 'com_ui_tars_notif_smtp_test_connected';
    return (
      <div className="space-y-2">
        <Alert variant={result.ok ? 'success' : 'error'}>
          {result.ok ? localize(summaryKey) : (result.error ?? localize('com_ui_tars_admin_error'))}
        </Alert>
        <TestSteps steps={result.steps} />
        <p className="text-text-tertiary text-xs">
          {localize(
            result.saved_channel
              ? 'com_ui_tars_notif_smtp_test_recorded'
              : 'com_ui_tars_notif_smtp_test_not_recorded',
          )}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor="tars-notif-smtp-test-to">
          {localize('com_ui_tars_notif_smtp_test_to')}
        </Label>
        <div className="mt-1 flex flex-wrap gap-2">
          <Input
            id="tars-notif-smtp-test-to"
            type="email"
            name="tars-notif-smtp-test-to"
            autoComplete="off"
            className="min-w-[14rem] flex-1"
            placeholder={localize('com_ui_tars_notif_smtp_test_to_placeholder')}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
          <Button
            variant="submit"
            onClick={() => run(true)}
            disabled={test.isLoading || to.trim() === ''}
          >
            {test.isLoading ? (
              <Spinner className="icon-sm mr-1" />
            ) : (
              <Send className="icon-sm mr-1" aria-hidden />
            )}
            {localize('com_ui_tars_notif_smtp_test_send')}
          </Button>
          <Button variant="outline" onClick={() => run(false)} disabled={test.isLoading}>
            <PlugZap className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_smtp_test_connect')}
          </Button>
        </div>
        <p className="text-text-secondary mt-1 text-xs">
          {localize('com_ui_tars_notif_smtp_test_hint')}
        </p>
      </div>
      {test.isLoading && (
        <p className="text-text-secondary flex items-center gap-2 text-sm" role="status">
          <Spinner className="size-4" />
          {localize('com_ui_tars_notif_smtp_testing')}
        </p>
      )}
      {!test.isLoading && outcome()}
    </div>
  );
}

/** Tests the saved account, so a delivered message marks it verified. */
export function EmailTestDialog({
  channel,
  onClose,
}: {
  channel: TTarsEmailChannel;
  onClose: () => void;
}) {
  const localize = useLocalize();

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_notif_smtp_test_title')}
        showCloseButton
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <EmailProbe config={channel.config} />
          </div>
        }
      />
    </OGDialog>
  );
}
