import { useId, useMemo, useRef, useState } from 'react';
import { Radio, Spinner } from '@librechat/client';
import type { TTarsNotificationTemplateDetail } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useTarsNotificationPreviewQuery } from '~/data-provider';
import LoadFailed from '../LoadFailed';
import { useLocalize } from '~/hooks';
import TeamsCard from './Card';

type Format = 'email' | 'text' | 'teams';

const FORMATS: { value: Format; labelKey: TranslationKeys }[] = [
  { value: 'email', labelKey: 'com_ui_tars_notif_tpl_format_email' },
  { value: 'text', labelKey: 'com_ui_tars_notif_tpl_format_text' },
  { value: 'teams', labelKey: 'com_ui_tars_notif_tpl_format_teams' },
];

/** Sample fields that only describe a problem; a success preview leaves them empty. */
const PROBLEM_FIELDS: Record<string, string | string[]> = { message: '', failed_items: [] };

/**
 * The sample values to lay over the template's own for one result: its code and label,
 * and for a success no problem message or failed items (empty fields are left out).
 */
export function outcomeVariables(
  template: TTarsNotificationTemplateDetail,
  outcome: string,
): Record<string, string | string[]> {
  const keys = new Set(template.variables.map((variable) => variable.key));
  const label = template.outcomes.find((option) => option.value === outcome)?.label ?? outcome;
  const variables: Record<string, string | string[]> = {};
  if (keys.has('status')) {
    variables.status = outcome;
  }
  if (keys.has('status_label')) {
    variables.status_label = label;
  }
  if (outcome === 'success') {
    for (const [key, value] of Object.entries(PROBLEM_FIELDS)) {
      if (keys.has(key)) {
        variables[key] = value;
      }
    }
  }
  return variables;
}

/**
 * The mail exactly as pwc_tars renders it, in a frame that runs nothing: no scripts, so
 * the template's HTML cannot reach the page. Same-origin only to read its height.
 */
function EmailFrame({ html, title }: { html: string; title: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);

  const fit = () => {
    const body = frameRef.current?.contentDocument?.body;
    if (body != null) {
      setHeight(Math.min(Math.max(body.scrollHeight + 24, 240), 1600));
    }
  };

  return (
    <iframe
      ref={frameRef}
      title={title}
      srcDoc={html}
      sandbox="allow-same-origin"
      onLoad={fit}
      style={{ height }}
      className="border-border-light w-full rounded-lg border"
    />
  );
}

/** One template rendered for a chosen result, as mail, plain text or a Teams card. */
export default function TemplatePreview({
  template,
}: {
  template: TTarsNotificationTemplateDetail;
}) {
  const localize = useLocalize();
  const outcomeId = useId();
  const formatId = useId();
  const [outcome, setOutcome] = useState(
    template.outcomes.find((option) => option.value === 'failed')?.value ??
      template.outcomes[0]?.value ??
      '',
  );
  const [format, setFormat] = useState<Format>('email');
  const variables = useMemo(() => outcomeVariables(template, outcome), [template, outcome]);
  const preview = useTarsNotificationPreviewQuery(template.id, variables);
  const data = preview.data;

  const body = () => {
    if (preview.isError) {
      return <LoadFailed onRetry={() => void preview.refetch()} />;
    }
    if (data == null) {
      return (
        <div className="flex h-60 items-center justify-center">
          <Spinner />
        </div>
      );
    }
    if (format === 'teams') {
      return (
        <div className="bg-surface-secondary space-y-2 rounded-lg p-4">
          <TeamsCard card={data.card} />
          <p className="text-text-tertiary text-xs">
            {localize('com_ui_tars_notif_tpl_teams_note')}
          </p>
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <dl className="border-border-light bg-surface-secondary grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-lg border px-3 py-2 text-sm">
          <dt className="text-text-secondary">{localize('com_ui_tars_notif_tpl_subject')}</dt>
          <dd className="text-text-primary font-medium break-words">{data.subject}</dd>
        </dl>
        {format === 'email' ? (
          <EmailFrame html={data.html} title={localize('com_ui_tars_notif_tpl_format_email')} />
        ) : (
          <pre className="border-border-light bg-surface-primary text-text-primary max-h-[70vh] overflow-auto rounded-lg border p-4 font-sans text-sm whitespace-pre-wrap">
            {data.text}
          </pre>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {template.outcomes.length > 0 && (
          <div className="flex items-center gap-2">
            <span id={outcomeId} className="text-text-secondary text-sm">
              {localize('com_ui_tars_notif_tpl_outcome')}
            </span>
            <Radio
              aria-labelledby={outcomeId}
              size="sm"
              options={template.outcomes.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
              value={outcome}
              onChange={setOutcome}
            />
          </div>
        )}
        <div className="flex items-center gap-2">
          <span id={formatId} className="text-text-secondary text-sm">
            {localize('com_ui_tars_notif_tpl_format')}
          </span>
          <Radio
            aria-labelledby={formatId}
            size="sm"
            options={FORMATS.map((option) => ({
              value: option.value,
              label: localize(option.labelKey),
            }))}
            value={format}
            onChange={(value) => setFormat(value as Format)}
          />
        </div>
        {preview.isFetching && data != null && <Spinner className="size-4" />}
      </div>
      {body()}
    </div>
  );
}
