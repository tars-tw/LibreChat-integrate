import { useId, useMemo, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { useTranslation } from 'react-i18next';
import { Send, Pencil, RotateCcw, MoreHorizontal } from 'lucide-react';
import { Chip, Button, Spinner, DropdownPopup, useToastContext } from '@librechat/client';
import type { TTarsNotificationEvent, TTarsNotificationTemplate } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import {
  useTarsNotificationEventsQuery,
  useTarsNotificationTemplateQuery,
  useTarsNotificationChannelsQuery,
  useTarsNotificationTemplatesQuery,
  useRestoreTarsNotificationTemplateMutation,
} from '~/data-provider';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import EventNav, { lookOf, EventDescription } from '../Events';
import { currentTemplates, isCustomized } from './helpers';
import { formatDateTime } from '../../Users/helpers';
import { errorMessage } from '../helpers';
import TemplateTestDialog from './Test';
import TemplatePreview from './Preview';
import LoadFailed from '../LoadFailed';
import TemplateEditor from './Editor';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Who changed an admin's template and when, or that pwc_tars keeps the system one current. */
function Provenance({ template }: { template: TTarsNotificationTemplate }) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  if (!isCustomized(template)) {
    return (
      <p className="text-text-tertiary text-xs">{localize('com_ui_tars_notif_tpl_system_note')}</p>
    );
  }
  return (
    <p className="text-text-tertiary text-xs">
      {localize('com_ui_tars_notif_tpl_custom_note', {
        0: template.updated_by_name ?? template.updated_by ?? '—',
        1: template.updated_at != null ? formatDateTime(template.updated_at, i18n.language) : '—',
      })}
    </p>
  );
}

/** 「⋯」 on an admin's own template: going back to the system one. */
function MoreMenu({ onRestore }: { onRestore: () => void }) {
  const localize = useLocalize();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const more = localize('com_ui_more_options');
  const items: MenuItemProps[] = [
    {
      id: 'restore',
      label: localize('com_ui_tars_notif_tpl_restore'),
      icon: <RotateCcw aria-hidden />,
      onClick: onRestore,
    },
  ];
  return (
    <DropdownPopup
      menuId={menuId}
      portal
      focusLoop
      unmountOnHide
      isOpen={open}
      setIsOpen={setOpen}
      items={items}
      trigger={
        <Button variant="ghost" size="icon" asChild aria-label={more} title={more}>
          <MenuButton>
            <MoreHorizontal className="size-4" aria-hidden />
          </MenuButton>
        </Button>
      }
    />
  );
}

/** One event's template: whose it is, editing, a test send, and how it reads for each result. */
function TemplatePanel({
  event,
  template,
  onTest,
}: {
  event: TTarsNotificationEvent;
  template: TTarsNotificationTemplate;
  onTest: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const detail = useTarsNotificationTemplateQuery(template.id);
  const restore = useRestoreTarsNotificationTemplateMutation();
  const [editing, setEditing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const headingId = `tars-notif-tpl-${event.code}`;
  const look = lookOf(event);
  const Icon = look.icon;
  const customized = isCustomized(template);

  const confirmRestore = () =>
    restore.mutate(event.code, {
      onSuccess: (reply) => {
        showToast({
          message: reply.message ?? localize('com_ui_tars_notif_tpl_restored'),
          status: 'success',
        });
        setRestoring(false);
      },
      onError: (error) => {
        showToast({
          message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
          status: 'error',
        });
        setRestoring(false);
      },
    });

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-4">
      <header className="border-border-light bg-surface-secondary flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border p-4">
        <span
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', look.tint)}
        >
          <Icon className={cn('size-4.5', look.color)} aria-hidden />
        </span>
        <div className="min-w-[12rem] flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-text-primary text-base font-semibold">
              {event.name}
            </h2>
            <Chip tone={customized ? 'info' : 'neutral'}>
              {localize(
                customized ? 'com_ui_tars_notif_tpl_customized' : 'com_ui_tars_notif_tpl_system',
              )}
            </Chip>
          </div>
          {event.description != null && event.description !== '' && (
            <EventDescription text={event.description} />
          )}
          <Provenance template={template} />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onTest}>
            <Send className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_tpl_test')}
          </Button>
          <Button variant="submit" disabled={detail.data == null} onClick={() => setEditing(true)}>
            <Pencil className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_tpl_edit')}
          </Button>
          {customized && <MoreMenu onRestore={() => setRestoring(true)} />}
        </div>
      </header>

      {detail.isError && <LoadFailed onRetry={() => void detail.refetch()} />}
      {detail.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {detail.data != null && <TemplatePreview template={detail.data} />}

      {editing && detail.data != null && (
        <TemplateEditor event={event} template={detail.data} onClose={() => setEditing(false)} />
      )}
      {restoring && (
        <ConfirmDialog
          title={localize('com_ui_tars_notif_tpl_restore_title')}
          message={localize('com_ui_tars_notif_tpl_restore_message', { 0: event.name })}
          confirmLabel={localize('com_ui_tars_notif_tpl_restore')}
          destructive
          isBusy={restore.isLoading}
          onConfirm={confirmRestore}
          onClose={() => setRestoring(false)}
        />
      )}
    </section>
  );
}

/**
 * 通知範本: what each event's notification says. Events on the left, as on 通知規則; the
 * chosen event's template on the right, previewed with sample data for each result, where
 * an admin can adjust it or go back to the system one.
 */
export default function TemplatesTab() {
  const localize = useLocalize();
  const events = useTarsNotificationEventsQuery();
  const templates = useTarsNotificationTemplatesQuery();
  const channels = useTarsNotificationChannelsQuery();
  const [selected, setSelected] = useState<string | null>(null);
  const [testing, setTesting] = useState<TTarsNotificationTemplate | null>(null);

  const current = useMemo(() => currentTemplates(templates.data ?? []), [templates.data]);

  if (events.isLoading || templates.isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (events.isError || templates.isError || events.data == null || templates.data == null) {
    return (
      <LoadFailed
        onRetry={() => {
          void events.refetch();
          void templates.refetch();
        }}
      />
    );
  }

  const eventList = events.data.filter((event) => current.has(event.code));
  const event = eventList.find((item) => item.code === selected) ?? eventList[0];
  const template = event != null ? current.get(event.code) : undefined;

  return (
    <div className="space-y-6">
      <p className="text-text-secondary max-w-3xl text-sm">
        {localize('com_ui_tars_notif_tpl_intro')}
      </p>
      {event == null || template == null ? (
        <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_notif_tpl_empty')}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6">
          <EventNav
            events={eventList}
            selected={event.code}
            onSelect={setSelected}
            badge={(item) =>
              isCustomized(current.get(item.code)) && (
                <Chip tone="info">{localize('com_ui_tars_notif_tpl_customized')}</Chip>
              )
            }
          />
          <TemplatePanel
            key={template.id}
            event={event}
            template={template}
            onTest={() => setTesting(template)}
          />
        </div>
      )}
      {testing != null && channels.data != null && (
        <TemplateTestDialog
          template={testing}
          channels={channels.data}
          onClose={() => setTesting(null)}
        />
      )}
    </div>
  );
}
