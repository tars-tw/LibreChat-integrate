import { Spinner } from '@librechat/client';
import type { TTarsEdaJob } from 'librechat-data-provider';
import { isJobFinished } from './shared';
import { useLocalize } from '~/hooks';

/** One line for a job that is still running; nothing once it has finished. */
export default function JobProgress({ job }: { job: TTarsEdaJob | undefined }) {
  const localize = useLocalize();
  if (!job || isJobFinished(job.state)) {
    return null;
  }
  return (
    <p className="text-text-secondary flex items-center gap-2 text-xs" aria-live="polite">
      <Spinner className="size-3" />
      {job.total
        ? localize('com_ui_tars_eda_job_progress', { done: job.done ?? 0, total: job.total })
        : localize('com_ui_tars_eda_job_queued')}
    </p>
  );
}
