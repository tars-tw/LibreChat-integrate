import { useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { QueryKeys, resolveTarsTokenProvider } from 'librechat-data-provider';
import type {
  TConversation,
  TTarsMyTokenQuota,
  TTarsMeteredProvider,
} from 'librechat-data-provider';
import { useTarsMyTokenQuotasQuery, useGetAgentByIdQuery } from '~/data-provider';

export interface TokenQuotaGuard {
  provider: TTarsMeteredProvider | null;
  quota: TTarsMyTokenQuota | undefined;
  exceeded: boolean;
}

/** The quota the conversation's next turn spends: a saved agent's own model decides it. */
export default function useTokenQuotaGuard(
  conversation: Pick<TConversation, 'model' | 'agent_id'> | null | undefined,
): TokenQuotaGuard {
  const { data: quotas = [] } = useTarsMyTokenQuotasQuery();
  const agentId = conversation?.agent_id;
  const { data: agent } = useGetAgentByIdQuery(agentId, {
    enabled: !!agentId && agentId.startsWith('agent_'),
  });
  const model = agent?.model ?? conversation?.model;

  return useMemo(() => {
    const provider = resolveTarsTokenProvider(model);
    const quota = provider == null ? undefined : quotas.find((item) => item.provider === provider);
    const exceeded = quota?.quota_exceeded === true && quota.unlimited !== true;
    return { provider, quota, exceeded };
  }, [model, quotas]);
}

export function useRefreshQuotaAfterReply(isSubmitting: boolean): void {
  const queryClient = useQueryClient();
  const wasSubmitting = useRef(false);

  useEffect(() => {
    if (wasSubmitting.current && !isSubmitting) {
      queryClient.invalidateQueries([QueryKeys.tarsMyTokenQuotas]);
    }
    wasSubmitting.current = isSubmitting === true;
  }, [isSubmitting, queryClient]);
}
