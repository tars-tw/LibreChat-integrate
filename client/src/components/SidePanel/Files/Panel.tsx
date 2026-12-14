import { useMemo, useState } from 'react';
import type { TFile } from 'librechat-data-provider';
import type { FileOriginView } from '~/hooks/Files/useFileLibrary';
import { OriginSwitch, IntermediateSwitch } from '~/components/Chat/Input/Files/Library';
import useFileLibrary, { filterFileLibrary } from '~/hooks/Files/useFileLibrary';
import { createColumns } from './PanelColumns';
import { useGetFiles } from '~/data-provider';
import DataTable from './PanelTable';

const noFiles: TFile[] = [];

export default function FilesPanel() {
  const { data: files = noFiles } = useGetFiles<TFile[]>();
  const [origin, setOrigin] = useState<FileOriginView>('all');
  const { intermediateExtensions, showIntermediate, setShowIntermediate } = useFileLibrary();

  const view = useMemo(
    () => filterFileLibrary(files, { origin, showIntermediate, intermediateExtensions }),
    [files, origin, showIntermediate, intermediateExtensions],
  );
  const columns = useMemo(() => createColumns({ showOrigin: origin === 'all' }), [origin]);

  return (
    <div className="h-auto w-full space-y-2 px-3 pt-2 pb-3">
      <OriginSwitch value={origin} onChange={setOrigin} />
      <DataTable
        columns={columns}
        data={view.files}
        footer={
          view.intermediate > 0 ? (
            <IntermediateSwitch
              count={view.intermediate}
              checked={showIntermediate}
              onCheckedChange={setShowIntermediate}
              className="px-1"
            />
          ) : null
        }
      />
    </div>
  );
}
