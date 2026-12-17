import { memo, useMemo, useState, useEffect, useContext } from 'react';
import { readyInlineScripts, loadInlineScripts } from './vendor';
import useDebounce from '~/hooks/Input/useDebounce';
import { staticResources } from '~/utils/artifacts';
import { StaticRefreshContext } from './refresh';
import { buildStaticDocument } from './document';
import { useLocalize } from '~/hooks';

/**
 * Sandpack's static sandbox minus `allow-same-origin`: the document gets an opaque origin, so it
 * can reach neither this app's cookies and storage nor the parent window, as it could not from
 * Sandpack's own domain. Popups escape the sandbox so links still open as ordinary pages.
 */
const SANDBOX = [
  'allow-scripts',
  'allow-forms',
  'allow-modals',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-presentation',
  'allow-downloads',
  'allow-pointer-lock',
].join(' ');

/** The permissions Sandpack's static template delegated to its preview frame. */
const ALLOW =
  'accelerometer; camera; encrypted-media; geolocation; gyroscope; hid; microphone; midi; clipboard-read; clipboard-write; xr-spatial-tracking;';

/** Sandpack's default recompile delay, so a streaming artifact does not reload on every token. */
const RELOAD_DELAY_MS = 200;

export default memo(function StaticPreview({ html }: { html: string }) {
  const localize = useLocalize();
  const refreshCount = useContext(StaticRefreshContext);
  const settledHtml = useDebounce(html, RELOAD_DELAY_MS);
  const [scripts, setScripts] = useState(readyInlineScripts);

  useEffect(() => {
    if (scripts != null) {
      return;
    }
    let active = true;
    loadInlineScripts().then((loaded) => {
      if (active) {
        setScripts(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [scripts]);

  const srcDoc = useMemo(
    () => (scripts == null ? null : buildStaticDocument(settledHtml, staticResources, scripts)),
    [settledHtml, scripts],
  );

  /* Held until the shipped scripts are read, so the frame does not load once from the CDN and
   * again inline. */
  if (srcDoc == null) {
    return <div className="flex h-full w-full grow flex-col" />;
  }

  return (
    <div className="flex h-full w-full grow flex-col">
      <iframe
        key={refreshCount}
        title={localize('com_ui_preview')}
        className="sp-preview-iframe"
        sandbox={SANDBOX}
        allow={ALLOW}
        srcDoc={srcDoc}
      />
    </div>
  );
});
