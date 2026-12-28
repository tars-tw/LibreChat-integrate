import { useCallback, useContext, useEffect, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { ThemeContext } from '@librechat/client';
import type { RefObject } from 'react';
import type { LangflowAppearance } from '~/utils/langflow';
import { normalizeLocale } from '~/locales/i18n';
import store from '~/store';

/** Marks what this page posts into the Workflow iframe (langflow_tars `customization/utils/tars-appearance.ts`). */
export const WORKFLOW_HOST_MESSAGE_SOURCE = 'tars-librechat';

/**
 * This page's theme and language as the Workflow iframe takes them: "system" and the
 * high-contrast modes as the light or dark they resolve to, the language as its locale.
 */
export function useWorkflowAppearance(): LangflowAppearance {
  const { resolvedMode } = useContext(ThemeContext);
  const language = normalizeLocale(useRecoilValue(store.lang));
  return useMemo(() => ({ theme: resolvedMode, language }), [resolvedMode, language]);
}

/**
 * Keeps the iframe in `frameRef` on `appearance` without reloading it. The sign-in address
 * carries the first values, so this posts each change; the returned handler is for the iframe's
 * `load`, covering a change made while it was still loading.
 */
export function useWorkflowAppearanceSync(
  frameRef: RefObject<HTMLIFrameElement | null>,
  origin: string,
  appearance: LangflowAppearance,
): () => void {
  const post = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage(
      { source: WORKFLOW_HOST_MESSAGE_SOURCE, type: 'appearance', ...appearance },
      origin,
    );
  }, [frameRef, origin, appearance]);
  useEffect(post, [post]);
  return post;
}
