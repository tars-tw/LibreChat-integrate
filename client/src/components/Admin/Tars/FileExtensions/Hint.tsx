import { ESide, InfoHoverCard } from '@librechat/client';
import { useLocalize } from '~/hooks';

/** The question mark beside a field or column: opens on hover, focus, click and tap. */
export default function Hint({ field, text }: { field: string; text: string }) {
  const localize = useLocalize();
  return (
    <InfoHoverCard
      side={ESide.Top}
      text={text}
      label={localize('com_ui_tars_field_help', { field })}
    />
  );
}
