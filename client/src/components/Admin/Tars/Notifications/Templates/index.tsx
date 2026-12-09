import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Send, FileText, ChevronDown } from 'lucide-react';
import {
  Chip,
  Button,
  Spinner,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@librechat/client';
import type {
  TTarsNotificationTemplate,
  TTarsNotificationTemplateDetail,
} from 'librechat-data-provider';
import {
  useTarsNotificationTemplateQuery,
  useTarsNotificationChannelsQuery,
  useTarsNotificationTemplatesQuery,
} from '~/data-provider';
import { formatDateTime } from '../../Users/helpers';
import TemplateTestDialog from './Test';
import TemplatePreview from './Preview';
import LoadFailed from '../LoadFailed';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** What each `{{ name }}` in the template stands for, with the sample the preview uses. */
function Variables({ template }: { template: TTarsNotificationTemplateDetail }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="quiet" size="sm" className="-ml-2">
          <ChevronDown
            className={cn('icon-sm mr-1 transition-transform', open && 'rotate-180')}
            aria-hidden
          />
          {localize('com_ui_tars_notif_tpl_variables', { 0: String(template.variables.length) })}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">
        <div className="border-border-light overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="bg-surface-secondary text-text-secondary">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {localize('com_ui_tars_notif_tpl_variable')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {localize('com_ui_tars_notif_tpl_variable_label')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {localize('com_ui_tars_notif_tpl_variable_sample')}
                </th>
              </tr>
            </thead>
            <tbody>
              {template.variables.map((variable) => (
                <tr key={variable.key} className="border-border-light border-t">
                  <td className="text-text-primary px-3 py-2 font-mono text-xs whitespace-nowrap">
                    {`{{ ${variable.key} }}`}
                  </td>
                  <td className="text-text-primary px-3 py-2">{variable.label}</td>
                  <td className="text-text-secondary px-3 py-2 break-words">
                    {Array.isArray(variable.sample) ? variable.sample.join('、') : variable.sample}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** One template: what it is, how it looks for each result, and a way to send it once. */
function TemplateDetail({
  summary,
  onTest,
}: {
  summary: TTarsNotificationTemplate;
  onTest: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const detail = useTarsNotificationTemplateQuery(summary.id);

  return (
    <section aria-labelledby={`tars-notif-tpl-${summary.id}`} className="space-y-4">
      <div className="border-border-light bg-surface-secondary flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border p-4">
        <span className="bg-series-4/15 flex size-9 shrink-0 items-center justify-center rounded-lg">
          <FileText className="text-series-4 size-4.5" aria-hidden />
        </span>
        <div className="min-w-[12rem] flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id={`tars-notif-tpl-${summary.id}`}
              className="text-text-primary text-base font-semibold"
            >
              {summary.name}
            </h2>
            {summary.is_system && (
              <Chip tone="info">{localize('com_ui_tars_notif_tpl_system')}</Chip>
            )}
            {summary.is_default && (
              <Chip tone="success">{localize('com_ui_tars_notif_tpl_default')}</Chip>
            )}
          </div>
          <p className="text-text-secondary text-sm">
            {[
              summary.event_name,
              summary.locale === 'zh-Hant'
                ? localize('com_ui_tars_notif_tpl_locale_zh_hant')
                : summary.locale,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="text-text-tertiary text-xs">
            {summary.is_system
              ? localize('com_ui_tars_notif_tpl_system_note')
              : summary.updated_at != null &&
                localize('com_ui_tars_notif_rule_updated', {
                  0: formatDateTime(summary.updated_at, i18n.language),
                })}
          </p>
        </div>
        <Button variant="outline" onClick={onTest}>
          <Send className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_tars_notif_tpl_test')}
        </Button>
      </div>

      {detail.isError && <LoadFailed onRetry={() => void detail.refetch()} />}
      {detail.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {detail.data != null && (
        <>
          <TemplatePreview template={detail.data} />
          <Variables template={detail.data} />
        </>
      )}
    </section>
  );
}

/**
 * 通知範本: how each event's notification reads. Only pwc_tars's system template exists
 * for now, so this previews it for every result and sends test copies; editing comes later.
 */
export default function TemplatesTab() {
  const localize = useLocalize();
  const templates = useTarsNotificationTemplatesQuery();
  const channels = useTarsNotificationChannelsQuery();
  const [testing, setTesting] = useState<TTarsNotificationTemplate | null>(null);

  if (templates.isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (templates.isError || templates.data == null) {
    return <LoadFailed onRetry={() => void templates.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <p className="text-text-secondary max-w-3xl text-sm">
        {localize('com_ui_tars_notif_tpl_intro')}
      </p>
      {templates.data.length === 0 && (
        <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_notif_tpl_empty')}
        </p>
      )}
      {templates.data.map((template) => (
        <TemplateDetail key={template.id} summary={template} onTest={() => setTesting(template)} />
      ))}
      {testing != null && channels.data != null && (
        <TemplateTestDialog
          template={testing}
          channels={channels.data}
          onClose={() => setTesting(null)}
        />
      )}
    </div>
  );
}
