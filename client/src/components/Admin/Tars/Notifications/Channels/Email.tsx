import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Send, ChevronDown } from 'lucide-react';
import {
  Chip,
  Alert,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type { TTarsEmailChannel } from 'librechat-data-provider';
import type { OpenChannelDialog } from './Dialogs';
import { CHANNEL_STATES, channelState, errorMessage, securityLabelKey } from '../helpers';
import { useSaveTarsEmailChannelMutation } from '~/data-provider';
import { formatDateTime } from '../../Users/helpers';
import ChannelActions from './Actions';
import { useLocalize } from '~/hooks';
import TestSteps from '../Steps';
import ChannelIcon from './Icon';
import { cn } from '~/utils';

/** One labelled fact about the account, as a definition-list row. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-text-tertiary text-xs">{label}</dt>
      <dd className="text-text-primary truncate text-sm">{children}</dd>
    </div>
  );
}

/** When the account was last tested, how it went, and every step of that run. */
function LastTest({ channel }: { channel: TTarsEmailChannel }) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const detail = channel.last_test_detail;

  if (channel.last_test_at == null || detail == null) {
    return (
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_notif_never_tested')}</p>
    );
  }

  const passed = channel.last_test_status === 'success';
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="text-text-secondary">
          {localize('com_ui_tars_notif_last_test', {
            0: formatDateTime(channel.last_test_at, i18n.language),
          })}
        </span>
        <Chip tone={passed ? 'success' : 'error'}>
          {localize(passed ? 'com_ui_tars_notif_test_passed' : 'com_ui_tars_notif_test_failed')}
        </Chip>
        {detail.to != null && detail.to !== '' && (
          <span className="text-text-secondary">
            {localize('com_ui_tars_notif_sent_to', { 0: detail.to })}
          </span>
        )}
        <CollapsibleTrigger asChild>
          <Button variant="quiet" size="xs">
            <ChevronDown
              className={cn('icon-sm transition-transform', open && 'rotate-180')}
              aria-hidden
            />
            {localize(open ? 'com_ui_tars_notif_hide_steps' : 'com_ui_tars_notif_show_steps')}
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="mt-2">
        {detail.error != null && !passed && (
          <Alert variant="error" className="mb-2">
            {detail.error}
          </Alert>
        )}
        <TestSteps steps={detail.steps ?? []} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The SMTP account every email notification goes out through, as one row of the channel
 * list: sender, server and state up front, the rest of the account and the last test
 * step by step under 「詳細資料」.
 */
export default function EmailRow({
  channel,
  open,
}: {
  channel: TTarsEmailChannel;
  open: OpenChannelDialog;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [showDetails, setShowDetails] = useState(false);
  const save = useSaveTarsEmailChannelMutation();
  const { config } = channel;
  const state = CHANNEL_STATES[channelState(channel)];
  const sender =
    config.from_name !== '' ? `${config.from_name} <${config.from_address}>` : config.from_address;
  const failure =
    channel.last_test_status === 'failed' ? channel.last_test_detail?.error : undefined;

  const toggle = (checked: boolean) =>
    save.mutate(
      { is_enabled: checked },
      {
        onSuccess: () =>
          showToast({
            message: localize(
              checked ? 'com_ui_tars_notif_channel_enabled' : 'com_ui_tars_notif_channel_disabled',
            ),
            status: 'success',
          }),
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  return (
    <li className="border-border-light bg-surface-primary rounded-xl border p-4">
      <Collapsible open={showDetails} onOpenChange={setShowDetails}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <ChannelIcon kind="email" />
          <div className="min-w-[12rem] flex-1 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-text-primary min-w-0 truncate font-medium" title={sender}>
                {sender}
              </span>
              <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
            </div>
            <p className="text-text-tertiary truncate text-xs">
              {`${localize('com_ui_tars_notif_card_email')} · ${config.host}:${config.port}`}
            </p>
            <p className="text-text-secondary text-xs">
              {channel.rule_count > 0
                ? localize('com_ui_tars_notif_email_rules', { 0: String(channel.rule_count) })
                : localize('com_ui_tars_notif_teams_no_rules')}
            </p>
            {channel.is_enabled && channel.verified_at == null && failure == null && (
              <p className="text-status-warning text-xs">
                {localize('com_ui_tars_notif_smtp_unverified')}
              </p>
            )}
            {failure != null && <p className="text-status-error text-xs">{failure}</p>}
            <CollapsibleTrigger asChild>
              <Button variant="quiet" size="xs" className="-ml-2">
                <ChevronDown
                  className={cn('icon-sm transition-transform', showDetails && 'rotate-180')}
                  aria-hidden
                />
                {localize(
                  showDetails ? 'com_ui_tars_notif_details_hide' : 'com_ui_tars_notif_details_show',
                )}
              </Button>
            </CollapsibleTrigger>
          </div>
          <ChannelActions
            enabled={channel.is_enabled}
            busy={save.isLoading}
            onToggle={toggle}
            primary={{
              label: localize('com_ui_tars_notif_test'),
              icon: <Send className="icon-sm mr-1" aria-hidden />,
              onClick: () => open({ kind: 'emailTest', channel }),
            }}
            onEdit={() => open({ kind: 'smtp', channel })}
            onDelete={() => open({ kind: 'emailDelete', channel })}
          />
        </div>
        <CollapsibleContent className="mt-3">
          <div className="border-border-light space-y-3 border-t pt-3">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
              <Fact label={localize('com_ui_tars_notif_smtp_security')}>
                {localize(securityLabelKey(config.security))}
              </Fact>
              <Fact label={localize('com_ui_tars_notif_smtp_username')}>
                {config.username !== ''
                  ? config.username
                  : localize('com_ui_tars_notif_smtp_no_auth')}
              </Fact>
              <Fact label={localize('com_ui_tars_notif_smtp_reply_to')}>
                {config.reply_to !== '' ? config.reply_to : '—'}
              </Fact>
            </dl>
            <LastTest channel={channel} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
