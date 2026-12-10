import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mail, Send, Pencil, Trash2, ChevronDown } from 'lucide-react';
import {
  Chip,
  Alert,
  Button,
  Switch,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type { TTarsEmailChannel } from 'librechat-data-provider';
import {
  useSaveTarsEmailChannelMutation,
  useDeleteTarsEmailChannelMutation,
} from '~/data-provider';
import { CHANNEL_STATES, channelState, errorMessage, securityLabelKey } from '../helpers';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import { formatDateTime } from '../../Users/helpers';
import { EmailTestDialog } from './Probe';
import { useLocalize } from '~/hooks';
import TestSteps from '../Steps';
import SmtpDialog from './Smtp';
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
 * The SMTP account every email notification goes out through: its address and server,
 * whether a test message has been seen arriving, and the last test step by step.
 * After a save that leaves it unverified, the test opens by itself.
 */
export default function EmailSection({ channel }: { channel: TTarsEmailChannel | null }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState<TTarsEmailChannel | null>(null);
  const [deleting, setDeleting] = useState(false);
  const save = useSaveTarsEmailChannelMutation();
  const remove = useDeleteTarsEmailChannelMutation();

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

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
        onError,
      },
    );

  const confirmDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_tars_notif_deleted'), status: 'success' });
        setDeleting(false);
      },
      onError,
    });

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="tars-notif-email-heading" className="text-text-primary text-base font-semibold">
          {localize('com_ui_tars_notif_card_email')}
        </h2>
        <p className="text-text-secondary text-sm">{localize('com_ui_tars_notif_email_intro')}</p>
      </div>
      {channel == null && (
        <Button variant="submit" onClick={() => setEditing(true)}>
          <Mail className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_tars_notif_smtp_add')}
        </Button>
      )}
    </div>
  );

  const body = () => {
    if (channel == null) {
      return (
        <div className="border-border-medium text-text-secondary flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-sm">
          <Mail className="text-text-tertiary size-8" aria-hidden />
          <p>{localize('com_ui_tars_notif_smtp_empty')}</p>
        </div>
      );
    }
    const { config } = channel;
    const state = CHANNEL_STATES[channelState(channel)];
    const sender =
      config.from_name !== ''
        ? `${config.from_name} <${config.from_address}>`
        : config.from_address;

    return (
      <div className="border-border-light bg-surface-primary space-y-4 rounded-xl border p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="bg-status-info-subtle flex size-9 shrink-0 items-center justify-center rounded-lg">
            <Mail className="text-status-info size-4.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-text-primary truncate font-medium" title={sender}>
              {sender}
            </p>
            <p className="text-text-secondary truncate text-xs">{`${config.host}:${config.port}`}</p>
          </div>
          <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
          <div className="flex items-center gap-2">
            <Switch
              aria-label={localize('com_ui_tars_notif_channel_toggle')}
              checked={channel.is_enabled}
              disabled={save.isLoading}
              onCheckedChange={toggle}
            />
            <Button variant="outline" size="sm" onClick={() => setTesting(channel)}>
              <Send className="icon-sm mr-1" aria-hidden />
              {localize('com_ui_tars_notif_test')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="icon-sm mr-1" aria-hidden />
              {localize('com_ui_edit')}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={localize('com_ui_delete')}
              title={localize('com_ui_delete')}
              onClick={() => setDeleting(true)}
            >
              <Trash2 className="icon-sm text-status-error" aria-hidden />
            </Button>
          </div>
        </div>

        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={localize('com_ui_tars_notif_smtp_security')}>
            {localize(securityLabelKey(config.security))}
          </Fact>
          <Fact label={localize('com_ui_tars_notif_smtp_username')}>
            {config.username !== '' ? config.username : localize('com_ui_tars_notif_smtp_no_auth')}
          </Fact>
          <Fact label={localize('com_ui_tars_notif_smtp_reply_to')}>
            {config.reply_to !== '' ? config.reply_to : '—'}
          </Fact>
          <Fact label={localize('com_ui_tars_notif_rules_using')}>
            {localize('com_ui_tars_notif_rule_count', { 0: String(channel.rule_count) })}
          </Fact>
        </dl>

        {channel.is_enabled && channel.verified_at == null && (
          <Alert variant="warning" role="note">
            {localize('com_ui_tars_notif_smtp_unverified')}
          </Alert>
        )}

        <LastTest channel={channel} />
      </div>
    );
  };

  return (
    <section aria-labelledby="tars-notif-email-heading" className="space-y-3">
      {header}
      {body()}

      {editing && (
        <SmtpDialog
          channel={channel}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            if (saved.is_enabled && saved.verified_at == null) {
              setTesting(saved);
            }
          }}
        />
      )}
      {testing != null && <EmailTestDialog channel={testing} onClose={() => setTesting(null)} />}
      {deleting && channel != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_notif_smtp_delete_title')}
          message={localize('com_ui_tars_notif_smtp_delete_message')}
          note={
            channel.rule_count > 0
              ? localize('com_ui_tars_notif_smtp_delete_note', { 0: String(channel.rule_count) })
              : undefined
          }
          confirmLabel={localize('com_ui_delete')}
          destructive
          isBusy={remove.isLoading}
          onConfirm={confirmDelete}
          onClose={() => setDeleting(false)}
        />
      )}
    </section>
  );
}
