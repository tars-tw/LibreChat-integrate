import { useId, useRef, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { DialogImage } from '@librechat/chat/components';
import { Button, DropdownPopup } from '@librechat/client';
import { apiBaseUrl, FileSources } from 'librechat-data-provider';
import { Download, Ellipsis, Eye, MessageSquare } from 'lucide-react';
import { getPreviewKind, shouldUseExtractedTextPreview } from '@librechat/chat';
import type { TFile } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import type { ChatFile } from './files';
import {
  useAttachmentLink,
  isLocallyStoredSource,
} from '~/components/Chat/Messages/Content/Parts/LogLink';
import FilePreviewDialog from '~/components/Chat/Messages/Content/FilePreviewDialog';
import { toAbsoluteFilePath, triggerDownload } from '~/utils';
import { useLocalize } from '~/hooks';

const isImage = (file: TFile): boolean => file.type?.startsWith('image/') === true;

const canDownload = (file: TFile): boolean =>
  isLocallyStoredSource(file.source) ||
  (file.source === FileSources.execute_code && Boolean(file.filepath));

const canPreview = (file: TFile): boolean => {
  if (isImage(file)) {
    return Boolean(file.filepath);
  }
  const kind = getPreviewKind(file.filename ?? '', file.type, file.source);
  return (
    (isLocallyStoredSource(file.source) && Boolean(kind)) ||
    shouldUseExtractedTextPreview(file.llmDeliveryPath)
  );
};

/** What else a listed file can do: open, download, or show the message it is in. */
export default function FileMenu({
  file,
  onVisit,
}: {
  file: ChatFile;
  onVisit: (messageId: string) => void;
}) {
  const menuId = useId();
  const localize = useLocalize();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const { handleDownload } = useAttachmentLink({
    href: file.filepath,
    filename: file.filename,
    file_id: file.file_id,
    user: file.user,
    source: file.source,
  });

  const items: MenuItemProps[] = [
    {
      icon: <Eye className="size-4" aria-hidden="true" />,
      label: localize('com_ui_preview'),
      show: canPreview(file),
      onClick: () => setIsPreviewing(true),
    },
    {
      icon: <Download className="size-4" aria-hidden="true" />,
      label: localize('com_ui_download'),
      show: canDownload(file),
      disabled: isDownloading,
      onClick: (event) => {
        setIsDownloading(true);
        void handleDownload(event).finally(() => setIsDownloading(false));
      },
    },
    {
      icon: <MessageSquare className="size-4" aria-hidden="true" />,
      label: localize('com_files_go_to_message'),
      onClick: () => onVisit(file.messageId),
    },
  ];

  const renderPreview = () => {
    if (!isImage(file)) {
      return (
        <FilePreviewDialog
          open
          onOpenChange={setIsPreviewing}
          triggerRef={triggerRef}
          fileName={file.filename}
          fileId={file.file_id}
          fileType={file.type}
          fileSource={file.source}
          fileSize={file.bytes}
          deliveryPath={file.llmDeliveryPath}
        />
      );
    }
    const src = toAbsoluteFilePath(file.filepath, apiBaseUrl());
    return (
      <DialogImage
        isOpen
        onOpenChange={setIsPreviewing}
        src={src}
        triggerRef={triggerRef}
        showDetails={false}
        title={file.filename}
        downloadImage={() => triggerDownload(src, file.filename)}
      />
    );
  };

  return (
    <>
      {/* `unmountOnHide`, not `mountByState`: the drawer looks for an open menu to tell whether an
          Escape was meant for it, and that one would be gone before it looks. */}
      <DropdownPopup
        portal
        unmountOnHide
        menuId={menuId}
        items={items}
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        finalFocus={triggerRef}
        trigger={
          <MenuButton
            ref={triggerRef}
            render={<Button variant="row-action" size="icon-sm" />}
            aria-label={localize('com_files_action_for', {
              action: localize('com_files_actions'),
              name: file.filename,
            })}
          >
            <Ellipsis className="size-4" aria-hidden="true" />
          </MenuButton>
        }
      />
      {isPreviewing && renderPreview()}
    </>
  );
}
