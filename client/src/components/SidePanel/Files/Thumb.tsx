import { FilePreview, ImagePreview, getFileType } from '@librechat/chat/components';
import type { TFile } from 'librechat-data-provider';

/** A file's picture in a list: an image opens at full size, anything else shows its type. */
export default function FileThumb({ file }: { file?: TFile }) {
  if (file?.type?.startsWith('image') === true) {
    /* Raised over a row that is one click target, so the image still opens on its own. */
    return (
      <ImagePreview
        url={file.filepath}
        className="z-10 size-10 shrink-0"
        source={file.source}
        alt={file.filename}
      />
    );
  }
  return <FilePreview fileType={getFileType(file?.type)} file={file} />;
}
