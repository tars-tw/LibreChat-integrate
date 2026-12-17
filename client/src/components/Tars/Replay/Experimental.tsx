import { FlaskConical } from 'lucide-react';
import { useLocalize } from '~/hooks';

/** Marks the replay as experimental; the button's tooltip says it in words. */
export default function Experimental() {
  const localize = useLocalize();
  return (
    <>
      <FlaskConical className="text-text-tertiary size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">{localize('com_ui_tars_replay_experimental')}</span>
    </>
  );
}
