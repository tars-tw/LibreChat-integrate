import { Alert } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

/** How many file names a warning lists before counting the rest. */
const LISTED_NAMES = 5;

/** Marks a file whose name the knowledge base also holds from the other source. */
export function SameNameTag({ hintKey }: { hintKey: TranslationKeys }) {
  const localize = useLocalize();
  return (
    <span
      title={localize(hintKey)}
      className="border-status-warning-border bg-status-warning-subtle text-status-warning shrink-0 rounded-full border px-2 text-xs whitespace-nowrap"
    >
      {localize('com_ui_tars_kb_same_name')}
    </span>
  );
}

/**
 * Lists files about to come in that need a word first: a warning when a name is
 * shared and both copies would be kept, an error when they cannot come in as picked.
 */
export function SameNameNotice({
  messageKey,
  names,
  variant = 'warning',
}: {
  messageKey: TranslationKeys;
  names: string[];
  variant?: 'warning' | 'error';
}) {
  const localize = useLocalize();
  if (names.length === 0) {
    return null;
  }
  const hidden = names.length - LISTED_NAMES;
  return (
    <Alert variant={variant} role={variant === 'error' ? 'alert' : 'status'}>
      <p>{localize(messageKey, { 0: String(names.length) })}</p>
      <ul className="mt-1 list-disc ps-5">
        {names.slice(0, LISTED_NAMES).map((name) => (
          <li key={name} className="break-all">
            {name}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="mt-1">{localize('com_ui_tars_kb_same_name_more', { 0: String(hidden) })}</p>
      )}
    </Alert>
  );
}
