import { fileOriginOf } from 'librechat-data-provider';
import { FilePreview, ImagePreview, getFileType } from '@librechat/chat/components';
import type { TFile } from 'librechat-data-provider';
import type { Row } from '@tanstack/react-table';
import { AgentChip, originLabelKeys } from '~/components/Chat/Input/Files/Library';
import { formatFileSize } from '~/utils';
import { useLocalize } from '~/hooks';

export default function PanelFileCell({
  row,
  showOrigin = false,
}: {
  row: Row<TFile | undefined>;
  showOrigin?: boolean;
}) {
  const localize = useLocalize();
  const file = row.original;
  return (
    <div className="flex w-full items-center gap-2">
      {file?.type?.startsWith('image') === true ? (
        <ImagePreview
          url={file.filepath}
          className="h-8 w-8 flex-shrink-0"
          source={file.source}
          alt={file.filename}
        />
      ) : (
        <FilePreview fileType={getFileType(file?.type)} file={file} />
      )}
      <div className="min-w-0 flex-1 overflow-hidden">
        <span className="block w-full truncate overflow-hidden text-xs text-ellipsis whitespace-nowrap">
          {file?.filename}
        </span>
        {file != null && (
          <span className="text-text-secondary mt-0.5 flex min-w-0 items-center gap-1 text-xs">
            {showOrigin && (
              <>
                <span className="shrink-0">
                  {localize(originLabelKeys[fileOriginOf(file.context)])}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="shrink-0">{formatFileSize(file.bytes)}</span>
            {file.agent && <AgentChip agent={file.agent} className="ms-0.5" />}
          </span>
        )}
      </div>
    </div>
  );
}
