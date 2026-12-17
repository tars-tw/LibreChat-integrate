import { useId, useState } from 'react';
import copy from 'copy-to-clipboard';
import { MenuButton } from '@ariakit/react';
import { TARS_TRACE_EVENT } from 'librechat-data-provider';
import { Braces, Copy, Ellipsis, FileText } from 'lucide-react';
import { Button, DropdownPopup, TooltipAnchor, useToastContext } from '@librechat/client';
import type { TTarsMessageTrace } from 'librechat-data-provider';
import type { MenuItemProps } from '@librechat/client';
import { downloadBlob } from '../../Users/helpers';
import { buildTraceDownloadText } from './report';
import { buildTraceExport } from './export';
import { summarizeTrace } from './summary';
import { savedAgentIdOf } from './turn';
import { useLocalize } from '~/hooks';

/** What a reader seldom needs: the ids to check against a log, and the trace as a file. */
export default function TraceMenu({ data }: { data: TTarsMessageTrace }) {
  const localize = useLocalize();
  const menuId = useId();
  const noteId = useId();
  const { showToast } = useToastContext();
  const [isOpen, setIsOpen] = useState(false);
  const messageId = data.message?.id;
  const conversationId = data.message?.conversation_id;
  const trace = Array.isArray(data.trace) ? data.trace : [];
  /** Gone with a deleted account, whose trace stays readable. */
  const userId = data.user?.id;
  /** Read off the record itself, since the menu must work for a trace the panel cannot summarize. */
  const agentId = savedAgentIdOf(
    trace.find(({ event_type }) => event_type === TARS_TRACE_EVENT.request),
  );
  const hasTrace = trace.length > 0;

  /** The menu closes on a pick, so a toast says what became of the copy. */
  const copyId = (id: string) =>
    copy(id)
      ? showToast({ message: localize('com_ui_copied'), status: 'success' })
      : showToast({ message: localize('com_ui_tars_audit_trace_copy_failed'), status: 'error' });

  /** A trace the file cannot be built from is announced: a silent failure looks like a dead button. */
  const save = (extension: string, type: string, build: () => string) => {
    try {
      downloadBlob(
        new Blob([build()], { type: `${type};charset=utf-8` }),
        `trace_${messageId || 'unknown'}.${extension}`,
      );
    } catch (error) {
      console.error('[TraceMenu] Could not build the trace file', error);
      showToast({ message: localize('com_ui_tars_audit_trace_download_failed'), status: 'error' });
    }
  };

  const items: MenuItemProps[] = [];
  if (messageId) {
    items.push({
      id: `${menuId}-message`,
      label: localize('com_ui_tars_audit_trace_copy_message_id'),
      icon: <Copy aria-hidden />,
      onClick: () => copyId(messageId),
    });
  }
  if (conversationId) {
    items.push({
      id: `${menuId}-conversation`,
      label: localize('com_ui_tars_audit_trace_copy_conversation_id'),
      icon: <Copy aria-hidden />,
      onClick: () => copyId(conversationId),
    });
  }
  if (userId) {
    items.push({
      id: `${menuId}-user`,
      label: localize('com_ui_tars_audit_trace_copy_user_id'),
      icon: <Copy aria-hidden />,
      onClick: () => copyId(userId),
    });
  }
  if (agentId) {
    items.push({
      id: `${menuId}-agent`,
      label: localize('com_ui_trace_copy_agent_id'),
      icon: <Copy aria-hidden />,
      onClick: () => copyId(agentId),
    });
  }
  if (hasTrace && items.length > 0) {
    items.push({ separate: true });
  }
  if (hasTrace) {
    items.push(
      {
        id: `${menuId}-txt`,
        label: localize('com_ui_tars_audit_trace_download_txt'),
        icon: <FileText aria-hidden />,
        onClick: () =>
          save('txt', 'text/plain', () => buildTraceDownloadText(localize, summarizeTrace(data))),
      },
      {
        id: `${menuId}-json`,
        label: localize('com_ui_tars_audit_trace_download_json'),
        icon: <Braces aria-hidden />,
        onClick: () =>
          save('json', 'application/json', () => JSON.stringify(buildTraceExport(data), null, 2)),
      },
    );
  }
  if (items.length === 0) {
    return null;
  }

  const label = localize('com_ui_more_options');
  return (
    <DropdownPopup
      menuId={menuId}
      portal
      focusLoop
      unmountOnHide
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      className="max-w-72"
      items={items}
      trigger={
        <TooltipAnchor
          side="bottom"
          description={label}
          render={
            <Button variant="quiet" size="icon-xs" asChild>
              <MenuButton
                aria-label={label}
                aria-describedby={isOpen && hasTrace ? noteId : undefined}
              >
                <Ellipsis className="size-[1.125rem]" aria-hidden />
              </MenuButton>
            </Button>
          }
        />
      }
    >
      {hasTrace && (
        <p
          id={noteId}
          className="border-border-light text-text-secondary mt-1 border-t px-2.5 pt-2 pb-1 text-xs"
        >
          {localize('com_ui_tars_audit_trace_download_note')}
        </p>
      )}
    </DropdownPopup>
  );
}
