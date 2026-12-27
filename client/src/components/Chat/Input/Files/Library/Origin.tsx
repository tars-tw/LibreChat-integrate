import { isFileOrigin } from 'librechat-data-provider';
import { Tabs, TabsList, TabsTrigger } from '@librechat/client';
import type { FileOriginView } from '~/hooks/Files/useFileLibrary';
import { originLabelKeys } from './labels';
import { useLocalize } from '~/hooks';

const views: readonly FileOriginView[] = ['all', 'uploaded', 'generated'];

const isOriginView = (value: string): value is FileOriginView =>
  value === 'all' || isFileOrigin(value);

/** The 全部／我上傳的／AI 產生的 switch every file list opens with. The list under it is the
 *  caller's rather than a tab panel, so the tabs name none. */
export default function OriginSwitch({
  value,
  onChange,
  className,
}: {
  value: FileOriginView;
  onChange: (value: FileOriginView) => void;
  className?: string;
}) {
  const localize = useLocalize();
  return (
    <Tabs
      value={value}
      onValueChange={(next) => isOriginView(next) && onChange(next)}
      className={className}
    >
      <TabsList variant="underline" aria-label={localize('com_files_origin')}>
        {/** Closer than the page tabs, so longer labels stay on one line in the sidebar. */}
        <div className="flex gap-6">
          {views.map((view) => (
            <TabsTrigger key={view} value={view} variant="underline" aria-controls={undefined}>
              {localize(originLabelKeys[view])}
            </TabsTrigger>
          ))}
        </div>
      </TabsList>
    </Tabs>
  );
}
