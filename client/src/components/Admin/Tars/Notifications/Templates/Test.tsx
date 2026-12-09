import { useId, useState } from 'react';
import { Send, CircleX, Lightbulb, CircleCheck, MessagesSquare } from 'lucide-react';
import {
  Chip,
  Alert,
  Input,
  Label,
  Button,
  Spinner,
  Checkbox,
  OGDialog,
  OGDialogTemplate,
} from '@librechat/client';
import type {
  TTarsNotificationTemplate,
  TTarsNotificationChannels,
  TTarsNotificationTemplateTestResult,
} from 'librechat-data-provider';
import { useTestTarsNotificationTemplateMutation } from '~/data-provider';
import { CHANNEL_STATES, channelState, errorMessage } from '../helpers';
import { isEmail } from '../Rules/form';
import { useLocalize } from '~/hooks';

/** Each address or destination the test went to, and pwc_tars's reason when one failed. */
function Results({ result }: { result: TTarsNotificationTemplateTestResult }) {
  const localize = useLocalize();
  return (
    <ul className="space-y-2" aria-label={localize('com_ui_tars_notif_tpl_test_results')}>
      {result.results.map((item) => (
        <li
          key={`${item.channel_type}-${item.recipient}`}
          className="border-border-light bg-surface-primary rounded-lg border px-3 py-2"
        >
          <div className="flex items-center gap-2">
            {item.ok ? (
              <CircleCheck className="text-status-success size-4 shrink-0" aria-hidden />
            ) : (
              <CircleX className="text-status-error size-4 shrink-0" aria-hidden />
            )}
            <span className="text-text-primary min-w-0 flex-1 truncate text-sm font-medium">
              {item.recipient}
            </span>
            <Chip tone="neutral">{item.channel_type === 'email' ? 'Email' : 'Teams'}</Chip>
            <Chip tone={item.ok ? 'success' : 'error'}>
              {localize(
                item.ok ? 'com_ui_tars_notif_tpl_test_sent' : 'com_ui_tars_notif_test_failed',
              )}
            </Chip>
          </div>
          {item.error != null && item.error !== '' && (
            <p className="text-status-error mt-1 text-xs break-words">{item.error}</p>
          )}
          {item.hint !== '' && (
            <p className="text-text-secondary mt-1 flex items-start gap-1 text-xs">
              <Lightbulb className="mt-px size-3.5 shrink-0" aria-hidden />
              {item.hint}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Sends the template once, with its sample values, to an address and/or Teams
 * destinations. The subject is marked 「[測試]」 and the result goes to the records as a
 * test. Mounts per opening.
 */
export default function TemplateTestDialog({
  template,
  channels,
  onClose,
}: {
  template: TTarsNotificationTemplate;
  channels: TTarsNotificationChannels;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const toId = useId();
  const teamsId = useId();
  const [to, setTo] = useState('');
  const [teams, setTeams] = useState<string[]>([]);
  const test = useTestTarsNotificationTemplateMutation();
  const result = test.data?.data;
  const address = to.trim();
  const badAddress = address !== '' && !isEmail(address);
  const canSend = (address !== '' || teams.length > 0) && !badAddress && !test.isLoading;
  const emailReady = channels.email != null && channels.email.is_enabled;

  const send = () =>
    test.mutate({
      id: template.id,
      data: { to_address: address || undefined, teams_channel_ids: teams },
    });

  return (
    <OGDialog open onOpenChange={(open) => !open && !test.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_notif_tpl_test_title')}
        description={template.name}
        showCloseButton={true}
        className="flex max-h-[90dvh] w-11/12 flex-col overflow-hidden md:max-w-2xl"
        mainClassName="min-h-0 flex-1 overflow-y-auto"
        main={
          <div className="space-y-5 pr-1 pb-2">
            <p className="text-text-secondary text-sm">
              {localize('com_ui_tars_notif_tpl_test_intro')}
            </p>

            <div className="space-y-1">
              <Label htmlFor={toId}>{localize('com_ui_tars_notif_smtp_test_to')}</Label>
              <Input
                id={toId}
                type="email"
                name="tars-notif-template-test-to"
                autoComplete="off"
                placeholder={localize('com_ui_tars_notif_smtp_test_to_placeholder')}
                value={to}
                aria-invalid={badAddress}
                disabled={!emailReady}
                onChange={(event) => setTo(event.target.value)}
              />
              {!emailReady && (
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_notif_tpl_test_no_email')}
                </p>
              )}
              {badAddress && (
                <p className="text-status-error-strong text-xs">
                  {localize('com_ui_tars_notif_tpl_test_to_invalid')}
                </p>
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="text-text-primary text-sm font-medium">
                {localize('com_ui_tars_notif_rule_teams')}
              </legend>
              {channels.teams.length === 0 ? (
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_notif_rule_teams_empty')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {channels.teams.map((channel) => {
                    const id = `${teamsId}-${channel.id}`;
                    const state = CHANNEL_STATES[channelState(channel)];
                    return (
                      <li
                        key={channel.id}
                        className="border-border-light flex items-center gap-3 rounded-lg border px-3 py-2"
                      >
                        <Checkbox
                          id={id}
                          aria-labelledby={`${id}-label`}
                          checked={teams.includes(channel.id)}
                          disabled={!channel.is_enabled}
                          onCheckedChange={(checked) =>
                            setTeams((current) =>
                              checked === true
                                ? [...current.filter((entry) => entry !== channel.id), channel.id]
                                : current.filter((entry) => entry !== channel.id),
                            )
                          }
                        />
                        <MessagesSquare className="text-text-tertiary size-4" aria-hidden />
                        <Label id={`${id}-label`} htmlFor={id} className="min-w-0 flex-1">
                          <span className="block truncate">{channel.name}</span>
                        </Label>
                        <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
                      </li>
                    );
                  })}
                </ul>
              )}
            </fieldset>

            {test.isLoading && (
              <p className="text-text-secondary flex items-center gap-2 text-sm" role="status">
                <Spinner className="size-4" />
                {localize('com_ui_tars_notif_tpl_testing')}
              </p>
            )}
            {!test.isLoading && test.isError && (
              <Alert variant="error">
                {errorMessage(test.error) ?? localize('com_ui_tars_admin_error')}
              </Alert>
            )}
            {!test.isLoading && result != null && <Results result={result} />}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={send} disabled={!canSend}>
            {test.isLoading ? (
              <Spinner className="icon-sm mr-1" />
            ) : (
              <Send className="icon-sm mr-1" aria-hidden />
            )}
            {localize('com_ui_tars_notif_tpl_test_send')}
          </Button>
        }
      />
    </OGDialog>
  );
}
