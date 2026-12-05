import type { TTarsScopedSource } from 'librechat-data-provider';
import { hiddenGrantCount } from './helpers';
import { useLocalize } from '~/hooks';

/** Under a grant picker: the row's grants the viewer cannot see stay as they are on save. */
export default function HiddenGrantsNote({ count }: { count: number }) {
  const localize = useLocalize();
  if (count === 0) {
    return null;
  }
  return (
    <p role="note" className="text-text-secondary text-xs">
      {localize('com_ui_tars_db_allowed_kbs_hidden_hint', { 0: String(count) })}
    </p>
  );
}

/** A row's granted knowledge-base names for a read-only view, ending with the withheld count. */
export function useGrantedNames(names: string[], row: TTarsScopedSource): string[] {
  const localize = useLocalize();
  const hidden = hiddenGrantCount(row);
  return hidden > 0
    ? [...names, localize('com_ui_tars_db_allowed_kbs_hidden', { 0: String(hidden) })]
    : names;
}
