import { useState } from 'react';
import { REGEXP_ONLY_DIGITS } from 'input-otp';
import { useTranslation } from 'react-i18next';
import { Send, ShieldCheck } from 'lucide-react';
import {
  Alert,
  Label,
  InputOTP,
  InputOTPSlot,
  InputOTPGroup,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TTarsTeamsChannel } from 'librechat-data-provider';
import {
  useTestTarsTeamsChannelMutation,
  useConfirmTarsTeamsChannelMutation,
} from '~/data-provider';
import { formatDateTime } from '../../Users/helpers';
import { errorMessage } from '../helpers';
import { useLocalize } from '~/hooks';
import TestSteps from '../Steps';

const CODE_LENGTH = 6;

/**
 * Proves a Teams destination end to end. A workflow answers 202 whether or not it then
 * posts, so a card with a one-time code goes to the channel and the admin types the code
 * back; only then is the destination verified. pwc_tars never returns the code.
 */
export default function VerifyDialog({
  channel,
  onClose,
}: {
  channel: TTarsTeamsChannel;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const [code, setCode] = useState('');
  const test = useTestTarsTeamsChannelMutation();
  const confirm = useConfirmTarsTeamsChannelMutation();

  const sent = test.data?.data;
  const awaitingCode = sent?.ok === true || (sent == null && channel.verify_pending);
  const confirmError = confirm.data?.data?.ok === false ? confirm.data.data.error : undefined;

  const send = () => {
    setCode('');
    confirm.reset();
    test.mutate(channel.id);
  };

  const submitCode = () =>
    confirm.mutate(
      { id: channel.id, code },
      {
        onSuccess: (reply) => {
          if (reply.data?.ok === true) {
            showToast({
              message: localize('com_ui_tars_notif_teams_verify_done'),
              status: 'success',
            });
            onClose();
          }
        },
      },
    );

  const sendResult = () => {
    if (test.isError) {
      return (
        <Alert variant="error">
          {errorMessage(test.error) ?? localize('com_ui_tars_admin_error')}
        </Alert>
      );
    }
    if (sent == null) {
      return null;
    }
    return (
      <div className="space-y-2">
        {!sent.ok && (
          <Alert variant="error">{sent.error ?? localize('com_ui_tars_admin_error')}</Alert>
        )}
        <TestSteps steps={sent.steps} />
      </div>
    );
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_notif_teams_verify_title', { 0: channel.name })}
        showCloseButton
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 pb-2">
            <p className="text-text-secondary text-sm">
              {localize('com_ui_tars_notif_teams_verify_intro')}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={awaitingCode ? 'outline' : 'submit'}
                onClick={send}
                disabled={test.isLoading}
              >
                {test.isLoading ? (
                  <Spinner className="icon-sm mr-1" />
                ) : (
                  <Send className="icon-sm mr-1" aria-hidden />
                )}
                {localize(
                  awaitingCode
                    ? 'com_ui_tars_notif_teams_resend'
                    : 'com_ui_tars_notif_teams_send_card',
                )}
              </Button>
              {sent?.expires_at != null && sent.ok && (
                <span className="text-text-secondary text-xs">
                  {localize('com_ui_tars_notif_teams_code_expires', {
                    0: formatDateTime(sent.expires_at, i18n.language),
                  })}
                </span>
              )}
            </div>

            {sendResult()}

            {awaitingCode && (
              <div className="border-border-light space-y-2 border-t pt-4">
                <Label htmlFor="tars-notif-teams-code">
                  {localize('com_ui_tars_notif_teams_code')}
                </Label>
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_notif_teams_code_hint')}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <InputOTP
                    id="tars-notif-teams-code"
                    maxLength={CODE_LENGTH}
                    value={code}
                    onChange={setCode}
                    pattern={REGEXP_ONLY_DIGITS}
                    pasteTransformer={(pasted) => pasted.replace(/\D/g, '')}
                    autoComplete="one-time-code"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && code.length === CODE_LENGTH) {
                        submitCode();
                      }
                    }}
                  >
                    <InputOTPGroup>
                      {Array.from({ length: CODE_LENGTH }, (_, index) => (
                        <InputOTPSlot key={index} index={index} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                  <Button
                    variant="submit"
                    onClick={submitCode}
                    disabled={code.length !== CODE_LENGTH || confirm.isLoading}
                  >
                    {confirm.isLoading ? (
                      <Spinner className="icon-sm mr-1" />
                    ) : (
                      <ShieldCheck className="icon-sm mr-1" aria-hidden />
                    )}
                    {localize('com_ui_tars_notif_teams_confirm')}
                  </Button>
                </div>
                {confirmError != null && <Alert variant="error">{confirmError}</Alert>}
                {confirm.isError && (
                  <Alert variant="error">
                    {errorMessage(confirm.error) ?? localize('com_ui_tars_admin_error')}
                  </Alert>
                )}
              </div>
            )}
          </div>
        }
      />
    </OGDialog>
  );
}
