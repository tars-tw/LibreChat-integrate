import { useId } from 'react';
import { Switch, TooltipAnchor } from '@librechat/client';
import { useLocalize } from '~/hooks';

/** The app-wide auto-send preference, supplied by the host that renders the prompts panel. */
export interface AutoSend {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
}

/** Whether picking a prompt sends it straight away; `expanded` keeps its name in view. */
export default function AutoSendPrompt({
  pressed,
  onPressedChange,
  expanded,
}: AutoSend & { expanded?: boolean }) {
  const localize = useLocalize();
  const id = useId();
  return (
    <ExpandingToggle
      label={localize('com_nav_auto_send_prompts')}
      pressed={pressed}
      onPressedChange={onPressedChange}
      expanded={expanded}
    />
  );
}
