import React from 'react';
import { useLocalize } from '@librechat/client';
import { InfoIcon, ChevronDown } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import useDownloadCode from './useDownloadCode';
import DownloadButton from './DownloadButton';
import useCopyCode from './useCopyCode';
import { NAV_CLEARANCE } from './rows';
import CopyButton from './CopyButton';
import WrapButton from './WrapButton';
import { classes } from './classes';
import LangIcon from './LangIcon';

/** What a host's run button is told about the block it runs. */
export interface RunCodeProps {
  lang: string;
  /** The block's `<code>` element, read for its text when the button is pressed. */
  codeRef: RefObject<HTMLElement>;
  blockIndex?: number;
  /** The floating bar's button: the glyph without its label. */
  iconOnly?: boolean;
}

export interface CodeBarProps {
  lang: string;
  error?: boolean;
  plugin?: boolean | null;
  blockIndex?: number;
  allowExecution?: boolean;
  codeRef: RefObject<HTMLElement>;
  /** Whether long lines wrap. The bar offers the toggle only where `onWrap` is given. */
  isWrapped?: boolean;
  onWrap?: () => void;
  /** Draws the run button, for a host that can execute code. Without it the bar has none. */
  renderRun?: (props: RunCodeProps) => ReactNode;
  /** Whether the code under the bar is hidden. Only read when `onToggleCollapsed` is given. */
  collapsed?: boolean;
  /** Shows or hides the code; with it the bar draws the 顯示／隱藏程式碼 toggle. */
  onToggleCollapsed?: () => void;
  /** The id of the element holding the code, which the toggle controls. */
  bodyId?: string;
  /** How many lines the code has, shown beside the language once known. */
  lineCount?: number;
}

const CodeBar: React.NamedExoticComponent<CodeBarProps> = React.memo(
  ({
    lang,
    error,
    codeRef,
    blockIndex,
    renderRun,
    onWrap,
    isWrapped = false,
    plugin = null,
    allowExecution = true,
    collapsed = false,
    onToggleCollapsed,
    bodyId,
    lineCount = 0,
  }: CodeBarProps) => {
    const localize = useLocalize();
    const { isCopied, handleCopy } = useCopyCode(codeRef);
    const { isDownloaded, handleDownload } = useDownloadCode(codeRef, lang);

    return (
      <div
        className={classes(
          'bg-surface-code text-text-secondary flex items-center justify-between px-1.5 py-1.5 font-sans text-xs',
          NAV_CLEARANCE.pad,
        )}
      >
        <span className="flex items-center gap-1.5 ps-1.5 text-xs font-medium">
          <LangIcon lang={lang} className="size-3.5" />
          {lang}
          {lineCount > 0 && (
            <span className="text-text-tertiary font-normal">
              · {localize('com_ui_code_line_count', { 0: String(lineCount) })}
            </span>
          )}
        </span>
        <div className="flex items-center justify-center gap-2 print:hidden">
          {onToggleCollapsed != null && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-expanded={!collapsed}
              aria-controls={bodyId}
              className="text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-focus-subtle inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors select-none focus-visible:outline focus-visible:outline-2"
            >
              {collapsed ? localize('com_ui_show_code') : localize('com_ui_hide_code')}
              <ChevronDown
                aria-hidden="true"
                className={classes('size-3.5 transition-transform', !collapsed && 'rotate-180')}
              />
            </button>
          )}
          {plugin === true ? (
            <InfoIcon className="text-text-secondary flex h-4 w-4 gap-2" />
          ) : (
            <>
              {allowExecution === true && renderRun?.({ lang, codeRef, blockIndex })}
              {error !== true && (
                <>
                  {onWrap && !collapsed && <WrapButton isWrapped={isWrapped} onClick={onWrap} />}
                  <DownloadButton
                    isDownloaded={isDownloaded}
                    iconOnly
                    onClick={handleDownload}
                    label={localize('com_ui_download_code')}
                  />
                  <CopyButton
                    isCopied={isCopied}
                    iconOnly
                    onClick={handleCopy}
                    label={localize('com_ui_copy_code')}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  },
);

export default CodeBar;
