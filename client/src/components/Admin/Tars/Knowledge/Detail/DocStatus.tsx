import type { TTarsDocument } from 'librechat-data-provider';
import { docFailureNote, docStatusMeta } from './helpers';
import StatusBadge from './StatusBadge';
import { useLocalize } from '~/hooks';

/** A document's status badge, with the reason underneath when pwc_tars gave up on it. */
export default function DocStatus({
  doc,
}: {
  doc: Pick<TTarsDocument, 'status' | 'file_metadata'>;
}) {
  const localize = useLocalize();
  const note = docFailureNote(doc, localize);

  return (
    <div className="flex flex-col items-start gap-0.5">
      <StatusBadge meta={docStatusMeta(doc.status)} />
      {note != null && (
        <span className="text-text-secondary text-xs whitespace-nowrap" title={note.detail}>
          {note.label}
        </span>
      )}
    </div>
  );
}
