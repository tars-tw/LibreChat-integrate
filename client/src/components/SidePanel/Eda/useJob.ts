import type { TTarsEdaJob } from 'librechat-data-provider';
import { useGetStartupConfig, useTarsEdaRuleQuery } from '~/data-provider';
import { isJobFinished } from './shared';

const DEFAULT_POLL_MS = 3000;

/**
 * Follows one job of the engine's queue until it finishes. `command` is the reading
 * command for that kind of job (`job.result`, or `gate.report` for an impact check).
 */
export default function useJob<TJob extends TTarsEdaJob>(
  ownerId: string,
  command: 'job.result' | 'gate.report',
  job: string | null,
): TJob | undefined {
  const { data: startupConfig } = useGetStartupConfig();
  const pollMs = startupConfig?.tarsEdaJobPollMs ?? DEFAULT_POLL_MS;
  const { data } = useTarsEdaRuleQuery<TJob>(
    ownerId,
    command,
    { job },
    {
      enabled: job != null,
      refetchInterval: (latest) => (isJobFinished(latest?.state) ? false : pollMs),
    },
  );
  return job == null ? undefined : data;
}
