import { Alert } from '@librechat/client';
import { TARS_AGENT_OWNERSHIP } from 'librechat-data-provider';
import type { TTarsAgentOwnership } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

/** Tells the builder's user that the agent open in it is not theirs, and whose it is. */
export default function OwnershipNotice({
  ownership,
  authorName,
}: {
  ownership: TTarsAgentOwnership;
  authorName?: string;
}) {
  const localize = useLocalize();
  if (ownership === TARS_AGENT_OWNERSHIP.mine) {
    return null;
  }
  const name = authorName || localize('com_ui_tars_agent_unknown_author');
  const isShared = ownership === TARS_AGENT_OWNERSHIP.shared;
  return (
    <Alert variant={isShared ? 'info' : 'warning'} role="status" className="w-full">
      {localize(isShared ? 'com_ui_tars_agent_notice_shared' : 'com_ui_tars_agent_notice_others', {
        0: name,
      })}
    </Alert>
  );
}
