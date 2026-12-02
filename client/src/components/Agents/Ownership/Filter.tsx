import { useId, useMemo } from 'react';
import { Radio } from '@librechat/client';
import type { TAgentOwnershipFilter } from '~/store/ownership';
import {
  AGENT_OWNERSHIP_FILTERS,
  OWNERSHIP_FILTER_LABELS,
  isAgentOwnershipFilter,
} from './ownership';
import { useLocalize } from '~/hooks';

/**
 * The 我的 / 分享給我 / 其他人 / 全部 switch over an agent list. 其他人 is offered only while
 * the list has such agents (the admin capability) or it is the remembered choice.
 */
export default function OwnershipFilter({
  value,
  onChange,
  hasOthers,
  className,
}: {
  value: TAgentOwnershipFilter;
  onChange: (filter: TAgentOwnershipFilter) => void;
  hasOthers: boolean;
  className?: string;
}) {
  const localize = useLocalize();
  const labelId = useId();
  const options = useMemo(
    () =>
      AGENT_OWNERSHIP_FILTERS.filter(
        (filter) => filter !== 'other' || hasOthers || value === 'other',
      ).map((filter) => ({ value: filter, label: localize(OWNERSHIP_FILTER_LABELS[filter]) })),
    [hasOthers, value, localize],
  );

  return (
    <div className={className}>
      <span id={labelId} className="sr-only">
        {localize('com_ui_tars_agent_filter_label')}
      </span>
      <Radio
        options={options}
        value={value}
        onChange={(next) => {
          if (isAgentOwnershipFilter(next)) {
            onChange(next);
          }
        }}
        size="sm"
        tone="raised"
        fullWidth
        aria-labelledby={labelId}
      />
    </div>
  );
}
