import { CircleOff } from 'lucide-react';
import { useLocalize } from '~/hooks';

/**
 * The knowledge bases a data source is granted to, as a table cell.
 *
 * A connection is only useful once it is granted to a base, and that grant was
 * previously invisible until the row was opened. Every name renders — wrapping
 * onto more lines rather than collapsing into a "+N" that hides which bases a
 * source is actually granted to.
 */
export default function KnowledgeBaseChips({
  names,
  emptyLabel,
  hiddenCount = 0,
}: {
  names: string[];
  /** What an empty cell means for this source; defaults to "not granted". */
  emptyLabel?: string;
  /** Grants to knowledge bases the viewer does not manage, which the list withholds. */
  hiddenCount?: number;
}) {
  const localize = useLocalize();

  if (names.length === 0 && hiddenCount === 0) {
    const label = emptyLabel ?? localize('com_ui_tars_db_allowed_kbs_none');
    return (
      <span role="img" aria-label={label} title={label} className="inline-flex">
        <CircleOff className="text-text-tertiary size-3.5" aria-hidden />
      </span>
    );
  }

  return (
    <span className="flex flex-wrap items-center gap-1">
      {names.map((name, index) => (
        <span
          key={`${index}-${name}`}
          className="bg-surface-tertiary text-text-secondary max-w-[16rem] truncate rounded-full px-2 py-0.5 text-xs"
          title={name}
        >
          {name}
        </span>
      ))}
      {hiddenCount > 0 && (
        <span
          className="border-border-medium text-text-tertiary rounded-full border border-dashed px-2 py-0.5 text-xs"
          title={localize('com_ui_tars_db_allowed_kbs_hidden_hint', { 0: String(hiddenCount) })}
        >
          {localize('com_ui_tars_db_allowed_kbs_hidden', { 0: String(hiddenCount) })}
        </span>
      )}
    </span>
  );
}
