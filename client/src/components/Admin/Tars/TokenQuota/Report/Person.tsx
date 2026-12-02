import { Spinner } from '@librechat/client';
import { Hash, Coins, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import type { Tile } from '../../Audit/Tiles';
import { useTarsTokenReportUserQuery } from '~/data-provider';
import EmbeddingUsage from './EmbeddingUsage';
import { formatTokens } from './helpers';
import Tiles from '../../Audit/Tiles';
import { useLocalize } from '~/hooks';
import Trend from './Trend';

/**
 * One person's usage for a period: tokens with the input and output split,
 * calls, the day-by-day series and the embedding usage their chats spent. The
 * page shows it when the report is narrowed to one person, and the group panel
 * when a member is opened, so both read the same.
 */
export default function Person({
  userId,
  range,
  locale,
}: {
  userId: string;
  range: { start_date: string; end_date: string };
  locale: string;
}) {
  const localize = useLocalize();
  const usageQuery = useTarsTokenReportUserQuery({ ...range, user_id: userId });
  const usage = usageQuery.data;

  if (usageQuery.isFetching && usage == null) {
    return (
      <div className="flex h-32 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const tiles: Tile[] =
    usage == null
      ? []
      : [
          {
            key: 'tokens',
            label: localize('com_ui_tars_report_col_tokens'),
            value: formatTokens(usage.total_tokens),
            icon: Coins,
            tint: 'bg-series-2/15 text-series-2',
          },
          {
            key: 'input',
            label: localize('com_ui_tars_usage_input_tokens'),
            value: formatTokens(usage.prompt_tokens),
            icon: ArrowUpRight,
            tint: 'bg-series-4/15 text-series-4',
          },
          {
            key: 'output',
            label: localize('com_ui_tars_usage_output_tokens'),
            value: formatTokens(usage.completion_tokens),
            icon: ArrowDownLeft,
            tint: 'bg-series-8/15 text-series-8',
          },
          {
            key: 'calls',
            label: localize('com_ui_tars_report_col_logs'),
            value: formatTokens(usage.log_count),
            icon: Hash,
            tint: 'bg-series-7/15 text-series-7',
          },
        ];

  return (
    <div className="@container space-y-4">
      {usage == null ? (
        <p className="text-text-secondary py-8 text-center text-sm">
          {localize('com_ui_tars_audit_no_data')}
        </p>
      ) : (
        <>
          <Tiles
            tiles={tiles}
            label={localize('com_ui_tars_report_person_overview')}
            className="grid-cols-2 @3xl:grid-cols-4"
          />
          <Trend
            days={usage.daily_usage}
            title={localize('com_ui_tars_report_daily_usage')}
            locale={locale}
            compact
          />
        </>
      )}
      <EmbeddingUsage range={range} userId={userId} compact />
    </div>
  );
}
