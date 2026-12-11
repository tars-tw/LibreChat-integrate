import { useId, useMemo, useRef, useState } from 'react';
import { Radio, Spinner } from '@librechat/client';
import type {
  TTarsNotificationPreview,
  TTarsNotificationTemplateDetail,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useTarsNotificationPreviewQuery } from '~/data-provider';
import LoadFailed from '../LoadFailed';
import { useLocalize } from '~/hooks';
import TeamsCard from './Card';

export type Format = 'email' | 'teams';

const FORMATS: { value: Format; labelKey: TranslationKeys }[] = [
  { value: 'email', labelKey: 'com_ui_tars_notif_tpl_format_email' },
  { value: 'teams', labelKey: 'com_ui_tars_notif_tpl_format_teams' },
];

/** Sample fields that only describe a problem; a success preview leaves them empty. */
const PROBLEM_FIELDS: Record<string, string | string[]> = { message: '', failed_items: [] };

/**
 * The sample values to lay over the template's own for one result: its code, label and
 * colour (pwc_tars `outcome_variables` sends the last two with every event), and for a
 * success no problem message or failed items (empty fields are left out).
 */
export function outcomeVariables(
  template: TTarsNotificationTemplateDetail,
  outcome: string,
): Record<string, string | string[]> {
  const keys = new Set(template.variables.map((variable) => variable.key));
  const option = template.outcomes.find((item) => item.value === outcome);
  const variables: Record<string, string | string[]> = { status_label: option?.label ?? outcome };
  if (option?.tone != null) {
    variables.tone = option.tone;
  }
  if (keys.has('status')) {
    variables.status = outcome;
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

/** The result shown and how, and the sample values that result brings. */
export function usePreviewChoice(template: TTarsNotificationTemplateDetail) {
  const [outcome, setOutcome] = useState(
    template.outcomes.find((option) => option.value === 'failed')?.value ??
      template.outcomes[0]?.value ??
      '',
  );
  const [format, setFormat] = useState<Format>('email');
  const variables = useMemo(() => outcomeVariables(template, outcome), [template, outcome]);
  return { outcome, setOutcome, format, setFormat, variables };
}

/**
 * 範例結果 (only when the event has more than one: the colour and wording follow it) and
 * 預覽樣式, the email or the Teams card.
 */
export function PreviewToolbar({
  template,
  outcome,
  onOutcome,
  format,
  onFormat,
  busy = false,
}: {
  template: TTarsNotificationTemplateDetail;
  outcome: string;
  onOutcome: (outcome: string) => void;
  format: Format;
  onFormat: (format: Format) => void;
  busy?: boolean;
}) {
  const localize = useLocalize();
  const outcomeId = useId();
  const formatId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      {template.outcomes.length > 1 && (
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
            onChange={onOutcome}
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
          onChange={(value) => onFormat(value as Format)}
        />
      </div>
      {busy && <Spinner className="size-4" />}
    </div>
  );
}

/** A rendered notification: the subject line over the mail, or the Teams card. */
export function PreviewBody({
  data,
  format,
}: {
  data: TTarsNotificationPreview | null | undefined;
  format: Format;
}) {
  const localize = useLocalize();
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
        <p className="text-text-tertiary text-xs">{localize('com_ui_tars_notif_tpl_teams_note')}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <dl className="border-border-light bg-surface-secondary grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-lg border px-3 py-2 text-sm">
        <dt className="text-text-secondary">{localize('com_ui_tars_notif_tpl_subject')}</dt>
        <dd className="text-text-primary font-medium break-words">{data.subject}</dd>
      </dl>
      <EmailFrame html={data.html} title={localize('com_ui_tars_notif_tpl_format_email')} />
    </div>
  );
}

/**
 * One saved template rendered with sample data, as the email or the Teams card. An event
 * with more than one result offers each, since the colour and wording follow it.
 */
export default function TemplatePreview({
  template,
}: {
  template: TTarsNotificationTemplateDetail;
}) {
  const choice = usePreviewChoice(template);
  const preview = useTarsNotificationPreviewQuery(template.id, choice.variables);

  return (
    <div className="space-y-3">
      <PreviewToolbar
        template={template}
        outcome={choice.outcome}
        onOutcome={choice.setOutcome}
        format={choice.format}
        onFormat={choice.setFormat}
        busy={preview.isFetching && preview.data != null}
      />
      {preview.isError ? (
        <LoadFailed onRetry={() => void preview.refetch()} />
      ) : (
        <PreviewBody data={preview.data} format={choice.format} />
      )}
    </div>
  );
}
