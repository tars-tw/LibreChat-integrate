import { useId, useMemo, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Button, EmptyState, FilterInput, Skeleton } from '@librechat/client';
import type { TFile } from 'librechat-data-provider';
import type { FileOriginView } from '~/hooks/Files/useFileLibrary';
import { OriginSwitch, IntermediateSwitch } from '~/components/Chat/Input/Files/Library';
import useFileLibrary, { filterFileLibrary } from '~/hooks/Files/useFileLibrary';
import { useCachedMessages, useGetFiles } from '~/data-provider';
import { pickChatFiles, toChatFileRefs } from './Chat/files';
import { PanelContent, PanelHeader } from '~/components/ui';
import { createColumns } from './PanelColumns';
import useScope from './Chat/useScope';
import { useLocalize } from '~/hooks';
import DataTable from './PanelTable';
import ChatFiles from './Chat/List';
import ManageFiles from './Manage';

const noFiles: TFile[] = [];

function SkeletonRow() {
  return (
    <div className="flex items-center gap-2 px-2 py-1.5">
      <Skeleton className="size-8 shrink-0" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-1/4" />
      </div>
    </div>
  );
}

const skeleton = (
  <div className="space-y-1" aria-hidden="true">
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </div>
);

/**
 * The files to attach from: the open chat's own by default, or the whole library. Either way
 * they are the same library records, so whatever the chat lists is in the full list as well.
 */
export default function FilesPanel() {
  const localize = useLocalize();
  const headingId = useId();
  const switchRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [origin, setOrigin] = useState<FileOriginView>('all');
  const { chatId, scope, setScope } = useScope();
  const inChat = scope === 'chat';
  const { data: files = noFiles, isLoading, isError, refetch } = useGetFiles<TFile[]>();
  const { data: refs, isError: isChatError } = useCachedMessages(chatId ?? '', toChatFileRefs);
  const { intermediateExtensions, showIntermediate, setShowIntermediate } = useFileLibrary();

  /** The origin switch belongs to the full list: what a chat's search finds elsewhere is every
   *  origin's. */
  const shownOrigin = inChat ? 'all' : origin;
  const library = useMemo(
    () =>
      filterFileLibrary(files, { origin: shownOrigin, showIntermediate, intermediateExtensions }),
    [files, shownOrigin, showIntermediate, intermediateExtensions],
  );
  const chat = useMemo(
    () =>
      refs &&
      filterFileLibrary(pickChatFiles(refs, files), {
        origin: 'all',
        showIntermediate,
        intermediateExtensions,
      }),
    [refs, files, showIntermediate, intermediateExtensions],
  );
  const columns = useMemo(() => createColumns({ showOrigin: origin === 'all' }), [origin]);

  const chatCount = isLoading ? undefined : chat?.files.length;
  const withCount = (label: string, count?: number) =>
    count == null ? label : `${label} (${count})`;
  const intermediate = (inChat ? chat?.intermediate : library.intermediate) ?? 0;
  const intermediateSwitch =
    intermediate > 0 ? (
      <IntermediateSwitch
        count={intermediate}
        checked={showIntermediate}
        onCheckedChange={setShowIntermediate}
        className="px-1"
      />
    ) : null;

  /** The search carries over; the button pressed is gone after it, so focus moves to the way back. */
  const showMatches = () => {
    setOrigin('all');
    setScope('all');
    switchRef.current?.focus();
  };

  const renderList = () => {
    if (isError) {
      return (
        <EmptyState
          icon={Paperclip}
          description={localize('com_files_load_error')}
          action={
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {localize('com_ui_retry')}
            </Button>
          }
        />
      );
    }
    if (!inChat) {
      return (
        <DataTable
          columns={columns}
          data={library.files}
          query={query}
          footer={intermediateSwitch}
        />
      );
    }
    return (
      <div className="space-y-2">
        {chat ? (
          <ChatFiles
            chatId={chatId}
            files={chat.files}
            library={library.files}
            query={query}
            onShowAll={showMatches}
          />
        ) : (
          <EmptyState icon={Paperclip} description={localize('com_files_chat_load_error')} />
        )}
        {intermediateSwitch}
        <ManageFiles />
      </div>
    );
  };

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      className="flex h-full w-full flex-col overflow-hidden pt-2"
    >
      <PanelHeader
        titleId={headingId}
        title={
          inChat
            ? withCount(localize('com_files_scope_chat'), chatCount || undefined)
            : localize('com_files_scope_all')
        }
        action={
          chatId != null && (
            <Button
              ref={switchRef}
              variant="outline"
              size="xs"
              className="shrink-0"
              onClick={() => setScope(inChat ? 'all' : 'chat')}
            >
              {inChat
                ? localize('com_files_show_all')
                : withCount(localize('com_files_show_chat'), chatCount)}
            </Button>
          )
        }
      >
        {!inChat && <OriginSwitch value={origin} onChange={setOrigin} />}
        {(!inChat || Boolean(chatCount)) && (
          <FilterInput
            inputId="filename-filter"
            label={localize('com_files_filter')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
      </PanelHeader>
      <PanelContent
        isLoading={isLoading || (inChat && refs == null && !isChatError)}
        skeleton={skeleton}
        className="px-3 pb-3"
      >
        {renderList()}
      </PanelContent>
    </div>
  );
}
