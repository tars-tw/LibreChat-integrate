import { useEffect } from 'react';
import { useWatch } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import useStartModel from '~/hooks/Tars/useStartModel';
import { refreshTarsModels } from '~/data-provider';
import { createProviderOption } from '~/utils';

const NO_TARGET: { endpoint?: string; model?: string } = {};

/**
 * Fills a new agent's empty provider and model with the default model (模型管理), each time the
 * form is cleared for another one. A saved agent, a remote one and a model already picked are
 * left alone, and without a default the author picks as before.
 */
export default function useNewAgentModel(
  { control, setValue }: Pick<UseFormReturn<AgentForm>, 'control' | 'setValue'>,
  {
    isNew,
    endpoints,
    tarsAuth,
  }: {
    isNew: boolean;
    /** The providers the builder offers. */
    endpoints: string[];
    tarsAuth?: boolean;
  },
): void {
  const queryClient = useQueryClient();
  const [provider, model, binding] = useWatch({
    control,
    name: ['provider', 'model', 'sdk_runtime'],
  });
  const providerName = typeof provider === 'string' ? provider : provider?.value;
  const isBlank = isNew && !providerName && !model && binding == null;
  const start = useStartModel(isBlank, endpoints);
  const { endpoint: startEndpoint, model: startModel } =
    start.state === 'found' ? start : NO_TARGET;

  const refreshes = isNew && tarsAuth === true;
  useEffect(() => {
    if (refreshes) {
      refreshTarsModels(queryClient);
    }
  }, [refreshes, queryClient]);

  /** Not an edit of the author's, so neither field turns dirty. */
  useEffect(() => {
    if (!startEndpoint || !startModel) {
      return;
    }
    setValue('provider', createProviderOption(startEndpoint));
    setValue('model', startModel);
  }, [startEndpoint, startModel, setValue]);
}
