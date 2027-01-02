import { memo } from 'react';
import { clickHouseToolInfo } from '@librechat/chat/clickhouse';
import {
  Part as ChatPart,
  Container,
  EmptyText,
  partRenderers,
  extendPartRenderers,
} from '@librechat/chat/components';
import {
  ContentTypes,
  isTarsPluginToolName,
  isTarsBuiltinToolName,
  isTarsDesignerToolName,
  isTarsCapabilityToolName,
} from 'librechat-data-provider';
import type {
  ToolRenderer,
  AgentToolCall,
  PartRenderer,
  PartRenderers,
} from '@librechat/chat/components';
import type { StoredContentPart, TAttachment } from 'librechat-data-provider';
/** Registers the key dialog and recovery actions an error part draws through the host. */
import '~/components/Messages/Content/Error/register';
import useAskAnswerMode from '~/hooks/Input/useAskAnswerMode';
import { useChatApprovalHost } from './ApprovalContext';
import { setAppApprovalHooks } from './Parts/slots';
import TarsPluginAnswer from './TarsPluginAnswer';
import TarsCapabilityCall from './TarsTrace';
import TarsDesignerCall from './TarsDesignerCall';
import TarsToolCall from './TarsToolCall';
import SourcedText from './SourcedText';
import './toolCallSlots';

/** A paused question or tool call resumes through the chat's approval host, and a question can
 *  move into this app's composer. */
setAppApprovalHooks({
  useApprovalResumeHost: useChatApprovalHost,
  useAskAnswerMode,
});

const base = partRenderers();

/** A pwc_tars plugin that ends the turn shows its own answer under the generic card. */
const renderDefaultTool: ToolRenderer = (props) => {
  const card = base.defaultTool(props);
  if (!isTarsPluginToolName(props.toolCall.name)) {
    return card;
  }
  return (
    <>
      {card}
      <TarsPluginAnswer attachments={props.attachments} toolCallId={props.toolCallId} />
    </>
  );
};

const renderTarsDesigner: ToolRenderer = ({ toolCall, toolCallId, attachments, isSubmitting }) => (
  <TarsDesignerCall
    name={toolCall.name}
    toolCallId={toolCallId}
    attachments={attachments}
    initialProgress={toolCall.progress ?? 0.1}
    isSubmitting={isSubmitting}
    runStepStatus={toolCall.runStepStatus}
    runStepDurationMs={toolCall.runStepDurationMs}
  />
);

const renderTarsBuiltin: ToolRenderer = ({
  toolCall,
  toolCallId,
  attachments,
  isSubmitting,
  onToolExpand,
}) => (
  <TarsToolCall
    name={toolCall.name}
    args={toolCall.args ?? ''}
    toolCallId={toolCallId}
    attachments={attachments}
    initialProgress={toolCall.progress ?? 0.1}
    isSubmitting={isSubmitting}
    onExpand={onToolExpand}
    runStepStatus={
      toolCall.backgroundTask?.cancelled === true ? 'cancelled' : toolCall.runStepStatus
    }
    runStepDurationMs={toolCall.runStepDurationMs}
  />
);

const renderTarsCapability: ToolRenderer = ({
  toolCall,
  toolCallId,
  attachments,
  isSubmitting,
  isLast,
  hideAttachments,
  onToolExpand,
}) => (
  <TarsCapabilityCall
    args={toolCall.args ?? ''}
    name={toolCall.name || ''}
    toolCallId={toolCallId}
    output={toolCall.output ?? ''}
    initialProgress={toolCall.progress ?? 0.1}
    isSubmitting={isSubmitting}
    attachments={attachments}
    auth={toolCall.auth}
    isLast={isLast}
    hideAttachments={hideAttachments}
    onExpand={onToolExpand}
    runStepStatus={
      toolCall.backgroundTask?.cancelled === true ? 'cancelled' : toolCall.runStepStatus
    }
    runStepDurationMs={toolCall.runStepDurationMs}
  />
);

/** The package's routing first (programmatic bash, handoffs), then pwc_tars's tool families. */
const matchTool = (toolCall: AgentToolCall): ToolRenderer | undefined => {
  const matched = base.matchTool?.(toolCall);
  if (matched) {
    return matched;
  }
  if (isTarsBuiltinToolName(toolCall.name)) {
    return renderTarsBuiltin;
  }
  if (isTarsDesignerToolName(toolCall.name)) {
    return renderTarsDesigner;
  }
  if (isTarsCapabilityToolName(toolCall.name)) {
    return renderTarsCapability;
  }
  return undefined;
};

/** The package's text part, with 資料來源 file names linked to their downloads. */
const renderText: PartRenderer<Extract<StoredContentPart, { type: ContentTypes.TEXT }>> = ({
  part,
  isLast,
  showCursor,
  isCreatedByUser,
}) => {
  const text = typeof part.text === 'string' ? part.text : part.text?.value;

  if (typeof text !== 'string') {
    return null;
  }
  if (part.tool_call_ids != null && !text) {
    return null;
  }
  /** Handle whitespace-only text to avoid layout shift */
  if (text.length > 0 && /^\s*$/.test(text)) {
    /** Show placeholder for whitespace-only last part during streaming */
    if (isLast && showCursor) {
      return (
        <Container>
          <EmptyText />
        </Container>
      );
    }
    /** Skip rendering non-last whitespace-only parts to avoid empty Container */
    if (!isLast) {
      return null;
    }
  }
  return (
    <Container>
      <SourcedText text={text} isCreatedByUser={isCreatedByUser} showCursor={showCursor} />
    </Container>
  );
};

/** The chat package's renderers with this app's pwc_tars cards laid over them, and the tools of a
 *  ClickHouse server with the package's card for them. */
export const renderers: PartRenderers = extendPartRenderers(
  {
    parts: { [ContentTypes.TEXT]: renderText },
    matchTool,
    matchToolInfo: clickHouseToolInfo(),
    defaultTool: renderDefaultTool,
  },
  base,
);

type PartProps = {
  part?: StoredContentPart;
  isLast?: boolean;
  isSubmitting: boolean;
  showCursor: boolean;
  isCreatedByUser: boolean;
  attachments?: TAttachment[];
  hideAttachments?: boolean;
  onToolExpand?: () => void;
};

/** One content part, drawn with the chat package's renderers. */
const Part = memo(function Part(props: PartProps) {
  return <ChatPart {...props} renderers={renderers} />;
});
Part.displayName = 'Part';

export default Part;
