import type { AutoSend } from '../buttons/AutoSendPrompt';
import TarsPromptsPanel from '../Tars/Panel';

/** The prompts panel lists TARS prompts, with the host's auto-send preference. */
export default function PromptsAccordion({ autoSend }: { autoSend?: AutoSend }) {
  return <TarsPromptsPanel autoSend={autoSend} />;
}
