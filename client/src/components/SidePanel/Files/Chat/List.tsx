import { useMemo } from 'react';
import { Paperclip } from 'lucide-react';
import { Button, EmptyState } from '@librechat/client';
import type { TFile } from 'librechat-data-provider';
import type { ChatFile } from './files';
import { originLabelKeys } from '~/components/Chat/Input/Files/Library';
import Section from '~/components/Chat/BackgroundTasks/Section';
import { groupChatFiles, matchFiles } from './files';
import useAttachFile from '../useAttachFile';
import { PanelDate } from '../PanelColumns';
import { formatFileSize } from '~/utils';
import { useLocalize } from '~/hooks';
import useVisit from './useVisit';
import FileThumb from '../Thumb';
import FileMenu from './Menu';

function Row({
  file,
  onAttach,
  onVisit,
}: {
  file: ChatFile;
  onAttach: (file: TFile) => void;
  onVisit: (messageId: string) => void;
}) {
  return (
    <li className="hover:bg-surface-hover relative flex items-center gap-2 rounded-lg px-2 py-1.5">
      <FileThumb file={file} />
      <button
        type="button"
        title={file.filename}
        onClick={() => onAttach(file)}
        className="focus-visible:after:ring-focus-control min-w-0 flex-1 text-start text-xs after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2"
      >
        <span className="text-text-primary block truncate">{file.filename}</span>
        <span className="text-text-secondary mt-0.5 flex items-center gap-1">
          {formatFileSize(file.bytes)}
          <span aria-hidden="true">·</span>
          <PanelDate value={file.sentAt ?? file.updatedAt} />
        </span>
      </button>
      {/* Above the row's own click target, so pressing it does not attach the file as well. */}
      <div className="relative shrink-0">
        <FileMenu file={file} onVisit={onVisit} />
      </div>
    </li>
  );
}

/** The open chat's files, uploads and AI-made apart; a click attaches one to the composer, and
 *  its menu opens, downloads or locates it. */
export default function ChatFiles({
  chatId,
  files,
  library,
  query,
  onShowAll,
}: {
  chatId: string | undefined;
  files: ChatFile[];
  /** Every file, searched when the chat has no match. */
  library: TFile[];
  query: string;
  onShowAll: () => void;
}) {
  const localize = useLocalize();
  const visit = useVisit(chatId);
  const attach = useAttachFile();
  const groups = useMemo(() => groupChatFiles(files, query), [files, query]);

  if (files.length === 0) {
    return (
      <EmptyState
        icon={Paperclip}
        title={localize('com_files_chat_empty')}
        description={localize('com_files_chat_empty_hint')}
      />
    );
  }
  if (groups.length === 0) {
    const elsewhere = matchFiles(library, query).length;
    return (
      <div className="flex flex-col items-center gap-3 py-8">
        <p role="status" className="text-text-secondary text-sm">
          {localize('com_files_no_results')}
        </p>
        {elsewhere > 0 && (
          <Button variant="outline" size="sm" onClick={onShowAll}>
            {localize('com_files_found_elsewhere', { 0: String(elsewhere) })}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {groups.map((group) => (
        <Section
          key={group.origin}
          dense
          label={localize(originLabelKeys[group.origin])}
          count={group.files.length}
        >
          {group.files.map((file) => (
            <Row key={file.file_id} file={file} onAttach={attach} onVisit={visit} />
          ))}
        </Section>
      ))}
    </div>
  );
}
