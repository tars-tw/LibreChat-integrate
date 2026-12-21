import { useState } from 'react';
import { resolveAppUrl } from 'librechat-data-provider';
import { OGDialogHeader, OGDialogTitle, OGDialogDescription } from '@librechat/client';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { AgentItem } from '../items/types';
import {
  itemSection,
  isSharedWorkflow,
  SECTION_LABEL_KEYS,
  workflowSharedWithMe,
} from '../items/sections';
import SharedWorkflowIcon from '../SharedWorkflowIcon';
import WorkflowShareBadge from '../WorkflowShareBadge';
import { getIconForItem } from '../items/icons';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

function HeaderIcon({ item }: { item: AgentItem }) {
  const { Icon, colorClass, iconUrl } = getIconForItem(item);
  const [imgError, setImgError] = useState(false);

  if (iconUrl && !imgError) {
    return (
      <span
        className="bg-surface-fixed flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl"
        aria-hidden="true"
      >
        <img
          src={resolveAppUrl(iconUrl)}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setImgError(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={cn('flex size-12 shrink-0 items-center justify-center rounded-2xl', colorClass)}
      aria-hidden="true"
    >
      <Icon className="size-5" strokeWidth={1.75} />
    </span>
  );
}

export default function ItemDialogHeader({ item }: { item: AgentItem }) {
  const localize = useLocalize();
  const displayName = item.kind === 'builtin' ? localize(item.name as TranslationKeys) : item.name;
  const kindLabel = localize(SECTION_LABEL_KEYS[itemSection(item)]);
  const sharedWithMe = workflowSharedWithMe(item);

  return (
    <OGDialogHeader className="flex flex-row items-center gap-3 space-y-0 pe-8 pb-4 text-start">
      <HeaderIcon item={item} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <OGDialogTitle className="truncate text-base font-semibold">{displayName}</OGDialogTitle>
          {isSharedWorkflow(item) && <SharedWorkflowIcon />}
          {sharedWithMe && <WorkflowShareBadge share={sharedWithMe} />}
        </div>
        <OGDialogDescription className="text-2xs m-0 tracking-wide uppercase">
          {kindLabel}
        </OGDialogDescription>
      </div>
    </OGDialogHeader>
  );
}
