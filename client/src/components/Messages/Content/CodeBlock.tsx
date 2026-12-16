import { createContext, useContext } from 'react';
import { CodeBlock as Block } from '@librechat/chat/components';
import type { CodeBlockProps, RunCodeProps } from '@librechat/chat/components';
import type { ReactNode } from 'react';
import CodeOutput from '~/components/Messages/Content/CodeOutput';
import RunCode from '~/components/Messages/Content/RunCode';

const renderRun = (props: RunCodeProps) => <RunCode {...props} />;

/**
 * TARS: a reply's code blocks start hidden under their bar, since most readers do not want the
 * code (the SQL or Python a model ran to get its answer); the bar's toggle shows it. Pages that
 * exist to inspect content (audit, knowledge chunks, prompt and skill previews) start them shown.
 */
const CodeBlocksExpandedContext = createContext(false);

/** Starts every code block drawn inside it shown; each keeps its toggle to hide it. */
export function CodeBlocksExpanded({ children }: { children: ReactNode }) {
  return (
    <CodeBlocksExpandedContext.Provider value={true}>{children}</CodeBlocksExpandedContext.Provider>
  );
}

/** The chat package's code block, with LibreChat's run button and the output of its runs. */
export default function CodeBlock({
  allowExecution = true,
  ...props
}: Omit<CodeBlockProps, 'renderRun' | 'output' | 'defaultCollapsed'>) {
  const expanded = useContext(CodeBlocksExpandedContext);
  return (
    <Block
      {...props}
      allowExecution={allowExecution}
      defaultCollapsed={!expanded}
      renderRun={renderRun}
      output={allowExecution ? <CodeOutput blockIndex={props.blockIndex} /> : null}
    />
  );
}
