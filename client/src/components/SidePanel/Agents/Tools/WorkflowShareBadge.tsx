import { TooltipAnchor } from '@librechat/client';
import type { TTarsWorkflowSharedWithMe } from 'librechat-data-provider';
import { WORKFLOW_ROLE_NAME_KEYS } from '~/components/Langflow/Share/Roles';
import { useLocalize } from '~/hooks';

/**
 * Marks a Workflow project someone else shared with the user beside its name. Langflow names every
 * user's default project "Starter Project", so the name alone does not say whose it is; the tooltip
 * names its creator and the user's role, in the share dialog's words. A non-focusable span, so it
 * can sit inside a card's button.
 */
export default function WorkflowShareBadge({ share }: { share: TTarsWorkflowSharedWithMe }) {
  const localize = useLocalize();
  const detail = localize('com_ui_tools_shared_with_me_detail', {
    name: share.ownerName,
    role: localize(WORKFLOW_ROLE_NAME_KEYS[share.role]),
  });
  return (
    <TooltipAnchor
      description={detail}
      side="top"
      render={
        <span className="bg-surface-tertiary text-text-secondary text-3xs inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 font-normal whitespace-nowrap">
          {localize('com_ui_tools_shared_with_me')}
          <span className="sr-only">{` ${detail}`}</span>
        </span>
      }
    />
  );
}
