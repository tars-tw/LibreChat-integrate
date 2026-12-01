import { useState } from 'react';
import { CopyPlus } from 'lucide-react';
import { Button, Spinner, Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import type { AccessKind, PrincipalLists } from './helpers';
import type { PickerOption } from '../Audit/Picker';
import type { DownloadValue } from './Download';
import type { TranslationKeys } from '~/hooks';
import { DownloadFields, downloadPrincipalsOf } from './Download';
import { ACCESS_LABEL_KEYS } from './Access';
import { useLocalize } from '~/hooks';
import { listSize } from './helpers';
import Picker from '../Audit/Picker';

type PermissionTab = AccessKind | 'download';

const union = (current: string[], added: string[]): string[] => [
  ...current,
  ...added.filter((id) => !current.includes(id)),
];

/** Whether adding `source` would change `target` — the add button is idle otherwise. */
const addsSomething = (target: PrincipalLists, source: PrincipalLists): boolean =>
  source.users.some((id) => !target.users.includes(id)) ||
  source.groups.some((id) => !target.groups.includes(id));

/** Loading the chat list or download setting before an edit; `error` leaves it untouched on save. */
export type ChatListStatus = 'ready' | 'loading' | 'error';

/**
 * A knowledge base's access settings, as tabs of one card:
 *
 * - 管理權限 (`knowledge_base.allowed_*`): who sees the knowledge base in 知識庫清單 and
 *   manages its files. Admin-only, so anyone else sees only the other two tabs.
 * - 聊天使用 (`km_permission`): who may use it in chat. Admins and the knowledge base's
 *   managers set it; nobody is on it until someone is added, admins included.
 * - 檔案下載 (`km_download_setting`): who may download the files its answers cite, which
 *   its document groups and files may each narrow or open up.
 */
export default function KnowledgePermissions({
  canManageAccess,
  manage,
  onManageChange,
  chat,
  onChatChange,
  chatStatus,
  copySource,
  userOptions,
  groupOptions,
  chatUserOptions,
  chatGroupOptions,
  download,
  onDownloadChange,
  downloadStatus,
}: {
  canManageAccess: boolean;
  manage: PrincipalLists;
  onManageChange: (lists: PrincipalLists) => void;
  chat: PrincipalLists;
  onChatChange: (lists: PrincipalLists) => void;
  chatStatus: ChatListStatus;
  /** The management list the add button copies from, whether or not its tab is shown. */
  copySource: PrincipalLists;
  userOptions: PickerOption[];
  groupOptions: PickerOption[];
  /** The pickable users plus disabled ones already on the chat list, which may only go. */
  chatUserOptions: PickerOption[];
  chatGroupOptions: PickerOption[];
  download: DownloadValue;
  onDownloadChange: (update: (prev: DownloadValue) => DownloadValue) => void;
  downloadStatus: ChatListStatus;
}) {
  const localize = useLocalize();
  const [tab, setTab] = useState<PermissionTab>(canManageAccess ? 'manage' : 'chat');
  const chatReady = chatStatus === 'ready';

  const tabLabel = (label: string, badge: string | number | null) => (
    <>
      {label}
      {badge != null && (
        <span className="bg-surface-tertiary text-text-secondary ml-1.5 rounded-full px-1.5 text-xs tabular-nums">
          {badge}
        </span>
      )}
    </>
  );
  const accessLabel = (kind: AccessKind, count: number) =>
    tabLabel(localize(ACCESS_LABEL_KEYS[kind]), count);

  let downloadBadge: string | number | null = null;
  if (download.mode === 'specific') {
    downloadBadge = downloadPrincipalsOf(download).length;
  } else if (download.mode === 'all' || download.mode === 'deny') {
    downloadBadge = localize(
      download.mode === 'all' ? 'com_ui_tars_kb_dl_short_all' : 'com_ui_tars_kb_dl_short_deny',
    );
  }

  const statusLine = (status: ChatListStatus, failedKey: TranslationKeys) => (
    <>
      {status === 'loading' && (
        <div className="text-text-secondary flex items-center gap-2 text-xs" role="status">
          <Spinner className="size-4" />
          {localize('com_ui_loading')}
        </div>
      )}
      {status === 'error' && (
        <p className="text-status-error text-xs" role="alert">
          {localize(failedKey)}
        </p>
      )}
    </>
  );

  const manageFields = (
    <div className="space-y-3">
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_kb_manage_hint')}</p>
      <Picker
        id="tars-kb-manage-users"
        label={localize('com_ui_tars_kb_manage_users')}
        options={userOptions}
        selected={manage.users}
        onChange={(users) => onManageChange({ ...manage, users })}
        placeholder={localize('com_ui_tars_kb_manage_select_users')}
        chips
      />
      <Picker
        id="tars-kb-manage-groups"
        label={localize('com_ui_tars_kb_manage_groups')}
        options={groupOptions}
        selected={manage.groups}
        onChange={(groups) => onManageChange({ ...manage, groups })}
        placeholder={localize('com_ui_tars_kb_manage_select_groups')}
        chips
      />
    </div>
  );

  const chatFields = (
    <div className="space-y-3">
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_kb_chat_hint')}</p>
      {statusLine(chatStatus, 'com_ui_tars_kb_chat_load_failed')}
      <Picker
        id="tars-kb-chat-users"
        label={localize('com_ui_tars_kb_chat_users')}
        options={chatUserOptions}
        selected={chat.users}
        onChange={(users) => onChatChange({ ...chat, users })}
        placeholder={localize('com_ui_tars_kb_chat_select_users')}
        disabled={!chatReady}
        chips
      />
      <Picker
        id="tars-kb-chat-groups"
        label={localize('com_ui_tars_kb_chat_groups')}
        options={chatGroupOptions}
        selected={chat.groups}
        onChange={(groups) => onChatChange({ ...chat, groups })}
        placeholder={localize('com_ui_tars_kb_chat_select_groups')}
        disabled={!chatReady}
        chips
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          onChatChange({
            users: union(chat.users, copySource.users),
            groups: union(chat.groups, copySource.groups),
          })
        }
        disabled={!chatReady || !addsSomething(chat, copySource)}
        title={localize('com_ui_tars_kb_chat_copy_manage_hint')}
      >
        <CopyPlus className="mr-1.5 size-4" aria-hidden />
        {localize('com_ui_tars_kb_chat_copy_manage')}
      </Button>
    </div>
  );

  const downloadFields = (
    <div className="space-y-3">
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_kb_dl_hint')}</p>
      {statusLine(downloadStatus, 'com_ui_tars_kb_dl_load_failed')}
      <DownloadFields
        idPrefix="tars-kb-download"
        targetType="knowledge_base"
        value={download}
        onChange={onDownloadChange}
        disabled={downloadStatus !== 'ready'}
      />
    </div>
  );

  return (
    <section
      className="border-border-light min-w-0 self-start rounded-lg border"
      aria-label={localize('com_ui_tars_kb_permissions')}
    >
      <Tabs value={tab} onValueChange={(value) => setTab(value as PermissionTab)}>
        <div className="space-y-2 px-6 pt-4">
          <h3 className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_kb_permissions')}
          </h3>
          <TabsList variant="underline">
            {canManageAccess && (
              <TabsTrigger value="manage" variant="underline">
                {accessLabel('manage', listSize(manage))}
              </TabsTrigger>
            )}
            <TabsTrigger value="chat" variant="underline">
              {accessLabel('chat', listSize(chat))}
            </TabsTrigger>
            <TabsTrigger value="download" variant="underline">
              {tabLabel(localize('com_ui_tars_kb_download_tab'), downloadBadge)}
            </TabsTrigger>
          </TabsList>
        </div>
        {canManageAccess && <TabsContent value="manage">{manageFields}</TabsContent>}
        <TabsContent value="chat">{chatFields}</TabsContent>
        <TabsContent value="download">{downloadFields}</TabsContent>
      </Tabs>
    </section>
  );
}
