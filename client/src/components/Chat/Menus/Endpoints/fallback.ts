import { useEffect, useRef } from 'react';
import { useAtomValue } from 'jotai';
import { isSubmittingFamily } from '@librechat/chat/react';
import { Constants, isAgentsEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { Endpoint } from '~/common';

/**
 * A TARS new chat can start on an endpoint that has no model to offer: no key, no allowed
 * model, or an empty list. Moves it to the default model, or without one to the first endpoint
 * that has a model, once every endpoint listed ahead of that one has answered. Saved
 * conversations keep their endpoint, and a message being sent is never interrupted, since
 * switching starts the chat over.
 */
export default function useEndpointFallback({
  enabled,
  endpoint,
  endpoints,
  preferred,
  onSelect,
  getConversation,
}: {
  /** False until the allowed models are known, and wherever the chat's own choice must stand. */
  enabled: boolean;
  /** The conversation's endpoint, since the picker's `selectedValues` trails it. */
  endpoint?: string | null;
  endpoints: Endpoint[];
  /** The model an admin made the start of new chats, while an endpoint lists it. */
  preferred?: { endpoint: Endpoint; model: string };
  onSelect: (endpoint: Endpoint, model: string) => void;
  getConversation: () => TConversation | null;
}) {
  const isSubmitting = useAtomValue(isSubmittingFamily(0));
  /** The endpoint last replaced: the effect can run again before the new one arrives. */
  const replacedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || isSubmitting || !endpoint || isAgentsEndpoint(endpoint)) {
      return;
    }
    /** `hasModels` also covers a list still loading and one that failed and can be retried. */
    if (endpoints.some((item) => item.value === endpoint && item.hasModels)) {
      replacedRef.current = null;
      return;
    }
    if (
      replacedRef.current === endpoint ||
      getConversation()?.conversationId !== Constants.NEW_CONVO
    ) {
      return;
    }
    const fallback =
      preferred?.endpoint ?? endpoints.find((item) => item.isLoading || item.models?.length);
    const model = preferred?.model ?? fallback?.models?.[0]?.name;
    if (!fallback || fallback.isLoading || !model) {
      return;
    }
    replacedRef.current = endpoint;
    onSelect(fallback, model);
  }, [enabled, isSubmitting, endpoint, endpoints, preferred, onSelect, getConversation]);
}
