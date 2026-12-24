import { Dropdown } from '@librechat/client';
import useMode from '~/components/SidePanel/Memories/Tars/useMode';
import { useLocalize } from '~/hooks';
import Row from './Row';

export default function MemoryToggle() {
  const localize = useLocalize();
  const { mode, modeOptions, setMode, isSaving } = useMode();
  const labelId = 'memory-mode-label';

  return (
    <Row
      id={labelId}
      label={localize('com_ui_tars_memory_mode')}
      info={localize('com_ui_tars_memory_mode_description')}
    >
      <Dropdown
        value={mode}
        onChange={setMode}
        options={modeOptions}
        className="z-50"
        disabled={isSaving}
        aria-labelledby={labelId}
      />
    </Row>
  );
}
