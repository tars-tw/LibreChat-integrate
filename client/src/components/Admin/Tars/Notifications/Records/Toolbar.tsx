import { RefreshCw } from 'lucide-react';
import { Radio, Button, Spinner, FilterInput } from '@librechat/client';
import type { ReactNode } from 'react';
import type { RecordRange } from './helpers';
import { RECORD_RANGES } from './helpers';
import { useLocalize } from '~/hooks';

/** The search, the date range and a refresh over either record list, with its own filters between. */
export default function Toolbar({
  idPrefix,
  searchLabel,
  keyword,
  onKeyword,
  range,
  onRange,
  refreshing,
  onRefresh,
  children,
}: {
  idPrefix: string;
  searchLabel: string;
  keyword: string;
  onKeyword: (value: string) => void;
  range: RecordRange;
  onRange: (range: RecordRange) => void;
  refreshing: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  const localize = useLocalize();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <FilterInput
        inputId={`${idPrefix}-search`}
        label={searchLabel}
        value={keyword}
        onChange={(event) => onKeyword(event.target.value)}
        onClear={() => onKeyword('')}
        containerClassName="min-w-[14rem] flex-1 md:max-w-xs"
      />
      {children}
      <Radio
        aria-label={localize('com_ui_tars_notif_range')}
        size="sm"
        options={RECORD_RANGES.map((option) => ({
          value: option.value,
          label: localize(option.labelKey),
        }))}
        value={range}
        onChange={(value) => onRange(value as RecordRange)}
      />
      <Button
        variant="outline"
        size="sm"
        className="ml-auto"
        disabled={refreshing}
        onClick={onRefresh}
      >
        {refreshing ? (
          <Spinner className="icon-sm mr-1" />
        ) : (
          <RefreshCw className="icon-sm mr-1" aria-hidden />
        )}
        {localize('com_ui_tars_notif_refresh')}
      </Button>
    </div>
  );
}
