import type { TFile } from 'librechat-data-provider';
import useAttachExisting from '~/hooks/Files/useAttachExisting';
import useAttachTarget from '~/hooks/Input/useAttachTarget';
import { useChatContext } from '~/Providers';

/** Attaches a listed file to the open composer, held to what its endpoint accepts. */
export default function useAttachFile(): (file: TFile) => void {
  const { files, setFiles, conversation } = useChatContext();
  const { endpointType, endpointFileConfig } = useAttachTarget(conversation, false);
  return useAttachExisting({
    files,
    setFiles,
    conversation,
    endpoint: conversation?.endpoint,
    endpointType,
    endpointFileConfig,
  });
}
