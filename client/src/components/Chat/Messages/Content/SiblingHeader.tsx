import { useMemo } from 'react';
import { ColumnHeader } from '@librechat/chat/components';
import { parseEphemeralAgentId } from 'librechat-data-provider';
import type { ParallelColumnHeaderProps } from '@librechat/chat/components';
import { useGetEndpointsQuery } from '~/data-provider';
import { getEndpointLabelHeader } from './tars';
import { useColumnBranch } from './branch';

/**
 * The chat package's column header, with this app's branch button. A custom endpoint's label
 * (`vLLM`) names every model it serves, so two of its models compared side by side would read the
 * same: each column instead reads its model, with the label noted beside it.
 */
export default function SiblingHeader(props: ParallelColumnHeaderProps) {
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { agentId } = props;
  const label = useMemo(() => {
    const parsed = agentId ? parseEphemeralAgentId(agentId) : null;
    if (!parsed) {
      return undefined;
    }
    return getEndpointLabelHeader(parsed, endpointsConfig?.[parsed.endpoint]?.modelDisplayLabel);
  }, [agentId, endpointsConfig]);

  return <ColumnHeader {...props} label={label} useBranch={useColumnBranch} />;
}
