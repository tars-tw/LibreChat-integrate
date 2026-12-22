import { useRef } from 'react';
import { useSetAtom } from 'jotai';
import { ArrowUpLeft } from 'lucide-react';
import { Button } from '@librechat/client';
import { filesDialogTriggerAtom, showFilesDialogAtom } from '~/store/filesDialog';
import { useLocalize } from '~/hooks';

/** Opens the file manager over the whole library. */
export default function ManageFiles() {
  const localize = useLocalize();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const setShowFiles = useSetAtom(showFilesDialogAtom);
  const setFilesDialogTrigger = useSetAtom(filesDialogTriggerAtom);
  return (
    <Button
      ref={triggerRef}
      variant="outline"
      size="sm"
      className="w-full"
      onClick={() => {
        setFilesDialogTrigger(triggerRef);
        setShowFiles(true);
      }}
      aria-label={localize('com_sidepanel_manage_files')}
    >
      <ArrowUpLeft className="h-4 w-4" aria-hidden="true" />
      <span className="ml-2">{localize('com_sidepanel_manage_files')}</span>
    </Button>
  );
}
