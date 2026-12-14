import { Radio } from '@librechat/client';
import { isFileOrigin } from 'librechat-data-provider';
import type { FileOriginView } from '~/hooks/Files/useFileLibrary';
import { originLabelKeys } from './labels';
import { useLocalize } from '~/hooks';

const views: readonly FileOriginView[] = ['all', 'uploaded', 'generated'];

const isOriginView = (value: string): value is FileOriginView =>
  value === 'all' || isFileOrigin(value);

/** The 全部／我上傳的／AI 產生的 switch every file list opens with. */
export default function OriginSwitch({
  value,
  onChange,
  fullWidth = true,
  className,
}: {
  value: FileOriginView;
  onChange: (value: FileOriginView) => void;
  fullWidth?: boolean;
  className?: string;
}) {
  const localize = useLocalize();
  const options = views.map((view) => ({ value: view, label: localize(originLabelKeys[view]) }));
  return (
    <Radio
      options={options}
      value={value}
      onChange={(next) => isOriginView(next) && onChange(next)}
      size="sm"
      fullWidth={fullWidth}
      className={className}
      aria-label={localize('com_files_origin')}
    />
  );
}
