import type {
  TTarsNotificationVariable,
  TTarsNotificationTemplateContent,
} from 'librechat-data-provider';

/** A fact row being edited; `id` only keeps React rows stable while they move. */
export type DraftFact = { id: string; label: string; value: string; hidden: boolean };

export type DraftList = { label: string; items: string; hidden: boolean };

/**
 * The editable part of a template. Which variable each list shows, the button's link and
 * the footer stay pwc_tars's, so they are carried from the template, not edited.
 */
export type Draft = {
  subject: string;
  title: string;
  summary: string;
  facts: DraftFact[];
  message: { label: string; value: string; hidden: boolean };
  lists: DraftList[];
  action: { label: string; hidden: boolean } | null;
};

/** pwc_tars `custom_template` limits, so a field stops where the server would refuse. */
export const LIMITS = {
  subject: 300,
  title: 200,
  summary: 1000,
  label: 100,
  factValue: 1000,
  message: 2000,
  facts: 30,
} as const;

let nextFactId = 0;
export const newFactId = (): string => `fact-${(nextFactId += 1)}`;

const listsOf = (content: TTarsNotificationTemplateContent) =>
  content.lists ?? (content.list != null ? [content.list] : []);

export function toDraft(content: TTarsNotificationTemplateContent): Draft {
  return {
    subject: content.subject ?? '',
    title: content.title ?? '',
    summary: content.summary ?? '',
    facts: (content.facts ?? []).map((fact) => ({
      id: newFactId(),
      label: fact.label ?? '',
      value: fact.value ?? '',
      hidden: fact.hidden === true,
    })),
    message: {
      label: content.message?.label ?? '',
      value: content.message?.value ?? '',
      hidden: content.message?.hidden === true,
    },
    lists: listsOf(content).map((list) => ({
      label: list.label ?? '',
      items: list.items,
      hidden: 'hidden' in list && list.hidden === true,
    })),
    action:
      content.action != null
        ? { label: content.action.label ?? '', hidden: content.action.hidden === true }
        : null,
  };
}

const withHidden = <T extends object>(block: T, hidden: boolean): T & { hidden?: boolean } =>
  hidden ? { ...block, hidden: true } : block;

/** The content pwc_tars stores: the draft's text over the template's fixed parts. */
export function toContent(
  draft: Draft,
  base: TTarsNotificationTemplateContent,
): TTarsNotificationTemplateContent {
  const content: TTarsNotificationTemplateContent = {
    subject: draft.subject,
    title: draft.title,
    summary: draft.summary,
    facts: draft.facts.map((fact) =>
      withHidden({ label: fact.label, value: fact.value }, fact.hidden),
    ),
    message: withHidden(
      { label: draft.message.label, value: draft.message.value },
      draft.message.hidden,
    ),
  };
  if (draft.lists.length > 0) {
    content.lists = draft.lists.map((list) =>
      withHidden({ label: list.label, items: list.items }, list.hidden),
    );
  }
  if (draft.action != null && base.action != null) {
    content.action = withHidden(
      { label: draft.action.label, url: base.action.url },
      draft.action.hidden,
    );
  }
  if (base.footer != null) {
    content.footer = base.footer;
  }
  return content;
}

/** Moves one fact up or down a place; out of range leaves the order as it was. */
export function moveFact(facts: DraftFact[], index: number, offset: -1 | 1): DraftFact[] {
  const target = index + offset;
  if (target < 0 || target >= facts.length) {
    return facts;
  }
  const next = [...facts];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Puts `{{ key }}` where the caret was, replacing any selection; returns the caret after it. */
export function insertVariable(
  text: string,
  key: string,
  start: number | null,
  end: number | null,
): { text: string; caret: number } {
  const token = `{{ ${key} }}`;
  const from = start ?? text.length;
  const to = end ?? from;
  return { text: text.slice(0, from) + token + text.slice(to), caret: from + token.length };
}

/** List variables (an array sample) only show in a list block, never inside a sentence. */
export const textVariables = (variables: TTarsNotificationVariable[]) =>
  variables.filter((variable) => !Array.isArray(variable.sample));

/**
 * Sample items for list variables whose sample is empty (an AD sync usually skips no one),
 * so the editor's preview still shows the list being renamed.
 */
export function listPlaceholders(
  variables: TTarsNotificationVariable[],
  item: (index: number) => string,
): Record<string, string[]> {
  return Object.fromEntries(
    variables
      .filter((variable) => Array.isArray(variable.sample) && variable.sample.length === 0)
      .map((variable) => [variable.key, [item(1), item(2)]]),
  );
}
