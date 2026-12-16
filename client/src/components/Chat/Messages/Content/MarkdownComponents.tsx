import { memo } from 'react';
import { markdownElements, markdownPreviewElements } from '@librechat/chat/components';
import { PermissionTypes, Permissions, isTarsSourceLink } from 'librechat-data-provider';
import type { MarkdownCodeBlockProps } from '@librechat/chat/react';
import type { ElementType, ReactNode } from 'react';
import CodeBlock, { CodeBlocksExpanded } from '~/components/Messages/Content/CodeBlock';
import Mermaid, { MermaidErrorBoundary } from '~/components/Messages/Content/Mermaid';
import useHasAccess from '~/hooks/Roles/useHasAccess';
import { setAppMarkdownSlots } from './Parts/slots';
import TarsSourceAnchor from './TarsSourceAnchor';
import LogLink from './Parts/LogLink';

type BlockProps = Omit<MarkdownCodeBlockProps, 'executable'>;

/** A reply's code block: it can run where the user's role may run code. */
function ExecutableCodeBlock(props: BlockProps) {
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  return <CodeBlock {...props} allowExecution={canRunCode} />;
}

setAppMarkdownSlots({
  renderFileLink: ({ children, ...props }) => <LogLink {...props}>{children}</LogLink>,
  renderCodeBlock: ({ executable, ...props }) =>
    executable ? (
      <ExecutableCodeBlock {...props} />
    ) : (
      <CodeBlock {...props} allowExecution={false} />
    ),
  renderMermaid: ({ code, id, guarded }) =>
    guarded ? (
      <MermaidErrorBoundary code={code}>
        <Mermaid id={id}>{code}</Mermaid>
      </MermaidErrorBoundary>
    ) : (
      <Mermaid>{code}</Mermaid>
    ),
});

const ChatAnchor: ElementType = markdownElements.a;
const PreviewCode: ElementType = markdownPreviewElements.code;

/** A pwc_tars 資料來源 link downloads through the relay as the user; every other link is the
 *  package's. */
const MarkdownAnchor = memo(function MarkdownAnchor(props: {
  href?: string;
  children?: ReactNode;
}) {
  if (props.href != null && isTarsSourceLink(props.href)) {
    return <TarsSourceAnchor href={props.href}>{props.children}</TarsSourceAnchor>;
  }
  return <ChatAnchor {...props} />;
});
MarkdownAnchor.displayName = 'MarkdownAnchor';

/** The chat package's markdown elements, named as this app's renderers import them. Importing
 *  them from here is what registers the slots above. `a` is this app's, so the reply renderer
 *  takes it through `markdownConfig`'s elements. */
export const code: ElementType = markdownElements.code;
export const codeNoExecution: ElementType = PreviewCode;

/** `codeNoExecution` with its blocks started shown, for the prompt and skill pages, which exist
 *  to read their content; a reply's blocks start hidden. */
export const codeNoExecutionExpanded: ElementType = memo(function CodeNoExecutionExpanded(props: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <CodeBlocksExpanded>
      <PreviewCode {...props} />
    </CodeBlocksExpanded>
  );
});
export const a: ElementType = MarkdownAnchor;
export const p: ElementType = markdownElements.p;
export const img: ElementType = markdownElements.img;
export const table: ElementType = markdownElements.table;
export const ul: ElementType = markdownElements.ul;
export const ol: ElementType = markdownElements.ol;
export const h1: ElementType = markdownElements.h1;
export const h2: ElementType = markdownElements.h2;
export const h3: ElementType = markdownElements.h3;
export const h4: ElementType = markdownElements.h4;
export const h5: ElementType = markdownElements.h5;
export const h6: ElementType = markdownElements.h6;
export const blockquote: ElementType = markdownElements.blockquote;
