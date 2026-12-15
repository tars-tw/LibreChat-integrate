import {
  getResponseSender,
  isEphemeralAgentId,
  parseEphemeralAgentId,
} from 'librechat-data-provider';
import type { EModelEndpoint, TMessage } from 'librechat-data-provider';

/** The fields that say who wrote a response: its name, icon and the model behind it. */
export type BranchAuthor = Pick<TMessage, 'model' | 'endpoint' | 'sender' | 'iconURL'>;

/**
 * Who a message branched from one column of a side-by-side reply is written as. The reply is
 * stored under the conversation's own model, so a column of another model picked for the turn
 * would otherwise carry that model's name and icon. Such a column names its endpoint, model and
 * sender in its id, the same sender a reply of that model alone stores. A saved agent's column,
 * or one of the reply's own model, keeps the reply's.
 */
export function resolveBranchAuthor(source: BranchAuthor, agentId: string): BranchAuthor {
  const own: BranchAuthor = {
    model: source.model,
    endpoint: source.endpoint,
    sender: source.sender,
    iconURL: source.iconURL,
  };
  if (!isEphemeralAgentId(agentId)) {
    return own;
  }
  const column = parseEphemeralAgentId(agentId);
  if (!column || (column.endpoint === source.endpoint && column.model === source.model)) {
    return own;
  }
  const endpoint = column.endpoint as EModelEndpoint;
  return {
    model: column.model,
    endpoint,
    sender: column.sender || getResponseSender({ endpoint, model: column.model }),
    iconURL: undefined,
  };
}
