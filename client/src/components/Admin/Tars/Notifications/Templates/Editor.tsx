import { useId, useMemo, useState, useEffect } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import {
  Chip,
  Alert,
  Input,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsNotificationEvent,
  TTarsNotificationPreview,
  TTarsNotificationTemplateDetail,
} from 'librechat-data-provider';
import type { Draft, DraftFact } from './draft';
import {
  useTarsNotificationDraftPreviewQuery,
  useSaveTarsNotificationTemplateMutation,
} from '~/data-provider';
import {
  LIMITS,
  toDraft,
  moveFact,
  toContent,
  newFactId,
  textVariables,
  listPlaceholders,
} from './draft';
import { PreviewBody, PreviewToolbar, usePreviewChoice } from './Preview';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import { errorField, errorMessage } from '../helpers';
import { useDebounce, useLocalize } from '~/hooks';
import { TextField, HideToggle } from './Fields';
import { Section } from '../Rules/fields';
import { cn } from '~/utils';

const PREVIEW_DELAY_MS = 400;

type Issue = { field?: string; message: string };

/** The fields the form can point at; any other `field` is reported above the form. */
const FIELD_PATTERN =
  /^(subject|title|summary|message\.(label|value)|action\.label|facts\.\d+\.(label|value)|lists\.\d+\.label)$/;

/** One fact: its name and value, moved, hidden or removed. */
function FactRow({
  fact,
  index,
  count,
  variables,
  issue,
  onChange,
  onMove,
  onRemove,
}: {
  fact: DraftFact;
  index: number;
  count: number;
  variables: TTarsNotificationTemplateDetail['variables'];
  issue: Issue | null;
  onChange: (fact: DraftFact) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  const localize = useLocalize();
  const id = useId();
  const name = fact.label || localize('com_ui_tars_notif_tpl_fact_n', { 0: String(index + 1) });
  const errorOf = (part: 'label' | 'value') =>
    issue?.field === `facts.${index}.${part}` ? issue.message : undefined;
  const labelError = errorOf('label');

  return (
    <li
      className={cn(
        'border-border-light bg-surface-primary space-y-2 rounded-lg border p-3',
        fact.hidden && 'opacity-60',
      )}
    >
      <div className="flex items-center gap-2">
        <Input
          aria-label={localize('com_ui_tars_notif_tpl_fact_label', { 0: String(index + 1) })}
          aria-invalid={labelError != null}
          className="h-8 max-w-[14rem]"
          value={fact.label}
          maxLength={LIMITS.label}
          placeholder={localize('com_ui_tars_notif_tpl_fact_label_placeholder')}
          onChange={(event) => onChange({ ...fact, label: event.target.value })}
        />
        {fact.hidden && <Chip tone="neutral">{localize('com_ui_tars_notif_tpl_hidden')}</Chip>}
        <div className="ms-auto flex items-center">
          <Button
            variant="ghost"
            size="icon-button-sm"
            disabled={index === 0}
            aria-label={localize('com_ui_tars_notif_tpl_move_up', { 0: name })}
            title={localize('com_ui_tars_notif_tpl_move_up', { 0: name })}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-4" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-button-sm"
            disabled={index === count - 1}
            aria-label={localize('com_ui_tars_notif_tpl_move_down', { 0: name })}
            title={localize('com_ui_tars_notif_tpl_move_down', { 0: name })}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-4" aria-hidden />
          </Button>
          <HideToggle
            name={name}
            hidden={fact.hidden}
            onChange={(hidden) => onChange({ ...fact, hidden })}
          />
          <Button
            variant="ghost"
            size="icon-button-sm"
            aria-label={localize('com_ui_tars_notif_tpl_fact_remove', { 0: name })}
            title={localize('com_ui_tars_notif_tpl_fact_remove', { 0: name })}
            onClick={onRemove}
          >
            <Trash2 className="text-text-destructive size-4" aria-hidden />
          </Button>
        </div>
      </div>
      {labelError != null && <p className="text-status-error-strong text-xs">{labelError}</p>}
      <TextField
        id={`${id}-value`}
        label={localize('com_ui_tars_notif_tpl_fact_value', { 0: name })}
        hideLabel
        value={fact.value}
        onChange={(value) => onChange({ ...fact, value })}
        variables={variables}
        limit={LIMITS.factValue}
        error={errorOf('value')}
      />
    </li>
  );
}

/**
 * Edits an event's template: the wording, the facts (renamed, reordered, hidden, added)
 * and the labels of its lists and button, next to the notification as it would arrive.
 * Saving stores the admin's own template, which replaces the system one until restored.
 */
export default function TemplateEditor({
  event,
  template,
  onClose,
}: {
  event: TTarsNotificationEvent;
  template: TTarsNotificationTemplateDetail;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const save = useSaveTarsNotificationTemplateMutation();
  const [initial] = useState(() => toDraft(template.content));
  const [draft, setDraft] = useState<Draft>(initial);
  const [saveIssue, setSaveIssue] = useState<Issue | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [lastPreview, setLastPreview] = useState<TTarsNotificationPreview | null>(null);
  const ids = useId();

  const variables = useMemo(() => textVariables(template.variables), [template.variables]);
  const choice = usePreviewChoice(template);
  const sampleItems = useMemo(
    () =>
      listPlaceholders(template.variables, (n) =>
        localize('com_ui_tars_notif_tpl_sample_item', { 0: String(n) }),
      ),
    [template.variables, localize],
  );

  const content = useMemo(() => toContent(draft, template.content), [draft, template.content]);
  const serialized = JSON.stringify(content);
  const dirty = serialized !== JSON.stringify(toContent(initial, template.content));
  const settled = useDebounce(serialized, PREVIEW_DELAY_MS);
  const settledContent = useMemo(() => JSON.parse(settled), [settled]);
  const preview = useTarsNotificationDraftPreviewQuery(event.code, settledContent, {
    ...sampleItems,
    ...choice.variables,
  });
  useEffect(() => {
    if (preview.data != null) {
      setLastPreview(preview.data);
    }
  }, [preview.data]);

  const previewIssue: Issue | null = preview.isError
    ? {
        field: errorField(preview.error),
        message: errorMessage(preview.error) ?? localize('com_ui_tars_admin_error'),
      }
    : null;
  const issue = saveIssue ?? previewIssue;
  const errorAt = (field: string) => (issue?.field === field ? issue.message : undefined);
  const looseIssue = issue != null && !FIELD_PATTERN.test(issue.field ?? '') ? issue : null;

  const update = (patch: Partial<Draft>) => {
    setSaveIssue(null);
    setDraft((current) => ({ ...current, ...patch }));
  };
  const setFact = (index: number, fact: DraftFact) =>
    update({ facts: draft.facts.map((item, i) => (i === index ? fact : item)) });

  const close = () => {
    if (save.isLoading) {
      return;
    }
    if (dirty) {
      setLeaving(true);
      return;
    }
    onClose();
  };

  const submit = () => {
    save.mutate(
      { code: event.code, content },
      {
        onSuccess: (reply) => {
          showToast({
            message: reply.message ?? localize('com_ui_tars_notif_tpl_saved'),
            status: 'success',
          });
          onClose();
        },
        onError: (error) => {
          const message = errorMessage(error) ?? localize('com_ui_tars_admin_error');
          setSaveIssue({ field: errorField(error), message });
          showToast({ message, status: 'error' });
        },
      },
    );
  };

  const form = (
    <div className="space-y-5">
      {looseIssue != null && <Alert variant="error">{looseIssue.message}</Alert>}

      <Section title={localize('com_ui_tars_notif_tpl_section_heading')}>
        <TextField
          id={`${ids}-subject`}
          label={localize('com_ui_tars_notif_tpl_subject')}
          required
          value={draft.subject}
          onChange={(subject) => update({ subject })}
          variables={variables}
          limit={LIMITS.subject}
          error={errorAt('subject')}
        />
        <TextField
          id={`${ids}-title`}
          label={localize('com_ui_tars_notif_tpl_title')}
          required
          value={draft.title}
          onChange={(title) => update({ title })}
          variables={variables}
          limit={LIMITS.title}
          error={errorAt('title')}
        />
        <TextField
          id={`${ids}-summary`}
          label={localize('com_ui_tars_notif_tpl_summary')}
          multiline
          value={draft.summary}
          onChange={(summary) => update({ summary })}
          variables={variables}
          limit={LIMITS.summary}
          error={errorAt('summary')}
        />
      </Section>

      <Section
        title={localize('com_ui_tars_notif_tpl_section_facts')}
        hint={localize('com_ui_tars_notif_tpl_section_facts_hint')}
      >
        {draft.facts.length > 0 && (
          <ol className="space-y-2">
            {draft.facts.map((fact, index) => (
              <FactRow
                key={fact.id}
                fact={fact}
                index={index}
                count={draft.facts.length}
                variables={variables}
                issue={issue}
                onChange={(next) => setFact(index, next)}
                onMove={(offset) => update({ facts: moveFact(draft.facts, index, offset) })}
                onRemove={() => update({ facts: draft.facts.filter((_, i) => i !== index) })}
              />
            ))}
          </ol>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={draft.facts.length >= LIMITS.facts}
          onClick={() =>
            update({
              facts: [...draft.facts, { id: newFactId(), label: '', value: '', hidden: false }],
            })
          }
        >
          <Plus className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_tars_notif_tpl_fact_add')}
        </Button>
      </Section>

      <Section
        title={localize('com_ui_tars_notif_tpl_section_message')}
        hint={localize('com_ui_tars_notif_tpl_section_message_hint')}
      >
        <div className={cn('space-y-3', draft.message.hidden && 'opacity-60')}>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField
                id={`${ids}-message-label`}
                label={localize('com_ui_tars_notif_tpl_message_label')}
                value={draft.message.label}
                placeholder={localize('com_ui_tars_notif_tpl_message_label_placeholder')}
                onChange={(label) => update({ message: { ...draft.message, label } })}
                variables={[]}
                limit={LIMITS.label}
                error={errorAt('message.label')}
              />
            </div>
            <HideToggle
              name={localize('com_ui_tars_notif_tpl_section_message')}
              hidden={draft.message.hidden}
              onChange={(hidden) => update({ message: { ...draft.message, hidden } })}
            />
          </div>
          <TextField
            id={`${ids}-message-value`}
            label={localize('com_ui_tars_notif_tpl_message_value')}
            multiline
            value={draft.message.value}
            onChange={(value) => update({ message: { ...draft.message, value } })}
            variables={variables}
            limit={LIMITS.message}
            error={errorAt('message.value')}
          />
        </div>
      </Section>

      {draft.lists.length > 0 && (
        <Section
          title={localize('com_ui_tars_notif_tpl_section_lists')}
          hint={localize('com_ui_tars_notif_tpl_section_lists_hint')}
        >
          <ul className="space-y-2">
            {draft.lists.map((list, index) => {
              const source =
                template.variables.find((variable) => variable.key === list.items)?.label ??
                list.items;
              return (
                <li
                  key={list.items}
                  className={cn('flex items-end gap-2', list.hidden && 'opacity-60')}
                >
                  <div className="min-w-0 flex-1">
                    <TextField
                      id={`${ids}-list-${index}`}
                      label={localize('com_ui_tars_notif_tpl_list_label', { 0: source })}
                      required
                      value={list.label}
                      onChange={(label) =>
                        update({
                          lists: draft.lists.map((item, i) =>
                            i === index ? { ...item, label } : item,
                          ),
                        })
                      }
                      variables={[]}
                      limit={LIMITS.label}
                      error={errorAt(`lists.${index}.label`)}
                    />
                  </div>
                  <HideToggle
                    name={list.label || source}
                    hidden={list.hidden}
                    onChange={(hidden) =>
                      update({
                        lists: draft.lists.map((item, i) =>
                          i === index ? { ...item, hidden } : item,
                        ),
                      })
                    }
                  />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {draft.action != null && (
        <Section
          title={localize('com_ui_tars_notif_tpl_section_action')}
          hint={localize('com_ui_tars_notif_tpl_section_action_hint')}
        >
          <div className={cn('flex items-end gap-2', draft.action.hidden && 'opacity-60')}>
            <div className="min-w-0 flex-1">
              <TextField
                id={`${ids}-action`}
                label={localize('com_ui_tars_notif_tpl_action_label')}
                required
                value={draft.action.label}
                onChange={(label) =>
                  draft.action != null && update({ action: { ...draft.action, label } })
                }
                variables={[]}
                limit={LIMITS.label}
                error={errorAt('action.label')}
              />
            </div>
            <HideToggle
              name={localize('com_ui_tars_notif_tpl_section_action')}
              hidden={draft.action.hidden}
              onChange={(hidden) =>
                draft.action != null && update({ action: { ...draft.action, hidden } })
              }
            />
          </div>
        </Section>
      )}

      <p className="text-text-tertiary text-xs">{localize('com_ui_tars_notif_tpl_footer_note')}</p>
    </div>
  );

  const shown = preview.data ?? lastPreview;

  return (
    <>
      <OGDialog open onOpenChange={(open) => !open && close()}>
        <OGDialogTemplate
          title={localize('com_ui_tars_notif_tpl_edit_title')}
          description={event.name}
          showCloseButton
          className="flex h-[92dvh] w-11/12 max-w-7xl flex-col overflow-hidden"
          mainClassName="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden"
          main={
            <div className="grid gap-6 lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-h-0 pr-1 pb-2 lg:overflow-y-auto">{form}</div>
              <section
                aria-label={localize('com_ui_tars_notif_tpl_preview')}
                className="border-border-light min-h-0 space-y-3 pb-2 lg:overflow-y-auto lg:border-s lg:ps-6"
              >
                <PreviewToolbar
                  template={template}
                  outcome={choice.outcome}
                  onOutcome={choice.setOutcome}
                  format={choice.format}
                  onFormat={choice.setFormat}
                  busy={preview.isFetching || settled !== serialized}
                />
                {previewIssue != null && (
                  <Alert variant="warning" role="status">
                    {localize('com_ui_tars_notif_tpl_preview_stale')}
                  </Alert>
                )}
                <PreviewBody data={shown} format={choice.format} />
              </section>
            </div>
          }
          leftButtons={
            dirty ? (
              <span className="text-text-secondary self-center text-xs">
                {localize('com_ui_tars_notif_tpl_unsaved')}
              </span>
            ) : undefined
          }
          buttons={
            <Button variant="submit" onClick={submit} disabled={!dirty || save.isLoading}>
              {save.isLoading ? <Spinner /> : localize('com_ui_save')}
            </Button>
          }
        />
      </OGDialog>
      {leaving && (
        <ConfirmDialog
          title={localize('com_ui_tars_notif_tpl_discard_title')}
          message={localize('com_ui_tars_notif_tpl_discard_message')}
          confirmLabel={localize('com_ui_tars_notif_tpl_discard')}
          destructive
          isBusy={false}
          onConfirm={onClose}
          onClose={() => setLeaving(false)}
        />
      )}
    </>
  );
}
