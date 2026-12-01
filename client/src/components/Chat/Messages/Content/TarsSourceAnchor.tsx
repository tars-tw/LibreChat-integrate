import React, { memo, useState } from 'react';
import { dataService } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useMessagePartsHost } from '~/Providers/MessagePartsHostContext';
import { getResponseStatus, triggerDownload } from '~/utils';
import { useLocalize } from '~/hooks';

type TarsSourceAnchorProps = {
  href: string;
  children: React.ReactNode;
};

const ERROR_KEYS: Record<number, TranslationKeys> = {
  403: 'com_ui_tars_source_download_denied',
  404: 'com_ui_tars_source_download_missing',
};

/** The file name the relay sends (`filename*=UTF-8''…`), else the linked text. */
function filenameOf(disposition: string | undefined, children: React.ReactNode): string {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return typeof children === 'string' && children ? children : 'download';
}

/**
 * A 資料來源 file link. The relay only serves a signed-in user it allows, and a plain
 * anchor carries no credentials, so a click fetches the file as the user and saves it.
 */
const TarsSourceAnchor = memo(function TarsSourceAnchor({ href, children }: TarsSourceAnchorProps) {
  const { useToast } = useMessagePartsHost();
  const showToast = useToast();
  const localize = useLocalize();
  const [busy, setBusy] = useState(false);

  const download = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const response = await dataService.getTarsSourceFile(href);
      const filename = filenameOf(response.headers['content-disposition'], children);
      triggerDownload(URL.createObjectURL(response.data), filename);
    } catch (error) {
      const status = getResponseStatus(error);
      showToast({
        status: 'error',
        message: localize((status && ERROR_KEYS[status]) || 'com_ui_download_error'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <a href={href} onClick={download} aria-busy={busy}>
      {children}
    </a>
  );
});
TarsSourceAnchor.displayName = 'TarsSourceAnchor';

export default TarsSourceAnchor;
