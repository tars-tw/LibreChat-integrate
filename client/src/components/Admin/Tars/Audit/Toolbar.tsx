import { Download } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';

/** Above an audit table: how much the result holds on the left, the CSV export on the right. */
export default function Toolbar({
  summary,
  onExport,
  canExport,
}: {
  summary?: string;
  onExport: () => void;
  canExport: boolean;
}) {
  const localize = useLocalize();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-text-secondary text-sm">{summary}</span>
      <Button type="button" variant="outline" size="sm" onClick={onExport} disabled={!canExport}>
        <Download className="size-4" aria-hidden="true" />
        {localize('com_ui_tars_audit_export')}
      </Button>
    </div>
  );
}
